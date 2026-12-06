import "./globals.css";
import { GeistSans } from "geist/font/sans";
import type { ReactNode } from "react";
export const metadata = { title: "CreditOS | Staff access" };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body className={GeistSans.variable}>{children}</body></html>;
}
