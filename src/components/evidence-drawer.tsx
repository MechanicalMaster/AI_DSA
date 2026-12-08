"use client";

import { useId, useRef, type ReactNode } from "react";
import { Button } from "./ui/button";

export function EvidenceDrawer({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Button ref={trigger} type="button" size="sm" variant="outline" aria-haspopup="dialog"
        aria-label={"View evidence for " + title}
        onClick={() => dialog.current?.showModal()}>
        View evidence
      </Button>
      <dialog ref={dialog} aria-labelledby={headingId} className="evidence-drawer"
        onClose={() => trigger.current?.focus()}>
        <div className="evidence-drawer-header">
          <h2 id={headingId}>{title}</h2>
          <Button type="button" variant="outline" onClick={() => dialog.current?.close()}>
            Close evidence
          </Button>
        </div>
        {children}
      </dialog>
    </>
  );
}
