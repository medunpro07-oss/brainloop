"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmt, fmtTime, type EventInfo, type ModelInfo, type RecordingInfo } from "@/lib/api";
import { MiniWaveform, Sparkline } from "./charts";

type Wave = { channels: string[]; samples: number[][] };

function EventCard({ ev, threshold, onChanged }: { ev: EventInfo; threshold: number; onChanged: () => void }) {
  const [wave, setWave] = useState<Wave | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const start = Math.max(0, ev.start_time - 5);
    const end = ev.end_time + 5;
    api.waveform(ev.recording_id, start, end, 400)
      .then((w) => { if (alive) setWave(w); })
      .catch(() => { if (alive) setWave(null); });
    return () => { alive = false; };
  }, [ev.id, ev.recording_id, ev.start_time, ev.end_time]);

  const annotate = async (label: string, source: string) => {
    setBusy(`${source}:${label}`);
    setError(null);
    try {
      await api.annotate(ev.id, label, source);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const badge = (text: string, cls: string) => (
    <span className={`rounded px-2 py-0.5 text-xs font-semibold ${cls}`}>{text}</span>
  );

  return (
    <article className="rounded-xl border border-slate-700 bg-slate-900 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-mono text-sm">
          {ev.recording_id} · {fmtTime(ev.start_time)}–{fmtTime(ev.end_time)} ({fmt(ev.duration, 0)}s)
        </h3>
        {ev.is_synthetic && badge("SYNTHETIC", "bg-violet-700 text-white")}
        {ev.latest_feedback === "yes" && badge("yes", "bg-emerald-700 text-white")}
        {ev.latest_feedback === "no" && badge("no", "bg-rose-700 text-white")}
        {ev.latest_feedback === "uncertain" && badge("uncertain", "bg-amber-600 text-white")}
        {!ev.latest_feedback && badge("unreviewed", "bg-slate-600 text-white")}
        <span className="text-xs text-slate-400">
          model {ev.model_version_id} · detected at {fmtTime(ev.detection_time)} · peak {fmt(ev.peak_model_score, 2)} · mean {fmt(ev.mean_model_score, 2)}
        </span>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-xs text-slate-400">Waveform ±5 s around the candidate (raw stored samples, uV, first 4 channels)</p>
          {wave ? <MiniWaveform channels={wave.channels} samples={wave.samples} /> : <p className="text-sm text-slate-500">loading waveform…</p>}
        </div>
        <div className="text-sm">
          <p className="mb-1 text-xs text-slate-400">Model score trace (dashed = threshold {fmt(threshold, 2)})</p>
          <Sparkline values={ev.score_trace} threshold={threshold} />
          <p className="mt-2 text-xs text-slate-400">
            Top contributing channels (model attribution, not localization
            {ev.contributing_channels?.[0]?.attribution_basis === "global_feature_importance"
              ? "; random-forest values are global model importance, not an explanation of this detection"
              : ""}):{" "}
            {ev.contributing_channels?.length
              ? ev.contributing_channels.map((c) => `${c.channel} ${c.relative_attribution == null ? "" : fmt(c.relative_attribution, 2)}`).join(", ")
              : "n/a"}
          </p>
          <p className="text-xs text-slate-400">
            Quality: {ev.quality?.status ?? "unknown"}
            {ev.quality?.flagged_channels?.length ? ` · flagged channels ${ev.quality.flagged_channels.join(", ")}` : ""}
          </p>
          {ev.annotations.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-slate-300">
              {ev.annotations.map((a) => (
                <li key={a.id} className="rounded bg-slate-800 px-2 py-1">
                  <b>{a.label}</b> by {a.source} · weight {fmt(a.weak_label_weight, 2)} ·{" "}
                  {a.eligible_for_training ? "eligible for training" : "excluded (uncertain)"} · {a.feedback_at}
                  {a.notes ? ` · ${a.notes}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}

      <div className="mt-3 flex flex-wrap gap-4">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-sky-300">Patient</span>
          {(["yes", "no", "uncertain"] as const).map((label) => (
            <button key={label} disabled={busy !== ""} onClick={() => annotate(label, "patient")}
              className="rounded bg-sky-800 px-3 py-1.5 text-sm hover:bg-sky-700 disabled:opacity-50">
              {busy === `patient:${label}` ? "…" : label === "yes" ? "Yes — that seems right" : label === "no" ? "No" : "Unsure"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-emerald-300">Clinician</span>
          {(["yes", "no", "uncertain"] as const).map((label) => (
            <button key={label} disabled={busy !== ""} onClick={() => annotate(label, "clinician")}
              className="rounded bg-emerald-800 px-3 py-1.5 text-sm hover:bg-emerald-700 disabled:opacity-50">
              {busy === `clinician:${label}` ? "…" : label}
            </button>
          ))}
        </div>
        <span className="self-center text-xs text-slate-500">
          yes/no become weak training labels (patient 0.35, clinician 1.0); uncertain/unanswered are excluded.
        </span>
      </div>
    </article>
  );
}

export default function EventReview({ recordings, models, refreshKey, onChanged }: {
  recordings: RecordingInfo[];
  models: ModelInfo[];
  refreshKey: number;
  onChanged: () => void;
}) {
  const [events, setEvents] = useState<EventInfo[]>([]);
  const [recordingFilter, setRecordingFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoMsg, setDemoMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setEvents(await api.events(recordingFilter || undefined, statusFilter || undefined));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [recordingFilter, statusFilter]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const thresholdFor = (modelId: string) => models.find((m) => m.id === modelId)?.threshold ?? 0.55;

  const applyDemoFeedback = async () => {
    setDemoBusy(true);
    setDemoMsg(null);
    try {
      const r = await api.demoFeedback();
      setDemoMsg(`Applied demonstration feedback to ${r.count} unreviewed synthetic event(s) (source: demonstration_patient, weight 0.35). This simulates patient responses for the guided demo — it is not real patient data.`);
      onChanged();
      await load();
    } catch (e) {
      setDemoMsg(`Error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setDemoBusy(false);
    }
  };

  const unreviewed = events.filter((e) => !e.latest_feedback).length;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-700 bg-slate-900 p-4">
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Recording
          <select value={recordingFilter} onChange={(e) => setRecordingFilter(e.target.value)} className="rounded bg-slate-800 px-2 py-2 text-sm text-slate-100">
            <option value="">all recordings</option>
            {recordings.map((r) => <option key={r.id} value={r.id}>{r.id}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Review status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded bg-slate-800 px-2 py-2 text-sm text-slate-100">
            <option value="">all</option>
            <option value="unreviewed">unreviewed</option>
            <option value="patient_reviewed">patient reviewed</option>
            <option value="clinician_reviewed">clinician reviewed</option>
          </select>
        </label>
        <span className="text-sm text-slate-300">{events.length} event(s) shown · {unreviewed} unreviewed in this filter</span>
        <button onClick={applyDemoFeedback} disabled={demoBusy} className="ml-auto rounded bg-violet-700 px-3 py-2 text-sm font-semibold hover:bg-violet-600 disabled:opacity-50">
          {demoBusy ? "Applying…" : "Guided demo: simulate patient feedback"}
        </button>
      </div>

      <p className="text-sm text-slate-400">
        Patient/clinician answers are <b>weak labels</b>: yes = positive, no = negative, uncertain or no
        response = unlabeled (excluded from training). The latest label per event wins.
      </p>
      {demoMsg && <div className="rounded border border-violet-700 bg-violet-950/40 p-3 text-sm text-violet-200">{demoMsg}</div>}
      {error && <div className="rounded border border-rose-700 bg-rose-950/50 p-3 text-sm text-rose-200">{error}</div>}

      {events.length === 0 ? (
        <p className="rounded-xl border border-slate-700 bg-slate-900 p-4 text-sm text-slate-400">
          No candidate events match. Run a replay in Monitoring (or seed the demo) first.
        </p>
      ) : (
        events.map((ev) => <EventCard key={ev.id} ev={ev} threshold={thresholdFor(ev.model_version_id)} onChanged={() => { onChanged(); load(); }} />)
      )}
    </section>
  );
}
