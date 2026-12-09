import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BrainLoop v1.0 — EEG research prototype",
  description:
    "Local human-in-the-loop EEG seizure-detection research prototype. Offline replay of synthetic and public research EEG; not for clinical use.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
