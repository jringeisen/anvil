import { useTerminals } from "./sessions";
import { TerminalPane } from "./TerminalPane";

/**
 * Always mounted by Layout so sessions keep running while you browse;
 * only shown on the /terminals route.
 */
export function TerminalDock({ visible }: { visible: boolean }) {
  const { sessions, active, setActive, close } = useTerminals();

  return (
    <div className={`flex h-full flex-col ${visible ? "" : "hidden"}`}>
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-zinc-200 bg-zinc-100 px-2 pt-2 dark:border-zinc-800 dark:bg-zinc-900">
        {sessions.map((s) => (
          <div
            key={s.key}
            className={`group flex items-center gap-2 rounded-t-md px-3 py-1.5 text-xs ${
              s.key === active ? "bg-[#09090b] text-zinc-100" : "text-zinc-600 hover:bg-zinc-200 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            <button className="flex items-center gap-2" onClick={() => setActive(s.key)}>
              <span className="size-2 rounded-full" style={{ background: s.account.color }} />
              <span className="font-medium">{s.account.label}</span>
              <span className="opacity-70">
                {s.user}@{s.serverName}
              </span>
            </button>
            <button
              className="ml-1 rounded px-1 opacity-50 hover:bg-zinc-700 hover:opacity-100"
              title="Close session"
              onClick={() => close(s.key)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="min-h-0 flex-1 bg-[#09090b]">
        {sessions.length === 0 && (
          <div className="p-6 text-sm text-zinc-400">No open sessions. Open a server and choose “Open terminal”.</div>
        )}
        {sessions.map((s) => (
          <TerminalPane key={s.key} session={s} visible={visible && s.key === active} />
        ))}
      </div>
    </div>
  );
}
