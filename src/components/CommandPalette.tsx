import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api, type SearchItem } from "../lib/api";
import { useAccounts } from "../routes/Layout";
import { ErrorBox, Spinner } from "./ui";

export function itemPath(i: SearchItem) {
  const server = `/accounts/${i.accountId}/orgs/${i.org}/servers/${i.serverId}`;
  return i.kind === "server" ? `${server}/overview` : `${server}/sites/${i.id}/deployments`;
}

/** ⌘K: jump to any server or site across every client, from the local index. */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { data: accounts = [] } = useAccounts();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  const results = useQuery({
    queryKey: ["search", q],
    queryFn: () => api.search(q),
    enabled: q.trim().length > 0,
    placeholderData: (prev) => prev,
    staleTime: 0,
  });
  const rebuild = useMutation({ mutationFn: api.rebuildSearchIndex, onSuccess: () => results.refetch() });
  const items = useMemo(() => (q.trim() ? (results.data ?? []) : []), [q, results.data]);
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const serverName = (i: SearchItem) =>
    items.find((x) => x.kind === "server" && x.id === i.serverId && x.accountId === i.accountId)?.name;

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (i?: SearchItem) => {
    if (!i) return;
    navigate(itemPath(i));
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[12vh]" onMouseDown={onClose}>
      <div
        className="w-full max-w-xl overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") go(items[active]);
          }}
          placeholder="Search servers and sites across all clients…"
          className="w-full border-b border-zinc-200 bg-transparent px-4 py-3 text-sm outline-none dark:border-zinc-700"
        />
        <ul ref={list} className="max-h-[50vh] overflow-y-auto py-1">
          {items.map((i, n) => {
            const a = byId.get(i.accountId);
            return (
              <li key={`${i.accountId}:${i.org}:${i.kind}:${i.id}`}>
                <button
                  data-i={n}
                  onMouseMove={() => setActive(n)}
                  onClick={() => go(i)}
                  className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm ${
                    n === active ? "bg-zinc-100 dark:bg-zinc-800" : ""
                  }`}
                >
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: a?.color ?? "#999" }} />
                  <span className="w-10 shrink-0 text-[11px] text-zinc-400 uppercase">{i.kind}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{i.name}</span>
                    <span className="block truncate text-xs text-zinc-500">
                      {[a?.label ?? "Unknown client", i.org, i.kind === "site" ? serverName(i) : null, i.detail]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {q.trim() && results.isSuccess && items.length === 0 && (
            <li className="px-4 py-3 text-sm text-zinc-500">No matches in the local index.</li>
          )}
          {!q.trim() && (
            <li className="px-4 py-3 text-xs text-zinc-500">
              Searches servers and sites you've browsed in Anvil. To include everything, rebuild the index (a few Forge
              requests per client).
            </li>
          )}
        </ul>
        <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-2 text-xs text-zinc-500 dark:border-zinc-700">
          <span>↑↓ to move · ↵ to open · esc to close</span>
          <button
            className="flex items-center gap-1.5 hover:text-zinc-800 dark:hover:text-zinc-200"
            disabled={rebuild.isPending}
            onClick={() => rebuild.mutate()}
          >
            {rebuild.isPending && <Spinner />}
            {rebuild.isPending
              ? "Rebuilding…"
              : rebuild.data
                ? `Indexed ${rebuild.data.items} items · rebuild again`
                : "Rebuild index"}
          </button>
        </div>
        {(rebuild.error || (rebuild.data?.errors.length ?? 0) > 0) && (
          <div className="border-t border-zinc-200 px-4 py-2 dark:border-zinc-700">
            <ErrorBox error={rebuild.error ?? rebuild.data!.errors.join("\n")} />
          </div>
        )}
      </div>
    </div>
  );
}
