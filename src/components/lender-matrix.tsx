import type { ReactNode } from "react";

export function LenderMatrix({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="lender-matrix" role="region" aria-label={label} tabIndex={0}>
      <table aria-label={label}>{children}</table>
    </div>
  );
}
