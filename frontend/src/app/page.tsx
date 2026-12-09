"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmt, fmtTime, type ModelInfo, type RecordingInfo, type Stats } from "@/lib/api";
import Adaptive from "@/components/Adaptive";
import BrainChat from "@/components/BrainChat";
import EventReview from "@/components/EventReview";
import Logs from "@/components/Logs";
import Monitoring from "@/components/Monitoring";

type Tab = "overview" | "monitoring" | "events" | "adaptive" | "chat" | "logs";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "monitoring", label: "Monitoring (replay)" },
  { id: "events", label: "Event review" },
  { id: "adaptive", label: "Adaptive model" },
  { id: "chat", label: "BrainChat" },
  { id: "logs", label: "Patient logs" },
];

export default function Home() {
  const [tab, setTab] = useState<Tab>("overview");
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

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16">
      <header className="flex flex-wrap items-center gap-3 py-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">BrainLoop <span className="text-base font-normal text-slate-400">v1.0 · Operation CORTEX FINAL</span></h1>
          <p className="text-sm text-slate-400">
            Local human-in-the-loop EEG seizure-<b>detection</b> research prototype (inspired by Goldblum et al., <i>Nature Medicine</i> 2026).
          </p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <span className="rounded bg-violet-700 px-2 py-1 text-xs font-semibold text-white">SYNTHETIC DEMO DATA</span>
          <span className="rounded bg-amber-700 px-2 py-1 text-xs font-semibold text-white">RESEARCH ONLY — NOT A MEDICAL DEVICE</span>
          <span className={`rounded px-2 py-1 text-xs font-semibold text-white ${healthOk ? "bg-emerald-700" : healthOk === false ? "bg-rose-700" : "bg-slate-600"}`}>
            API {healthOk == null ? "…" : healthOk ? "connected" : "unreachable — start uvicorn on :8000"}
          </span>
        </div>
      </header>

      <nav className="mb-6 flex flex-wrap gap-2" aria-label="Workspaces">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === t.id ? "bg-sky-700 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
          >
            {t.label}
            {t.id === "events" && stats ? ` (${stats.candidate_events - stats.reviewed_events} unreviewed)` : ""}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {[
              { label: "Candidate events", value: stats?.candidate_events ?? "—" },
              { label: "Reviewed", value: stats?.reviewed_events ?? "—" },
              { label: "Confirmed (yes)", value: stats?.confirmed_events ?? "—" },
              { label: "Rejected (no)", value: stats?.rejected_events ?? "—" },
              { label: "Uncertain", value: stats?.uncertain_events ?? "—" },
            ].map((c) => (
              <div key={c.label} className="rounded-xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-2xl font-bold">{c.value}</p>
                <p className="text-xs uppercase tracking-wide text-slate-500">{c.label}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
            <h2 className="font-semibold">Guided demo (synthetic vertical slice)</h2>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-300">
              <li><b>Seed</b> — deterministic synthetic recordings + baseline trained on synthetic subjects a/b only.</li>
              <li><b>Replay</b> the demo-patient adaptation recording in Monitoring; candidate events are persisted.</li>
              <li><b>Feedback</b> — label events in Event Review (or simulate patient feedback), then the Adaptive workspace trains a candidate and compares it on untouched future data.</li>
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={demoBusy !== ""} onClick={() => guided("seed", async () => {
                await api.seedDemo();
                return "Demo seeded: 4 synthetic recordings, baseline-synthetic-demo-v1 trained (subjects a/b only) and active, adaptation recording replayed. Go to Monitoring or Event Review.";
              })} className="rounded bg-sky-600 px-4 py-2 text-sm font-semibold hover:bg-sky-500 disabled:opacity-50">
                {demoBusy === "seed" ? "Seeding…" : "1 · Seed demo"}
              </button>
              <button disabled={demoBusy !== ""} onClick={() => guided("feedback", async () => {
                const r = await api.demoFeedback();
                return `Demonstration feedback applied to ${r.count} event(s) (source: demonstration_patient — simulated, weak weight 0.35). Open Adaptive to train the candidate.`;
              })} className="rounded bg-violet-700 px-4 py-2 text-sm font-semibold hover:bg-violet-600 disabled:opacity-50">
                {demoBusy === "feedback" ? "Applying…" : "2 · Simulate patient feedback"}
              </button>
              <button disabled={demoBusy !== ""} onClick={() => guided("train", async () => {
                const r = await api.trainPersonalized("baseline-synthetic-demo-v1", "synthetic_demo_evaluation");
                return `Candidate ${r.candidate_model_id} trained and evaluated against the baseline on untouched synthetic_demo_evaluation. Not promoted — review it in Adaptive, then promote manually if appropriate.`;
              })} className="rounded bg-emerald-700 px-4 py-2 text-sm font-semibold hover:bg-emerald-600 disabled:opacity-50">
                {demoBusy === "train" ? "Training…" : "3 · Train candidate & evaluate"}
              </button>
            </div>
            {demoMsg && <div className="mt-3 rounded border border-emerald-700 bg-emerald-950/50 p-3 text-sm text-emerald-200">{demoMsg}</div>}
            {demoError && <div className="mt-3 rounded border border-rose-700 bg-rose-950/50 p-3 text-sm text-rose-200">{demoError}</div>}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-4">
              <h2 className="mb-2 font-semibold">Active model(s)</h2>
              {activeModels.length === 0 ? (
                <p className="text-sm text-slate-400">No active model. Seed the demo to train the synthetic baseline.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {activeModels.map((m) => (
                    <li key={m.id} className="rounded bg-slate-800 px-3 py-2">
                        <span className="font-mono text-xs break-all">{m.id}</span> · {m.kind} · threshold {fmt(m.threshold, 2)} · {m.channels.length} channels
                      <span className="block text-xs text-slate-400 break-words">
                        trained on: {Array.isArray(m.training_config.train_subjects) ? (m.training_config.train_subjects as string[]).join(", ") : "n/a"} · score is uncalibrated, not a clinical probability
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <h2 className="mb-2 mt-5 font-semibold">Recent activity</h2>
              {activity.length === 0 ? (
                <p className="text-sm text-slate-400">Nothing yet.</p>
              ) : (
                <ul className="space-y-1 text-sm text-slate-300">
                  {activity.slice(0, 8).map((a) => (
                    <li key={a.id} className="break-words"><span className="text-slate-500">{a.kind}</span> — {a.message}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-4">
              <h2 className="mb-2 font-semibold">Recordings (chronological)</h2>
              {recordings.length === 0 ? (
                <p className="text-sm text-slate-400">No recordings stored. Seed the demo.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs uppercase text-slate-500">
                      <tr><th className="py-1 pr-2">#</th><th className="pr-2">Recording</th><th className="pr-2">Type</th><th className="pr-2">Partition</th><th>Duration</th></tr>
                    </thead>
                    <tbody>
                      {recordings.map((r) => (
                        <tr key={r.id} className="border-t border-slate-800">
                          <td className="py-2 pr-2">{r.chronological_index}</td>
                          <td className="pr-2 font-mono text-xs">{r.id}<span className="block text-slate-500">{r.subject_id} · {r.channels.length} ch · {fmtTime(r.duration)}</span></td>
                          <td className="pr-2">{r.is_synthetic ? <span className="rounded bg-violet-700 px-1.5 py-0.5 text-[11px] text-white">synthetic</span> : r.source}</td>
                          <td className="pr-2">{r.partition}</td>
                          <td>{fmt(r.duration, 0)}s</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Synthetic intervals are generator annotations, not clinical evidence. Real CHB-MIT recordings (if acquired) are labeled with their source and provenance.
              </p>
            </div>
          </div>
        </section>
      )}

      {tab === "monitoring" && <Monitoring recordings={recordings} models={models} onEventsChanged={bump} />}
      {tab === "events" && <EventReview recordings={recordings} models={models} refreshKey={refreshKey} onChanged={bump} />}
      {tab === "adaptive" && <Adaptive recordings={recordings} models={models} refreshKey={refreshKey} onChanged={bump} />}
      {tab === "chat" && <BrainChat />}
      {tab === "logs" && <Logs refreshKey={refreshKey} />}

      <footer className="mt-10 border-t border-slate-800 pt-4 text-xs leading-relaxed text-slate-500">
        BrainLoop v1.0 is a local research prototype. It is <b>not</b> a medical device and must never be used for
        diagnosis, treatment, emergency response, seizure forecasting, implanted-device control, live patient
        monitoring, or monitoring unsuspecting people. Classifier scores are uncalibrated. Synthetic results
        validate software only — they are not physiological or clinical evidence.
      </footer>
    </div>
  );
}
