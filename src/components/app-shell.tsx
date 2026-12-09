import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { release02Features } from "../domain/release02/features";
import { staffFromTicket } from "../server/staff";
import { ArrowUpRight, ShieldCheck, Layers3 } from "lucide-react";
import { ShellNavigation, Breadcrumbs } from "./shell-navigation";

export async function AppShell({ children }: { children: ReactNode }) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Workspace navigation">
        <a className="brand" href="/applications">
          <span className="brand-mark">
            <Layers3 size={20} aria-hidden="true" />
          </span>
          CreditOS
        </a>
        <div className="workspace-label">Credit operations</div>
        <ShellNavigation admin={staff.role === "ADMIN"} appointments={release02Features().FIELD_COPILOT} lenderCatalog={release02Features().LENDER_V2} />
        <div className="sidebar-bottom">
          <div className="demo-note">
            <ShieldCheck size={17} aria-hidden="true" />
            <span>
              Synthetic workspace
              <br />
              <small>No real borrower data</small>
            </span>
          </div>
          <a className="account-link" href="/">
            <span className="avatar">
              {staff.role === "ADMIN" ? "AD" : "AN"}
            </span>
            <span>
              {staff.role === "ADMIN" ? "Admin account" : "Analyst account"}
              <small>
                {staff.role === "ADMIN" ? "Administrator" : "Credit analyst"}
              </small>
            </span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
      </aside>
      <div className="workspace-column">
        <header className="topbar">
          <Breadcrumbs />
          <div className="topbar-meta">
            <span className="staff-role">
              {staff.role === "ADMIN" ? "Admin" : "Analyst"}
            </span>
            <span className="environment">
              <span className="environment-dot" />
              {process.env.MODE === "live" ? "Live mode" : "Replay mode"}
            </span>
          </div>
        </header>
        <div id="workspace" className="workspace-content" tabIndex={-1}>
          {children}
        </div>
        <footer className="workspace-footer">
          CreditOS · VS-01 <span>Independent lender review required</span>
        </footer>
      </div>
    </div>
  );
}
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="public-shell">
      <header>
        <a className="brand" href="/borrower">
          <span className="brand-mark">
            <Layers3 size={20} aria-hidden="true" />
          </span>
          CreditOS
        </a>
        <span className="secure-label">
          <ShieldCheck size={16} aria-hidden="true" /> Secure application
        </span>
      </header>
      <div className="public-content">{children}</div>
      <footer>Synthetic demo · Your progress is saved securely</footer>
    </div>
  );
}
