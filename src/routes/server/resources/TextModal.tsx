import { useQuery } from "@tanstack/react-query";
import { api, type ResourceKind } from "../../../lib/api";
import { useServer } from "../context";
import { Button, ErrorBox, Modal } from "../../../components/ui";

/** Shows a background process log or a scheduled job's output. */
export function TextModal({
  kind,
  id,
  title,
  onClose,
}: {
  kind: ResourceKind;
  id: string;
  title: string;
  onClose: () => void;
}) {
  const { account, org, serverId } = useServer();
  const text = useQuery({
    queryKey: ["resource-text", account?.id, org, serverId, kind, id],
    queryFn: () => api.serverResourceText(account!.id, org, serverId, kind, id),
    enabled: !!account,
    staleTime: 0,
  });
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="space-y-3">
        <ErrorBox error={text.error} />
        <pre className="max-h-[60vh] min-h-32 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs whitespace-pre-wrap text-zinc-100">
          {text.isLoading ? "Loading…" : text.data || "(empty)"}
        </pre>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={text.isFetching} onClick={() => text.refetch()}>
            Refresh
          </Button>
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </Modal>
  );
}
