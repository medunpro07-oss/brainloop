"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, fmt, fmtTime, type ModelInfo, type RecordingInfo, type Stats } from "@/lib/api";
import Adaptive from "@/components/Adaptive";
import BrainChat from "@/components/BrainChat";
import EventReview from "@/components/EventReview";
import Logs from "@/components/Logs";
import Logo from "@/components/Logo";
import Monitoring from "@/components/Monitoring";
import Icon, { type IconName } from "@/components/icons";
import { Badge, Card, CardTitle, EmptyState, ErrorBanner, LoadingBlock, StatusDot, SuccessBanner } from "@/components/ui";

type Tab = "overview" | "monitoring" | "events" | "adaptive" | "chat" | "logs";

const TABS: { id: Tab; label: string; sub: string; icon: IconName }[] = [
  { id: "overview", label: "Overview", sub: "Dashboard & guided demo", icon: "overview" },
  { id: "monitoring", label: "Monitoring", sub: "Offline EEG replay", icon: "monitoring" },
  { id: "events", label: "Event review", sub: "Patient & clinician labels", icon: "events" },
  { id: "adaptive", label: "Adaptive model", sub: "Train · evaluate · gate", icon: "adaptive" },
  { id: "chat", label: "BrainChat", sub: "Grounded data answers", icon: "chat" },
  { id: "logs", label: "Patient logs", sub: "Symptoms · meds · sleep", icon: "logs" },
];

