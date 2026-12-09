"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmt, type EvaluationInfo, type ModelInfo, type RecordingInfo } from "@/lib/api";
import { Badge, Card, CardTitle, EmptyState, ErrorBanner, LoadingBlock } from "./ui";

function MetricCell({ v, digits = 3 }: { v: unknown; digits?: number }) {
  const n = typeof v === "number" ? v : null;
  return <span>{n == null ? "n/a" : fmt(n, digits)}</span>;
}

function deltaVal(a: unknown, b: unknown): number | null {
  return typeof a === "number" && typeof b === "number" ? a - b : null;
}

export default function Adaptive({ recordings, models, refreshKey, onChanged }: {
  recordings: RecordingInfo[];
  models: ModelInfo[];
  refreshKey: number;
  onChanged: () => void;
}) {
  const [evaluations, setEvaluations] = useState<EvaluationInfo[] | null>(null);
  const [baselineId, setBaselineId] = useState("baseline-synthetic-demo-v1");
  const [evalRecordingId, setEvalRecordingId] = useState("synthetic_demo_evaluation");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gates, setGates] = useState<Record<string, { passed: boolean; reasons: string[] }>>({});

  const load = useCallback(async () => {
    try {
      setEvaluations(await api.evaluations());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setEvaluations([]);
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  // Auto-fetch promotion gates for personalized candidates so the gate verdict
  // is prominent without an extra click (manual re-check remains available).
  useEffect(() => {
    let alive = true;
    const candidates = models.filter((m) => m.kind === "personalized");
    Promise.all(candidates.map(async (m) => {
      try { return [m.id, await api.promotionGate(m.id)] as const; } catch { return null; }
    })).then((rows) => {
      if (!alive) return;
      const next: Record<string, { passed: boolean; reasons: string[] }> = {};
      for (const row of rows) if (row) next[row[0]] = row[1];
      setGates(next);
    });
    return () => { alive = false; };
  }, [models, refreshKey]);

  const checkGate = async (id: string) => {
    setBusy(`gate:${id}`);
    setError(null);
    try {
      const g = await api.promotionGate(id);
      setGates((prev) => ({ ...prev, [id]: g }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const train = async () => {
    setBusy("train");
    setMessage(null);
    setError(null);
    try {
      const r = await api.trainPersonalized(baselineId, evalRecordingId);
      setMessage(
        `Candidate ${r.candidate_model_id} trained from eligible feedback on earlier recordings only and evaluated against the baseline on the identical untouched ${evalRecordingId}. It is NOT promoted — check the gate below, then promote manually only if it passes.`
      );
      onChanged();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const promote = async (id: string) => {
    if (!window.confirm(`Promote ${id} to active? The previously active model in its family will be archived (retained for rollback). Personalized candidates must pass the promotion gate.`)) return;
    setBusy(`promote:${id}`);
    setError(null);
    try {
      await api.promote(id, "frontend_promotion");
      setMessage(`Model ${id} is now active. The previous active model was archived and can be re-promoted (rollback).`);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const latestByKindRec = new Map<string, EvaluationInfo>();
  for (const ev of evaluations ?? []) {
    const key = `${ev.recording_id}|${ev.model_kind}`;
    if (!latestByKindRec.has(key)) latestByKindRec.set(key, ev);
  }
  const comparisons = Array.from(new Set((evaluations ?? []).map((e) => e.recording_id))).map((rid) => ({
    recording: rid,
    baseline: latestByKindRec.get(`${rid}|baseline`),
    personalized: latestByKindRec.get(`${rid}|personalized`),
  }));
  const gateCandidates = models.filter((m) => m.kind === "personalized");

  return (
    <section className="space-y-4">
      <Card>
        <CardTitle hint="Uses only eligible yes/no feedback from recordings earlier than — and from the same subject as — the evaluation recording. Leakage is rejected before training (BL-001).">
          Train a personalized candidate · evaluate on untouched future data
        </CardTitle>
        <div className="flex flex-wrap items-end gap-3">
          <label htmlFor="ad-baseline" className="bl-label min-w-0 flex-1 basis-56">
            Baseline model
            <select id="ad-baseline" value={baselineId} onChange={(e) => setBaselineId(e.target.value)} className="bl-input">
              {models.filter((m) => m.kind === "baseline").map((m) => (
                <option key={m.id} value={m.id}>{m.id} ({m.status})</option>
              ))}
              {models.filter((m) => m.kind === "baseline").length === 0 && <option value="">no baseline — seed the demo first</option>}
            </select>
          </label>
          <label htmlFor="ad-recording" className="bl-label min-w-0 flex-1 basis-64">
            Untouched evaluation recording (later than all feedback recordings)
            <select id="ad-recording" value={evalRecordingId} onChange={(e) => setEvalRecordingId(e.target.value)} className="bl-input">
              {recordings.map((r) => (
                <option key={r.id} value={r.id}>{r.id} ({r.is_synthetic ? "synthetic" : r.source}, index {r.chronological_index})</option>
              ))}
            </select>
          </label>
          <button onClick={train} disabled={busy !== ""} className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">
            {busy === "train" ? "Training + evaluating…" : "Train candidate & evaluate"}
          </button>
        </div>
        {message && <div className="mt-3 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}
        {error && <div className="mt-3"><ErrorBanner>{error}</ErrorBanner></div>}
      </Card>

      {gateCandidates.length > 0 && (
        <Card>
          <CardTitle hint="Predeclared research criteria (BL-005), judged on each candidate's primary untouched recording vs its parent: partition evidence present/potable kind, identical data, no sensitivity degradation, no added false alarms. Failing candidates stay inspectable — including the real-data chb02 candidate.">
            Promotion gate
          </CardTitle>
          <div className="grid gap-3 md:grid-cols-2">
            {gateCandidates.map((m) => {
              const g = gates[m.id];
              return (
                <div key={m.id} className={`rounded-xl border px-4 py-3 ${g ? (g.passed ? "border-emerald-400/40 bg-emerald-500/10" : "border-rose-400/40 bg-rose-500/10") : "border-[var(--border)] bg-[var(--surface-2)]"}`}>
                  <p className="flex flex-wrap items-center gap-2 font-mono text-xs font-semibold break-all">
                    {m.id}
                    <Badge kind={m.status === "active" ? "ok" : "warn"}>{m.status}</Badge>
                  </p>
                  {!g ? (
                    <p className="mt-1.5 flex items-center gap-2 text-xs text-slate-400">
                      <button disabled={busy !== ""} onClick={() => checkGate(m.id)} className="rounded-md border border-[var(--border-strong)] px-2 py-1 hover:bg-white/[0.04]">
                        {busy === `gate:${m.id}` ? "Checking…" : "Check gate"}
                      </button>
                      verdict not loaded yet
                    </p>
                  ) : (
                    <>
                      <p className={`mt-1.5 text-sm font-bold ${g.passed ? "text-emerald-200" : "text-rose-200"}`}>
                        Gate {g.passed ? "PASSED" : "FAILED"}
                        <span className="ml-2 text-xs font-normal text-slate-400">
                          {g.passed ? "all criteria met on the primary recording — manual promotion allowed" : g.reasons.join("; ")}
                        </span>
                      </p>
                      <button disabled={busy !== ""} onClick={() => checkGate(m.id)} className="mt-2 rounded-md border border-[var(--border-strong)] px-2 py-1 text-xs text-slate-300 hover:bg-white/[0.04]">
                        {busy === `gate:${m.id}` ? "Checking…" : "Re-check"}
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Card className="min-w-0">
        <CardTitle hint="Retraining creates a candidate only — promotion is manual, gated, and reversible (re-promote the archived baseline).">Model versions</CardTitle>
        {models.length === 0 ? (
          <EmptyState title="No models yet">Seed the demo from Overview to train the synthetic baseline.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-widest text-slate-500">
                <tr>
                  <th className="py-1 pr-3 font-semibold">Model</th><th className="pr-3 font-semibold">Kind</th><th className="pr-3 font-semibold">Status</th>
                  <th className="pr-3 font-semibold">Parent</th><th className="pr-3 font-semibold">Threshold</th><th className="pr-3 font-semibold">Train subjects</th><th className="font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.id} className="border-t border-[var(--border)]">
                    <td className="py-2 pr-3 font-mono text-xs">{m.id}</td>
                    <td className="pr-3">{m.kind}</td>
                    <td className="pr-3">
                      <Badge kind={m.status === "active" ? "ok" : m.status === "candidate" ? "warn" : "neutral"}>{m.status}</Badge>
                    </td>
                    <td className="pr-3 font-mono text-xs text-slate-400">{m.parent_id ?? "—"}</td>
                    <td className="pr-3">{fmt(m.threshold, 2)}</td>
                    <td className="pr-3 text-xs">{Array.isArray(m.training_config.train_subjects) ? (m.training_config.train_subjects as string[]).join(", ") : "n/a"}</td>
                    <td>
                      <div className="flex flex-col items-start gap-1">
                        {m.kind === "personalized" && (
                          <button disabled={busy !== ""} onClick={() => checkGate(m.id)} className="rounded-md border border-[var(--border-strong)] px-2 py-1 text-xs hover:bg-white/[0.04] disabled:opacity-50">
                            {busy === `gate:${m.id}` ? "Checking…" : "Check promotion gate"}
                          </button>
                        )}
                        {m.status !== "active" && (
                          <button disabled={busy !== ""} onClick={() => promote(m.id)} className="rounded-md bg-[var(--surface-3)] px-2 py-1 text-xs hover:bg-white/[0.06] disabled:opacity-50">
                            {busy === `promote:${m.id}` ? "…" : m.kind === "personalized" ? "Promote (gate applies)" : "Promote / rollback"}
                          </button>
                        )}
                        {gates[m.id] && (
                          <span className={`text-xs ${gates[m.id].passed ? "text-emerald-300" : "text-rose-300"}`}>
                            Gate {gates[m.id].passed ? "PASSED" : "FAILED"}: {gates[m.id].reasons.join("; ") || "criteria met on primary recording"}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="min-w-0">
        <CardTitle hint="Latest baseline vs personalized per recording, computed identically. Deltas are personalized − baseline from the stored metrics.">Untouched-recording evaluations</CardTitle>
        {evaluations === null ? (
          <LoadingBlock label="Loading evaluations…" />
        ) : comparisons.length === 0 ? (
          <EmptyState title="No evaluations yet">
            Train a candidate above — metrics will appear here with their exact matching definitions. Nothing is shown until it has actually been computed.
          </EmptyState>
        ) : (
          <div className="space-y-5">
            {comparisons.map(({ recording, baseline, personalized }) => {
              const sensDelta = deltaVal(personalized?.metrics.event_sensitivity, baseline?.metrics.event_sensitivity);
              const faDelta = deltaVal(personalized?.metrics.false_alarms_per_hour, baseline?.metrics.false_alarms_per_hour);
              return (
                <div key={recording}>
                  <p className="mb-1.5 flex flex-wrap items-center gap-2 font-mono text-sm font-semibold">
                    {recording}
                    {recording.startsWith("synthetic") ? <Badge kind="synthetic">SYNTHETIC</Badge> : <Badge kind="real">REAL RESEARCH</Badge>}
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="text-[11px] uppercase tracking-widest text-slate-500">
                        <tr>
                          <th className="py-1 pr-3 font-semibold">Model</th><th className="pr-3 font-semibold">Window sens.</th><th className="pr-3 font-semibold">Window spec.</th>
                          <th className="pr-3 font-semibold">AUPRC</th><th className="pr-3 font-semibold">Event sens.</th><th className="pr-3 font-semibold">Strict event sens.</th><th className="pr-3 font-semibold">Event prec.</th>
                          <th className="pr-3 font-semibold">FA/hour</th><th className="pr-3 font-semibold">Pred/ref events</th><th className="font-semibold">Latency med.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[baseline, personalized].filter(Boolean).map((ev) => (
                          <tr key={ev!.id} className="border-t border-[var(--border)]">
                            <td className="py-2 pr-3">{ev!.model_kind} <span className="font-mono text-xs text-slate-400 break-all">{ev!.model_version_id}</span></td>
                            <td className="pr-3"><MetricCell v={ev!.metrics.window_sensitivity} /></td>
                            <td className="pr-3"><MetricCell v={ev!.metrics.window_specificity} /></td>
                            <td className="pr-3"><MetricCell v={ev!.metrics.auprc} /></td>
                            <td className="pr-3"><MetricCell v={ev!.metrics.event_sensitivity} /></td>
                            <td className="pr-3"><MetricCell v={ev!.metrics.strict_event_sensitivity} /></td>
                            <td className="pr-3"><MetricCell v={ev!.metrics.event_precision} /></td>
                            <td className="pr-3"><MetricCell v={ev!.metrics.false_alarms_per_hour} /></td>
                            <td className="pr-3">{String(ev!.metrics.predicted_events ?? "n/a")} / {String(ev!.metrics.reference_events ?? "n/a")}</td>
                            <td><MetricCell v={ev!.metrics.inference_latency_median_ms} digits={2} /> ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {baseline && personalized && (
                    <p className="mt-1.5 flex flex-wrap gap-2 text-xs">
                      <span className={`rounded-full px-2 py-0.5 ring-1 ${sensDelta === null ? "text-slate-400 ring-[var(--border)]" : sensDelta < 0 ? "text-rose-200 ring-rose-400/40 bg-rose-500/10" : sensDelta > 0 ? "text-emerald-200 ring-emerald-400/40 bg-emerald-500/10" : "text-slate-300 ring-[var(--border)]"}`}>
                        Δ event sensitivity {sensDelta === null ? "n/a" : `${sensDelta >= 0 ? "+" : ""}${sensDelta.toFixed(3)}`}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 ring-1 ${faDelta === null ? "text-slate-400 ring-[var(--border)]" : faDelta > 0 ? "text-rose-200 ring-rose-400/40 bg-rose-500/10" : faDelta < 0 ? "text-emerald-200 ring-emerald-400/40 bg-emerald-500/10" : "text-slate-300 ring-[var(--border)]"}`}>
                        Δ false alarms/h {faDelta === null ? "n/a" : `${faDelta >= 0 ? "+" : ""}${faDelta.toFixed(2)}`}
                      </span>
                      <span className="text-slate-500">deltas computed from stored metrics above; unfavourable deltas are shown, not hidden</span>
                    </p>
                  )}
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Partition: {evaluations.find((e) => e.recording_id === recording)?.partition ?? ""}
                    {" · "}scores uncalibrated; specificity is window-level. Strict = zero-tolerance overlap.
                    {" · "}Latency column is per-window inference time, not notification latency.
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </section>
  );
}
