"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmt, type EvaluationInfo, type ModelInfo, type RecordingInfo } from "@/lib/api";

function MetricCell({ v, digits = 3 }: { v: unknown; digits?: number }) {
  const n = typeof v === "number" ? v : null;
  return <span>{n == null ? "n/a" : fmt(n, digits)}</span>;
}

export default function Adaptive({ recordings, models, refreshKey, onChanged }: {
  recordings: RecordingInfo[];
  models: ModelInfo[];
  refreshKey: number;
  onChanged: () => void;
}) {
  const [evaluations, setEvaluations] = useState<EvaluationInfo[]>([]);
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
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  const train = async () => {
    setBusy("train");
    setMessage(null);
    setError(null);
    try {
      const r = await api.trainPersonalized(baselineId, evalRecordingId);
      setMessage(
        `Candidate ${r.candidate_model_id} trained from eligible feedback on earlier recordings only and evaluated against the baseline on the untouched ${evalRecordingId}. It is NOT promoted — promotion is manual below.`
      );
      onChanged();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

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

  const promote = async (id: string) => {
    if (!window.confirm(`Promote ${id} to active? The previously active model in its family will be archived (retained for rollback).`)) return;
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

  // Latest baseline vs personalized per recording (evaluations arrive newest-first).
  const latestByKindRec = new Map<string, EvaluationInfo>();
  for (const ev of evaluations) {
    const key = `${ev.recording_id}|${ev.model_kind}`;
    if (!latestByKindRec.has(key)) latestByKindRec.set(key, ev);
  }
  const comparisons = Array.from(new Set(evaluations.map((e) => e.recording_id))).map((rid) => ({
    recording: rid,
    baseline: latestByKindRec.get(`${rid}|baseline`),
    personalized: latestByKindRec.get(`${rid}|personalized`),
  }));

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
        <h3 className="font-semibold">Train a personalized candidate + evaluate on untouched future data</h3>
        <p className="mt-1 text-sm text-slate-400">
          Uses only eligible yes/no feedback from recordings <i>earlier</i> than the evaluation recording
          (uncertain/unanswered excluded; evaluation-recording feedback never enters training). The candidate
          is compared with its parent baseline on the <b>identical</b> untouched recording. Retraining never
          auto-promotes; the baseline artifact is always retained.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-slate-400">
            Baseline model
            <select value={baselineId} onChange={(e) => setBaselineId(e.target.value)} className="rounded bg-slate-800 px-2 py-2 text-sm text-slate-100">
              {models.filter((m) => m.kind === "baseline").map((m) => (
                <option key={m.id} value={m.id}>{m.id} ({m.status})</option>
              ))}
              {models.filter((m) => m.kind === "baseline").length === 0 && <option value="">no baseline — seed the demo first</option>}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-400">
            Untouched evaluation recording (must be later than all feedback recordings)
            <select value={evalRecordingId} onChange={(e) => setEvalRecordingId(e.target.value)} className="rounded bg-slate-800 px-2 py-2 text-sm text-slate-100">
              {recordings.map((r) => (
                <option key={r.id} value={r.id}>{r.id} ({r.is_synthetic ? "synthetic" : r.source}, index {r.chronological_index})</option>
              ))}
            </select>
          </label>
          <button onClick={train} disabled={busy !== ""} className="rounded bg-sky-600 px-4 py-2 text-sm font-semibold hover:bg-sky-500 disabled:opacity-50">
            {busy === "train" ? "Training + evaluating…" : "Train candidate & evaluate"}
          </button>
        </div>
        {message && <div className="mt-3 rounded border border-emerald-700 bg-emerald-950/50 p-3 text-sm text-emerald-200">{message}</div>}
        {error && <div className="mt-3 rounded border border-rose-700 bg-rose-950/50 p-3 text-sm text-rose-200">{error}</div>}
      </div>

      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
        <h3 className="mb-3 font-semibold">Model versions</h3>
        {models.length === 0 ? (
          <p className="text-sm text-slate-400">No models yet — seed the demo from Overview.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-1 pr-3">Model</th><th className="pr-3">Kind</th><th className="pr-3">Status</th>
                  <th className="pr-3">Parent</th><th className="pr-3">Threshold</th><th className="pr-3">Train subjects</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.id} className="border-t border-slate-800">
                    <td className="py-2 pr-3 font-mono text-xs">{m.id}</td>
                    <td className="pr-3">{m.kind}</td>
                    <td className="pr-3">
                      <span className={`rounded px-2 py-0.5 text-xs font-semibold ${m.status === "active" ? "bg-emerald-700 text-white" : m.status === "candidate" ? "bg-amber-600 text-white" : "bg-slate-600 text-white"}`}>{m.status}</span>
                    </td>
                    <td className="pr-3 font-mono text-xs">{m.parent_id ?? "—"}</td>
                    <td className="pr-3">{fmt(m.threshold, 2)}</td>
                    <td className="pr-3 text-xs">{Array.isArray(m.training_config.train_subjects) ? (m.training_config.train_subjects as string[]).join(", ") : "n/a"}</td>
                    <td>
                      <div className="flex flex-col items-start gap-1">
                        {m.kind === "personalized" && (
                          <button disabled={busy !== ""} onClick={() => checkGate(m.id)} className="rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700 disabled:opacity-50">
                            {busy === `gate:${m.id}` ? "Checking…" : "Check promotion gate"}
                          </button>
                        )}
                        {m.status !== "active" && (
                          <button disabled={busy !== ""} onClick={() => promote(m.id)} className="rounded bg-slate-700 px-2 py-1 text-xs hover:bg-slate-600 disabled:opacity-50">
                            {busy === `promote:${m.id}` ? "…" : m.kind === "personalized" ? "Promote (gate applies)" : "Promote / rollback"}
                          </button>
                        )}
                        {gates[m.id] && (
                          <span className={`text-xs ${gates[m.id].passed ? "text-emerald-300" : "text-rose-300"}`}>
                            Gate {gates[m.id].passed ? "PASSED" : "FAILED"}: {gates[m.id].reasons.join("; ") || "all criteria met on the primary recording"}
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
        <p className="mt-2 text-xs text-slate-500">Promotion of a personalized candidate requires the BL-005 gate (partition evidence, identical primary recording vs parent, no sensitivity degradation, no added false alarms). Promoting archives the previous active model in the same family (rollback = re-promote it).</p>
      </div>

      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
        <h3 className="mb-3 font-semibold">Untouched-recording evaluations (latest per kind)</h3>
        {comparisons.length === 0 ? (
          <p className="text-sm text-slate-400">No evaluations yet. Train a candidate above (or evaluate via the guided demo) — metrics will appear here with their exact definitions.</p>
        ) : (
          <div className="space-y-4">
            {comparisons.map(({ recording, baseline, personalized }) => (
              <div key={recording}>
                <p className="mb-1 font-mono text-sm">{recording}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs uppercase text-slate-500">
                      <tr>
                        <th className="py-1 pr-3">Model</th><th className="pr-3">Window sens.</th><th className="pr-3">Window spec.</th>
                        <th className="pr-3">AUPRC</th><th className="pr-3">Event sens.</th><th className="pr-3">Strict event sens.</th><th className="pr-3">Event prec.</th>
                        <th className="pr-3">FA/hour</th><th className="pr-3">Pred/ref events</th><th>Latency med.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[baseline, personalized].filter(Boolean).map((ev) => (
                        <tr key={ev!.id} className="border-t border-slate-800">
                          <td className="py-2 pr-3">{ev!.model_kind} <span className="font-mono text-xs text-slate-400">{ev!.model_version_id}</span></td>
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
                <p className="mt-1 text-xs text-slate-500">
                  Reference annotations: {String(baseline?.metrics ? "" : "")}
                  {evaluations.find((e) => e.recording_id === recording)?.partition ?? ""}
                  {" · "}scores are uncalibrated; specificity is window-level (no event-level TN count exists in continuous streams).
                  {" · "}strict = zero-tolerance temporal overlap (no pre/post tolerance, no reference merging); emission latency is reported in the metrics JSON.
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
