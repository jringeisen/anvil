import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { ConfirmModal, type ConfirmTarget } from "./ConfirmModal";

export interface ActionSpec {
  title: string;
  confirmLabel: string;
  body?: ReactNode;
  danger?: boolean;
  typeToConfirm?: string;
  /** Shown after Forge accepts the request (omit when progress is shown elsewhere). */
  doneMessage?: string;
  run: () => Promise<unknown>;
  onDone?: () => void;
}

/**
 * One confirmation dialog shared by many buttons. Call `ask(spec)` from a button;
 * render `modal` once; show `lastDone` as feedback.
 */
export function useConfirmedAction(target: ConfirmTarget | undefined) {
  const [spec, setSpec] = useState<ActionSpec | null>(null);
  const [lastDone, setLastDone] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (s: ActionSpec) => s.run(),
    onSuccess: (_, s) => {
      setSpec(null);
      if (s.doneMessage) setLastDone(`${s.doneMessage} · ${new Date().toLocaleTimeString()}`);
      s.onDone?.();
    },
  });

  const modal =
    spec && target ? (
      <ConfirmModal
        title={spec.title}
        target={target}
        confirmLabel={spec.confirmLabel}
        danger={spec.danger}
        typeToConfirm={spec.typeToConfirm}
        pending={mutation.isPending}
        error={mutation.error}
        onConfirm={() => mutation.mutate(spec)}
        onClose={() => {
          setSpec(null);
          mutation.reset();
        }}
      >
        {spec.body}
      </ConfirmModal>
    ) : null;

  return {
    ask: (s: ActionSpec) => {
      mutation.reset();
      setSpec(s);
    },
    modal,
    lastDone,
  };
}
