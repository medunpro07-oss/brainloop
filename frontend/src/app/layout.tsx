import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BrainLoop — EEG research workspace",
  description: "Offline EEG replay, evidence review and evaluation for human-in-the-loop research.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
