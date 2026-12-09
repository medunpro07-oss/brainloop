"use client";

import type { ReactNode } from "react";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`bl-card p-4 sm:p-5 ${className}`}>{children}</section>;
}

export function CardTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-3">
      <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">{children}</h2>
      {hint && <p className="mt-0.5 text-[13px] text-slate-400">{hint}</p>}
    </div>
  );
}

type BadgeKind = "synthetic" | "real" | "research" | "ok" | "warn" | "bad" | "neutral" | "info";

const BADGE_STYLES: Record<BadgeKind, string> = {
  synthetic: "bg-violet-500/15 text-violet-300 border-violet-400/30",
  real: "bg-teal-500/15 text-teal-300 border-teal-400/30",
  research: "bg-amber-500/15 text-amber-300 border-amber-400/30",
  ok: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
  warn: "bg-amber-500/15 text-amber-300 border-amber-400/30",
  bad: "bg-rose-500/15 text-rose-300 border-rose-400/30",
  neutral: "bg-slate-500/15 text-slate-300 border-slate-400/30",
  info: "bg-cyan-500/15 text-cyan-300 border-cyan-400/30",
};

export function Badge({ kind = "neutral", children }: { kind?: BadgeKind; children: ReactNode }) {
  return (
    <span className={`inline-flex whitespace-nowrap items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${BADGE_STYLES[kind]}`}>
      {children}
    </span>
  );
}

export function StatusDot({ kind }: { kind: "ok" | "warn" | "bad" | "idle" }) {
  const color = kind === "ok" ? "bg-emerald-400" : kind === "warn" ? "bg-amber-400" : kind === "bad" ? "bg-rose-400" : "bg-slate-500";
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${color} ${kind === "ok" ? "bl-live-dot" : ""}`} />;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-2)] px-4 py-8 text-center">
      <p className="font-semibold text-slate-300">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-slate-400">{children}</div>}
    </div>
  );
}

export function ErrorBanner({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
      {children}
    </div>
  );
}

export function SuccessBanner({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
      {children}
    </div>
  );
}

export function LoadingBlock({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-6 text-sm text-slate-400" role="status">
      <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-slate-600 border-t-cyan-300" />
      {label}
    </div>
  );
}

export function feedbackBadge(label: string | null | undefined) {
  if (label === "yes") return <Badge kind="ok">confirmed · yes</Badge>;
  if (label === "no") return <Badge kind="bad">rejected · no</Badge>;
  if (label === "uncertain") return <Badge kind="warn">uncertain</Badge>;
  return <Badge kind="neutral">unreviewed</Badge>;
}
