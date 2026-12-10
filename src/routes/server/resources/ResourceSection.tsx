import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type AnyResource, type ResourceKind } from "../../../lib/api";
import { serverKey, useServer } from "../context";
import { useConfirmedAction } from "../../../components/useConfirmedAction";
import { Button, ErrorBox, Loading, Modal } from "../../../components/ui";

export const str = (v: unknown) => (v == null || v === "" ? "—" : String(v));

/** Shared state for a server resource list: data, invalidation and the server context. */
export function useServerResources(kind: ResourceKind, poll?: (rows: AnyResource[]) => boolean) {
  const ctx = useServer();
  const qc = useQueryClient();
  const key = serverKey(ctx.account?.id, ctx.org, ctx.serverId, "res", kind);
  const query = useQuery({
    queryKey: key,
    queryFn: () => api.serverResources(ctx.account!.id, ctx.org, ctx.serverId, kind),
    enabled: !!ctx.account,
    // Forge applies most changes in the background: refresh while anything is mid-change.
    refetchInterval: (q) => {
      const rows = q.state.data ?? [];
      const busy = rows.some(
        (r) => /ing$/.test(String(r.attributes.status ?? "")) && r.attributes.status !== "running",
      );
      return busy || poll?.(rows) ? 5000 : false;
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  return { ...ctx, query, refresh };
}

export interface Column {
  label: string;
  render: (r: AnyResource) => ReactNode;
  className?: string;
}

/**
 * A titled table of server resources with "New…" and per-row delete, plus
 * optional extra row actions. Deletes require typing the item's name.
 */
export function ResourceSection({
  kind,
  title,
  columns,
  nameOf,
  rowActions,
  headerActions,
  createForm,
  emptyText,
  deleteNote,
  confirmText,
}: {
  kind: ResourceKind;
  title: string;
  columns: Column[];
  nameOf: (r: AnyResource) => string;
  /** Extra per-row buttons; call `refresh` after anything that changes the row. */
  rowActions?: (r: AnyResource, ask: ReturnType<typeof useConfirmedAction>["ask"], refresh: () => void) => ReactNode;
  headerActions?: ReactNode;
  /** Render the create form; call `close()` after a successful create. */
  createForm?: (close: () => void) => ReactNode;
  emptyText?: string;
  deleteNote?: ReactNode;
  /** What to type to confirm a delete, when the name is long or awkward to type. Defaults to the name. */
  confirmText?: (r: AnyResource) => string;
}) {
  const { account, org, serverId, target, query, refresh } = useServerResources(kind);
  const { ask, modal, lastDone } = useConfirmedAction(target);
  const [creating, setCreating] = useState(false);
  if (!account) return <Loading />;

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="flex items-center gap-1">
          {headerActions}
          <Button variant="ghost" disabled={query.isFetching} onClick={refresh}>
            Refresh
          </Button>
          {createForm && <Button onClick={() => setCreating(true)}>New…</Button>}
        </div>
      </div>
      {lastDone && <p className="text-xs text-emerald-600">{lastDone}</p>}
      <ErrorBox error={query.error} />
      {query.isLoading && <Loading />}
      {query.data && (
        <table className="w-full overflow-hidden rounded-lg border border-zinc-200 bg-white text-sm dark:border-zinc-800 dark:bg-zinc-900">
          <thead className="bg-zinc-50 text-left text-xs text-zinc-500 dark:bg-zinc-800/50">
            <tr>
              {columns.map((c) => (
                <th key={c.label} className="px-3 py-2 font-medium">
                  {c.label}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {query.data.map((r) => (
              <tr key={r.id} className="align-top">
                {columns.map((c) => (
                  <td key={c.label} className={`px-3 py-2 ${c.className ?? ""}`}>
                    {c.render(r)}
                  </td>
                ))}
                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                  {rowActions?.(r, ask, refresh)}
                  <Button
                    variant="ghost"
                    className="text-red-600"
                    onClick={() =>
                      ask({
                        title: `Delete ${nameOf(r)}?`,
                        confirmLabel: "Delete",
                        danger: true,
                        typeToConfirm: confirmText?.(r) ?? nameOf(r),
                        body: deleteNote,
                        doneMessage: `Deleting ${nameOf(r)}`,
                        run: () => api.deleteServerResource(account.id, org, serverId, kind, r.id),
                        onDone: refresh,
                      })
                    }
                  >
                    Delete
                  </Button>
                </td>
              </tr>
            ))}
            {query.data.length === 0 && (
              <tr>
                <td colSpan={columns.length + 1} className="px-3 py-4 text-center text-zinc-500">
                  {emptyText ?? "Nothing here yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {creating &&
        createForm?.(() => {
          setCreating(false);
          refresh();
        })}
      {modal}
    </section>
  );
}

/** Modal form that submits a create (or update) request and shows Forge's validation errors. */
export function FormModal({
  title,
  submitLabel,
  onSubmit,
  onClose,
  onDone,
  children,
  valid = true,
}: {
  title: string;
  submitLabel: string;
  onSubmit: () => Promise<unknown>;
  onClose: () => void;
  onDone: () => void;
  children: ReactNode;
  valid?: boolean;
}) {
  const m = useMutation({ mutationFn: onSubmit, onSuccess: onDone });
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        {children}
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!valid || m.isPending}>
            {m.isPending ? "Saving…" : submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function Select({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: (string | [string, string])[];
}) {
  return (
    <select
      className="w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o) => {
        const [v, label] = Array.isArray(o) ? o : [o, o];
        return (
          <option key={v} value={v}>
            {label}
          </option>
        );
      })}
    </select>
  );
}