export default function Home() {
  const [tab, setTab] = useState<Tab>("overview");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [recordings, setRecordings] = useState<RecordingInfo[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [activity, setActivity] = useState<{ id: string; kind: string; message: string; created_at: string }[]>([]);
  const [healthOk, setHealthOk] = useState<boolean | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [demoBusy, setDemoBusy] = useState("");
  const [demoMsg, setDemoMsg] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [s, r, m, a] = await Promise.all([api.stats(), api.recordings(), api.models(), api.activity()]);
      setStats(s);
      setRecordings(r);
      setModels(m);
      setActivity(a);
      setHealthOk(true);
    } catch {
      setHealthOk(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh, refreshKey]);
  const bump = useCallback(() => setRefreshKey((k) => k + 1), []);

  const guided = async (kind: string, fn: () => Promise<string>) => {
    setDemoBusy(kind);
    setDemoMsg(null);
    setDemoError(null);
    try {
      setDemoMsg(await fn());
    } catch (e) {
      setDemoError(e instanceof Error ? e.message : String(e));
    } finally {
      setDemoBusy("");
      bump();
    }
  };

  const activeModels = models.filter((m) => m.status === "active");
  const unreviewed = stats ? Math.max(0, stats.candidate_events - stats.reviewed_events) : 0;

  const selectTab = (t: Tab) => { setTab(t); setMobileOpen(false); };

  const navContent = (isCollapsed: boolean) => (
    <>
      <nav aria-label="Workspaces" className="flex-1 space-y-1">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => selectTab(t.id)}
              aria-current={active ? "page" : undefined}
              title={isCollapsed ? t.label : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                active
                  ? "bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-400/30"
                  : "text-slate-300 hover:bg-white/[0.04] hover:text-white"
              }`}
            >
              <Icon name={t.icon} />
              {!isCollapsed && (
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm font-medium leading-tight">
                    {t.label}
                    {t.id === "events" && unreviewed > 0 && (
                      <span className="rounded-full bg-amber-400/20 px-1.5 py-px text-[11px] font-bold text-amber-200">{unreviewed}</span>
                    )}
                  </span>
                  <span className="block truncate text-[11px] text-slate-500">{t.sub}</span>
                </span>
              )}
              {isCollapsed && t.id === "events" && unreviewed > 0 && (
                <span className="ml-auto rounded-full bg-amber-400/20 px-1.5 py-px text-[11px] font-bold text-amber-200">{unreviewed}</span>
              )}
            </button>
          );
        })}
      </nav>
      {!isCollapsed && (
        <div className="space-y-2 border-t border-[var(--border)] pt-3">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <StatusDot kind={healthOk ? "ok" : healthOk === false ? "bad" : "idle"} />
            {healthOk == null ? "Connecting to API…" : healthOk ? "API connected · :8000" : "API unreachable — start uvicorn on :8000"}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            Research use only. Offline recorded replay — never live monitoring, diagnosis, or treatment.
          </p>
        </div>
      )}
    </>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Desktop sidebar */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] p-3 lg:flex ${collapsed ? "w-[76px]" : "w-64"}`}
        aria-label="Primary"
      >
        <div className="mb-5 flex items-center gap-3 px-1.5 pt-1">
          <Logo size={collapsed ? 34 : 38} />
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold tracking-tight">BrainLoop</p>
              <p className="text-[11px] font-medium uppercase tracking-widest text-cyan-300/80">v1.0 · CORTEX</p>
            </div>
          )}
        </div>
        {navContent(collapsed)}
        <button
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="mt-3 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs text-slate-400 hover:border-[var(--border-strong)] hover:text-slate-200"
        >
          {collapsed ? "›" : "‹ Collapse"}
        </button>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button aria-label="Close navigation" className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-[var(--border)] bg-[var(--surface)] p-3">
            <div className="mb-5 flex items-center gap-3 px-1.5 pt-1">
              <Logo size={36} />
              <div>
                <p className="text-[15px] font-bold tracking-tight">BrainLoop</p>
                <p className="text-[11px] font-medium uppercase tracking-widest text-cyan-300/80">v1.0 · CORTEX</p>
              </div>
              <button onClick={() => setMobileOpen(false)} aria-label="Close menu" className="ml-auto rounded-lg border border-[var(--border)] px-2.5 py-1 text-slate-300">×</button>
            </div>
            {navContent(false)}
          </aside>
        </div>
      )}

      <div className="min-w-0 flex-1">
        {/* Top bar (mobile menu + persistent research framing) */}
        <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[#0a0f16]/92 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 lg:px-8">
            <button
              className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-slate-200 lg:hidden"
              aria-expanded={mobileOpen}
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
            >
              <Icon name="menu" size={18} />
            </button>
            <div className="flex items-center gap-3 lg:hidden">
              <Logo size={30} />
              <div>
                <p className="text-sm font-bold leading-tight">BrainLoop</p>
                <p className="text-[10px] font-medium uppercase tracking-widest text-cyan-300/80">v1.0 · Offline replay</p>
              </div>
            </div>
            <h1 className="hidden text-[15px] font-semibold tracking-tight lg:block">
              {TABS.find((t) => t.id === tab)?.label}
              <span className="ml-2 text-sm font-normal text-slate-500">{TABS.find((t) => t.id === tab)?.sub}</span>
            </h1>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <span className="lg:hidden"><StatusDot kind={healthOk ? "ok" : healthOk === false ? "bad" : "idle"} /></span>
              <Badge kind="research">RESEARCH ONLY — NOT A MEDICAL DEVICE</Badge>
              <span className="hidden md:inline"><Badge kind="synthetic">SYNTHETIC + REAL RESEARCH DATA LABELLED</Badge></span>
            </div>
          </div>
          {/* Mobile tab chips (quick switching without opening the drawer) */}
          <nav aria-label="Workspaces (quick)" className="flex gap-1.5 overflow-x-auto px-4 pb-2.5 lg:hidden">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => selectTab(t.id)}
                aria-current={tab === t.id ? "page" : undefined}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium ${tab === t.id ? "bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/40" : "bg-white/[0.04] text-slate-300"}`}
              >
                {t.label}{t.id === "events" && unreviewed > 0 ? ` (${unreviewed})` : ""}
              </button>
            ))}
          </nav>
        </header>

        <main key={tab} className="bl-view-in mx-auto max-w-7xl px-4 py-6 lg:px-8">
          {tab === "overview" && (
            <Overview
              stats={stats} recordings={recordings} activeModels={activeModels} activity={activity}
              demoBusy={demoBusy} demoMsg={demoMsg} demoError={demoError} guided={guided}
              goTo={selectTab} healthOk={healthOk}
            />
          )}
          {tab === "monitoring" && <Monitoring recordings={recordings} models={models} onEventsChanged={bump} />}
          {tab === "events" && <EventReview recordings={recordings} models={models} refreshKey={refreshKey} onChanged={bump} />}
          {tab === "adaptive" && <Adaptive recordings={recordings} models={models} refreshKey={refreshKey} onChanged={bump} />}
          {tab === "chat" && <BrainChat />}
          {tab === "logs" && <Logs refreshKey={refreshKey} />}

          <footer className="mt-10 border-t border-[var(--border)] pt-4 text-xs leading-relaxed text-slate-500">
            BrainLoop v1.0 is a local research prototype. It is <b className="text-slate-400">not</b> a medical device and must never be used for
            diagnosis, treatment, emergency response, seizure forecasting, implanted-device control, live patient
            monitoring, or monitoring unsuspecting people. Classifier scores are uncalibrated. Synthetic results
            validate software only — they are not physiological or clinical evidence.
          </footer>
        </main>
      </div>
    </div>
  );
}

function Overview({ stats, recordings, activeModels, activity, demoBusy, demoMsg, demoError, guided, goTo, healthOk }: {
  stats: Stats | null;
  recordings: RecordingInfo[];
  activeModels: ModelInfo[];
  activity: { id: string; kind: string; message: string; created_at: string }[];
  demoBusy: string;
  demoMsg: string | null;
  demoError: string | null;
  guided: (kind: string, fn: () => Promise<string>) => Promise<void>;
  goTo: (t: Tab) => void;
  healthOk: boolean | null;
}) {
  const cards: { label: string; value: ReactNode; sub: string; accent: string }[] = [
    { label: "Candidate events", value: stats?.candidate_events ?? "—", sub: "model-detected, persisted once each", accent: "border-t-cyan-400" },
    { label: "Reviewed", value: stats?.reviewed_events ?? "—", sub: "yes / no / uncertain labels recorded", accent: "border-t-teal-400" },
    { label: "Confirmed (yes)", value: stats?.confirmed_events ?? "—", sub: "weak positive labels (patient 0.35 · clinician 1.0)", accent: "border-t-emerald-400" },
    { label: "Rejected (no)", value: stats?.rejected_events ?? "—", sub: "weak negative labels — not proof of no seizure", accent: "border-t-rose-400" },
    { label: "Uncertain", value: stats?.uncertain_events ?? "—", sub: "excluded from training by design", accent: "border-t-amber-400" },
  ];

  return (
    <section className="space-y-4">
      <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
        Local human-in-the-loop EEG seizure-<span className="text-slate-200">detection</span> research prototype
        (inspired by Goldblum et al., <i>Nature Medicine</i> 2026). Synthetic recordings and real public
        CHB-MIT research EEG are always labelled distinctly.
      </p>

      {healthOk === false && (
        <ErrorBanner>
          The API is unreachable. Start it with <code className="rounded bg-black/30 px-1">scripts/start.ps1</code> or{" "}
          <code className="rounded bg-black/30 px-1">python -m uvicorn brainloop.api.app:app --port 8000</code>, then this page refreshes automatically on next navigation.
        </ErrorBanner>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className={`bl-card border-t-2 p-4 ${c.accent}`}>
            <p className="text-[28px] font-bold leading-none tracking-tight tabular-nums">{c.value}</p>
            <p className="mt-2 text-[11px] font-semibold uppercase tracking-widest text-slate-400">{c.label}</p>
            <p className="mt-1 text-xs leading-snug text-slate-500">{c.sub}</p>
          </div>
        ))}
      </div>

      <Card>
        <CardTitle hint="The complete loop on synthetic data: seed → replay → feedback → train & evaluate on untouched data. Real-data models keep their (unfavourable) results in Adaptive.">
          Guided demonstration
        </CardTitle>
        <ol className="grid gap-3 text-sm text-slate-300 md:grid-cols-3">
          {[
            ["1 · Seed", "Deterministic synthetic recordings; baseline trains on synthetic subjects A/B only."],
            ["2 · Replay", "Offline replay of the demo-patient recording; candidate events persist."],
            ["3 · Feedback → adapt", "Label events, then train a candidate judged on untouched future data behind the promotion gate."],
          ].map(([t, d]) => (
            <li key={t} className="rounded-xl bg-[var(--surface-2)] px-3.5 py-3 ring-1 ring-[var(--border)]">
              <p className="font-semibold text-cyan-200">{t}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-400">{d}</p>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap gap-2">
          <button disabled={demoBusy !== ""} onClick={() => guided("seed", async () => {
            await api.seedDemo();
            return "Demo seeded: 4 synthetic recordings, baseline-synthetic-demo-v1 trained (subjects a/b only) and active, adaptation recording replayed. Open Monitoring or Event Review next.";
          })} className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">
            {demoBusy === "seed" ? "Seeding…" : "1 · Seed demo"}
          </button>
          <button disabled={demoBusy !== ""} onClick={() => guided("feedback", async () => {
            const r = await api.demoFeedback();
            return `Demonstration feedback applied to ${r.count} event(s) (source: demonstration_patient — simulated, weak weight 0.35). Open Adaptive to train the candidate.`;
          })} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
            {demoBusy === "feedback" ? "Applying…" : "2 · Simulate patient feedback"}
          </button>
          <button disabled={demoBusy !== ""} onClick={() => guided("train", async () => {
            const r = await api.trainPersonalized("baseline-synthetic-demo-v1", "synthetic_demo_evaluation");
            return `Candidate ${r.candidate_model_id} trained and evaluated against the baseline on untouched synthetic_demo_evaluation. Not promoted — review the gate in Adaptive, then promote manually if it passes.`;
          })} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50">
            {demoBusy === "train" ? "Training…" : "3 · Train candidate & evaluate"}
          </button>
          <button onClick={() => goTo("monitoring")} className="rounded-lg border border-[var(--border-strong)] px-4 py-2 text-sm text-slate-200 hover:bg-white/[0.04]">
            Open Monitoring →
          </button>
        </div>
        {demoMsg && <div className="mt-3"><SuccessBanner>{demoMsg}</SuccessBanner></div>}
        {demoError && <div className="mt-3"><ErrorBanner>{demoError}</ErrorBanner></div>}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardTitle hint="Scores are uncalibrated — not clinical probabilities.">Active model(s)</CardTitle>
          {stats === null && healthOk === null ? (
            <LoadingBlock label="Loading model status…" />
          ) : activeModels.length === 0 ? (
            <EmptyState title="No active model">
              Seed the demo to train the synthetic baseline, or register a real-data model (Adaptive).
            </EmptyState>
          ) : (
            <ul className="space-y-2 text-sm">
              {activeModels.map((m) => (
                <li key={m.id} className="rounded-xl bg-[var(--surface-2)] px-3.5 py-3 ring-1 ring-[var(--border)]">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold break-all">{m.id}</span>
                    <Badge kind="info">{m.kind}</Badge>
                    <span className="text-xs text-slate-400">threshold {fmt(m.threshold, 2)} · {m.channels.length} channels</span>
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-slate-400 break-words">
                    trained on: {Array.isArray(m.training_config.train_subjects) ? (m.training_config.train_subjects as string[]).join(", ") : "n/a"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-200">Recent activity</h3>
          {activity.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing yet — activity appears here as you seed, replay, label, and train.</p>
          ) : (
            <ul className="space-y-2 text-sm text-slate-300">
              {activity.slice(0, 8).map((a) => (
                <li key={a.id} className="flex gap-2.5 break-words">
                  <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400/70" />
                  <span><span className="font-mono text-[11px] uppercase tracking-wide text-slate-500">{a.kind}</span><br />{a.message}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="min-w-0">
          <CardTitle hint="Synthetic = generator annotations (not clinical evidence). Real = CHB-MIT research recordings with provenance.">
            Recordings &amp; provenance
          </CardTitle>
          {recordings.length === 0 ? (
            <EmptyState title="No recordings stored">
              Seed the demo for synthetic recordings, or acquire CHB-MIT data (see README / DATASET_MANIFEST.md).
            </EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-[11px] uppercase tracking-widest text-slate-500">
                  <tr><th className="py-1 pr-2 font-semibold">#</th><th className="pr-2 font-semibold">Recording</th><th className="pr-2 font-semibold">Provenance</th><th className="pr-2 font-semibold">Partition</th><th className="font-semibold">Duration</th></tr>
                </thead>
                <tbody>
                  {recordings.map((r) => (
                    <tr key={r.id} className="border-t border-[var(--border)]">
                      <td className="py-2 pr-2 text-slate-500">{r.chronological_index}</td>
                      <td className="pr-2 font-mono text-xs">{r.id}<span className="block text-slate-500">{r.subject_id} · {r.channels.length} ch · {fmtTime(r.duration)}</span></td>
                      <td className="pr-2">{r.is_synthetic ? <Badge kind="synthetic">SYNTHETIC</Badge> : <Badge kind="real">REAL · {r.source.toUpperCase()}</Badge>}</td>
                      <td className="pr-2 text-slate-300">{r.partition}</td>
                      <td className="text-slate-300">{fmt(r.duration, 0)}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </section>
  );
}
