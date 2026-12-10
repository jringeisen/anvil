import { useEffect, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { openUrl } from "@tauri-apps/plugin-opener";
import "@xterm/xterm/css/xterm.css";
import { api } from "../lib/api";
import type { TerminalSession } from "./sessions";

type State = { phase: "connecting" } | { phase: "open"; id: number } | { phase: "closed"; code: number | null; error?: string };

const THEME = {
  background: "#09090b",
  foreground: "#e4e4e7",
  cursor: "#e4e4e7",
  selectionBackground: "#3f3f46",
};

/** One xterm.js terminal bound to one ssh session in Rust. */
export function TerminalPane({ session, visible }: { session: TerminalSession; visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const [state, setState] = useState<State>({ phase: "connecting" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const el = host.current!;
    const term = new Terminal({
      fontFamily: '"SF Mono", Menlo, monospace',
      fontSize: 12,
      cursorBlink: true,
      scrollback: 10_000,
      macOptionIsMeta: true,
      theme: THEME,
    });
    const fit = new FitAddon();
    fitRef.current = fit;
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon((_e, uri) => void openUrl(uri)));
    term.open(el);
    fit.fit();

    // ⌘C copies the selection (otherwise it would be sent to the server); ⌘K clears.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === "keydown" && e.metaKey && e.key === "c" && term.hasSelection()) {
        void navigator.clipboard.writeText(term.getSelection());
        return false;
      }
      if (e.type === "keydown" && e.metaKey && e.key === "k") {
        term.clear();
        return false;
      }
      return true;
    });

    let id: number | null = null;
    let disposed = false;
    const onData = new Channel<ArrayBuffer>();
    onData.onmessage = (buf) => term.write(new Uint8Array(buf));
    const onExit = new Channel<{ code: number | null }>();
    onExit.onmessage = ({ code }) => {
      id = null;
      term.write(`\r\n\x1b[2m[session ended${code != null ? `, exit ${code}` : ""}]\x1b[0m\r\n`);
      if (!disposed) setState({ phase: "closed", code });
    };

    term.write(`\x1b[2mConnecting to ${session.user}@${session.serverName}…\x1b[0m\r\n`);
    api
      .terminalOpen(
        { accountId: session.account.id, org: session.org, serverId: session.serverId, user: session.user },
        term.cols,
        term.rows,
        onData,
        onExit,
      )
      .then((sid) => {
        if (disposed) {
          void api.terminalClose(sid);
          return;
        }
        id = sid;
        // Resizes while connecting were dropped (no id yet): sync the PTY to the real size now,
        // or the remote shell wraps lines at the wrong column.
        fit.fit();
        void api.terminalResize(sid, term.cols, term.rows);
        setState({ phase: "open", id: sid });
        term.focus();
      })
      .catch((err) => {
        term.write(`\x1b[31m${String(err)}\x1b[0m\r\n`);
        if (!disposed) setState({ phase: "closed", code: null, error: String(err) });
      });

    const input = term.onData((d) => {
      if (id != null) void api.terminalWrite(id, d);
    });
    const resize = term.onResize(({ cols, rows }) => {
      if (id != null) void api.terminalResize(id, cols, rows);
    });
    const observer = new ResizeObserver(() => {
      if (el.offsetParent !== null) fit.fit();
    });
    observer.observe(el);
    // Glyph metrics can change once the font is ready; refit so cols match what is drawn.
    void document.fonts.ready.then(() => {
      if (!disposed && el.offsetParent !== null) fit.fit();
    });

    return () => {
      disposed = true;
      observer.disconnect();
      input.dispose();
      resize.dispose();
      if (id != null) void api.terminalClose(id);
      term.dispose();
    };
  }, [session, attempt]);

  // Refit when a hidden tab becomes visible.
  useEffect(() => {
    if (visible) requestAnimationFrame(() => fitRef.current?.fit());
  }, [visible]);

  return (
    <div className={`relative h-full ${visible ? "" : "hidden"}`}>
      <div ref={host} className="h-full bg-[#09090b] p-2" />
      {state.phase === "closed" && (
        <div className="absolute right-4 bottom-4 flex items-center gap-2 rounded-md bg-zinc-800/90 px-3 py-2 text-xs text-zinc-200 shadow">
          {state.error?.includes("Permission denied") || state.code === 255
            ? "Could not connect. Is Anvil's key authorized on this server?"
            : "Disconnected"}
          <button className="rounded bg-zinc-100 px-2 py-0.5 font-medium text-zinc-900" onClick={() => setAttempt((a) => a + 1)}>
            Reconnect
          </button>
        </div>
      )}
    </div>
  );
}
