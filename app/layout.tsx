import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Repo Explainer", description: "Understand any GitHub repo in minutes" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-neutral-950 antialiased">{children}</body>
    </html>
  );
}
