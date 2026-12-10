import { useState, type ReactNode } from "react";
import type { Account } from "../lib/api";
import { Button, ErrorBox, Field, Input, Modal } from "./ui";

export interface ConfirmTarget {
  account: Account;
  org: string;
  server?: string;
  site?: string;
}

/** Names exactly whose infrastructure an action will touch. */
export function TargetBadge({ target }: { target: ConfirmTarget }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-800">
      <span className="size-2.5 rounded-full" style={{ background: target.account.color }} />
      <strong>{target.account.label}</strong>
      <span className="text-zinc-400">/</span>
      <span>{target.org}</span>
      {target.server && (
        <>
          <span className="text-zinc-400">/</span>
          <span>{target.server}</span>
        </>
      )}
      {target.site && (
        <>
          <span className="text-zinc-400">/</span>
          <strong>{target.site}</strong>
        </>
      )}
    </div>
  );
}

/**
 * Confirmation for anything that changes a client's infrastructure.
 * With `typeToConfirm`, the user must type that text before confirming.
 */
export function ConfirmModal({
  title,
  target,
  confirmLabel,
  danger,
  typeToConfirm,
  pending,
  error,
  onConfirm,
  onClose,
  children,
  wide,
}: {
  wide?: boolean;
  title: string;
  target: ConfirmTarget;
  confirmLabel: string;
  danger?: boolean;
  typeToConfirm?: string;
  pending?: boolean;
  error?: unknown;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [typed, setTyped] = useState("");
  const ok = !typeToConfirm || typed === typeToConfirm;
  return (
    <Modal title={title} onClose={onClose} wide={wide}>
      <div className="space-y-3 text-sm">
        <TargetBadge target={target} />
        {children}
        {typeToConfirm && (
          <Field label={`Type "${typeToConfirm}" to confirm`}>
            <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
          </Field>
        )}
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            autoFocus={!typeToConfirm}
            variant={danger ? "danger" : "primary"}
            disabled={!ok || pending}
            onClick={onConfirm}
          >
            {pending ? "Working…" : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
