import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CodeEditor } from "../../components/Editors";
import { ConfirmModal, type ConfirmTarget } from "../../components/ConfirmModal";
import { Button, ErrorBox, Loading } from "../../components/ui";

/**
 * Load a remote text file, edit it, review a diff, then save.
 * Nothing is sent to Forge until the diff has been reviewed and confirmed.
 */
export function EditAndReview({
  queryKey,
  load,
  save,
  target,
  language,
  what,
  typeToConfirm,
  notice,
  afterSave,
}: {
  queryKey: unknown[];
  load: () => Promise<string>;
  save: (content: string) => Promise<void>;
  target: ConfirmTarget;
  language: string;
  /** e.g. "deploy script" */
  what: string;
  typeToConfirm?: string;
  notice?: ReactNode;
  afterSave?: ReactNode;
}) {
  const qc = useQueryClient();
  const remote = useQuery({ queryKey, queryFn: load, staleTime: 0 });
  const [draft, setDraft] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [saved, setSaved] = useState(false);

  // Start editing from the latest remote copy.
  useEffect(() => {
    if (remote.data !== undefined && draft === null) setDraft(remote.data);
  }, [remote.data, draft]);

  const mutation = useMutation({
    mutationFn: (content: string) => save(content),
    onSuccess: (_, content) => {
      setReviewing(false);
      setSaved(true);
      qc.setQueryData(queryKey, content);
    },
  });

  if (remote.isLoading || draft === null) return remote.error ? <ErrorBox error={remote.error} /> : <Loading />;
  const original = remote.data ?? "";
  const dirty = draft !== original;

  return (
    <div className="space-y-3">
      {notice}
      <div className="flex items-center gap-2">
        <Button disabled={!dirty} onClick={() => setReviewing(true)}>
          Review changes…
        </Button>
        <Button variant="ghost" disabled={!dirty} onClick={() => setDraft(original)}>
          Discard
        </Button>
        <Button
          variant="ghost"
          disabled={remote.isFetching}
          onClick={async () => {
            if (dirty) return; // never overwrite unsaved edits
            const res = await remote.refetch();
            if (res.data !== undefined) setDraft(res.data);
          }}
          title={dirty ? "Discard or save your changes first" : undefined}
        >
          Reload from Forge
        </Button>
        {dirty && <span className="text-xs text-amber-600">Unsaved changes</span>}
        {saved && !dirty && <span className="text-xs text-emerald-600">Saved to Forge</span>}
      </div>
      {saved && !dirty && afterSave}
      <CodeEditor
        value={draft}
        language={language}
        onChange={(v) => {
          setDraft(v);
          setSaved(false);
        }}
      />

      {reviewing && (
        <ConfirmModal
          wide
          title={`Save ${what}?`}
          target={target}
          confirmLabel={`Save ${what}`}
          danger={!!typeToConfirm}
          typeToConfirm={typeToConfirm}
          pending={mutation.isPending}
          error={mutation.error}
          onConfirm={() => mutation.mutate(draft)}
          onClose={() => setReviewing(false)}
        >
          <p className="text-xs text-zinc-500">Left: current in Forge · Right: your version</p>
          <CodeEditor value={draft} original={original} language={language} height="50vh" />
        </ConfirmModal>
      )}
    </div>
  );
}
