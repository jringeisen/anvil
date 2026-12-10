import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type { Account } from "../lib/api";

export interface TerminalSession {
  key: string;
  account: Pick<Account, "id" | "label" | "color">;
  org: string;
  serverId: string;
  serverName: string;
  user: string;
}

interface Ctx {
  sessions: TerminalSession[];
  active: string | null;
  setActive: (key: string) => void;
  open: (s: Omit<TerminalSession, "key">) => void;
  close: (key: string) => void;
}

const TerminalContext = createContext<Ctx | null>(null);

/** Terminal sessions live above the router outlet so they survive navigation. */
export function TerminalProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const [active, setActive] = useState<string | null>(null);

  const open = useCallback(
    (s: Omit<TerminalSession, "key">) => {
      const key = crypto.randomUUID();
      setSessions((prev) => [...prev, { ...s, key }]);
      setActive(key);
      navigate("/terminals");
    },
    [navigate],
  );

  const close = useCallback((key: string) => {
    setSessions((prev) => {
      const i = prev.findIndex((s) => s.key === key);
      const next = prev.filter((s) => s.key !== key);
      setActive((cur) => (cur === key ? (next[Math.min(i, next.length - 1)]?.key ?? null) : cur));
      return next;
    });
  }, []);

  const value = useMemo(() => ({ sessions, active, setActive, open, close }), [sessions, active, open, close]);
  return <TerminalContext.Provider value={value}>{children}</TerminalContext.Provider>;
}

export function useTerminals() {
  const ctx = useContext(TerminalContext);
  if (!ctx) throw new Error("useTerminals must be used inside TerminalProvider");
  return ctx;
}
