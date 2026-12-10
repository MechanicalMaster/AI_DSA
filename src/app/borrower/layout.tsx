import type { ReactNode } from "react";
import { PublicShell } from "../../components/app-shell";
import "./borrower-ux.css";
export default function Layout({ children }: { children: ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
