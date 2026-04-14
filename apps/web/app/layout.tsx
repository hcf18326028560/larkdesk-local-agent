import "./globals.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { AppChrome } from "../components/app-chrome";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="app-body">
        <AppChrome>{children}</AppChrome>
      </body>
    </html>
  );
}
