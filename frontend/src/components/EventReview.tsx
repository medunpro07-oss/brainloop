"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmt, fmtTime, type EventInfo, type ModelInfo, type RecordingInfo } from "@/lib/api";
import { MiniWaveform, Sparkline } from "./charts";
import { Badge, Card, CardTitle, EmptyState, ErrorBanner, LoadingBlock, feedbackBadge } from "./ui";

type Wave = { channels: string[]; samples: number[][] };

function EventDetail({ ev, threshold, onChanged }: { ev: EventInfo; threshold: number; onChanged: () => void }) {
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

  const basis = ev.contributing_channels?.[0]?.attribution_basis;

  return (
    <article className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-mono text-sm font-semibold">
          {ev.recording_id} · {fmtTime(ev.start_time)}–{fmtTime(ev.end_time)} ({fmt(ev.duration, 0)}s)
        </h3>
        {ev.is_synthetic ? <Badge kind="synthetic">SYNTHETIC</Badge> : <Badge kind="real">REAL RESEARCH</Badge>}
        {feedbackBadge(ev.latest_feedback)}
        <span className="text-xs text-slate-400">
          model {ev.model_version_id} · detected at {fmtTime(ev.detection_time)} · peak {fmt(ev.peak_model_score, 2)} · mean {fmt(ev.mean_model_score, 2)}
        </span>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <div className="min-w-0">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-widest text-slate-500">EEG segment ±5 s (raw stored µV, first 4 channels)</p>
          {wave ? <MiniWaveform channels={wave.channels} samples={wave.samples} /> : <LoadingBlock label="Loading waveform segment…" />}
        </div>
        <div className="min-w-0 text-sm">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-widest text-slate-500">Model score trace (dashed = threshold {fmt(threshold, 2)})</p>
          <Sparkline values={ev.score_trace} threshold={threshold} />
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
            <dt className="text-slate-500">Top channels</dt>
            <dd className="break-words text-slate-300">
              {ev.contributing_channels?.length
                ? ev.contributing_channels.map((c) => `${c.channel} ${c.relative_attribution == null ? "" : fmt(c.relative_attribution, 2)}`).join(", ")
                : "n/a (no attribution available for this model)"}
            </dd>
            <dt className="text-slate-500">Attribution basis</dt>
            <dd className="break-words text-slate-300">
              {basis === "global_feature_importance"
                ? "Global random-forest importance — describes the model overall, not this detection. Never localization."
                : basis === "local_window_coefficient_contribution"
                  ? "Local single-window logistic contribution. Never clinical localization."
                  : "Not available for this model."}
            </dd>
            <dt className="text-slate-500">Signal quality</dt>
            <dd className="text-slate-300">
              {ev.quality?.status ?? "unknown"}
              {ev.quality?.flagged_channels?.length ? ` · flagged channels ${ev.quality.flagged_channels.join(", ")}` : ""}
              <span className="text-slate-500"> — warnings for inspection, not diagnoses</span>
            </dd>
          </dl>
          {ev.annotations.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-widest text-slate-500">Annotation history (latest clinician label is authoritative)</p>
              <ul className="space-y-1 text-xs text-slate-300">
                {ev.annotations.map((a) => (
                  <li key={a.id} className="rounded-lg bg-[var(--surface-2)] px-2.5 py-1.5 ring-1 ring-[var(--border)]">
                    <b>{a.label}</b> by {a.source} · weight {fmt(a.weak_label_weight, 2)} ·{" "}
                    {a.eligible_for_training ? "eligible for training" : "excluded (uncertain)"} · {a.feedback_at}
                    {a.notes ? ` · ${a.notes}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {error && <div className="mt-3"><ErrorBanner>{error}</ErrorBanner></div>}

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-[var(--border)] pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-widest text-cyan-300">Patient</span>
          {(["yes", "no", "uncertain"] as const).map((label) => (
            <button key={label} disabled={busy !== ""} onClick={() => annotate(label, "patient")}
              className="rounded-lg bg-cyan-600/80 px-3 py-1.5 text-sm font-medium hover:bg-cyan-500 disabled:opacity-50">
              {busy === `patient:${label}` ? "…" : label === "yes" ? "Yes — that seems right" : label === "no" ? "No" : "Unsure"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-300">Clinician review</span>
          {(["yes", "no", "uncertain"] as const).map((label) => (
            <button key={label} disabled={busy !== ""} onClick={() => annotate(label, "clinician")}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium hover:bg-emerald-600 disabled:opacity-50">
              {busy === `clinician:${label}` ? "…" : label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-500">
        Yes/no become weak training labels (patient/demo/simulated 0.35, clinician 1.0 and authoritative on
        conflict); uncertain or unanswered events are excluded. A subjective “no” is not proof no seizure occurred.
      </p>
    </article>
  );
}

export default function EventReview({ recordings, models, refreshKey, onChanged }: {
  recordings: RecordingInfo[];
  models: ModelInfo[];
  refreshKey: number;
  onChanged: () => void;
}) {
  const [events, setEvents] = useState<EventInfo[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [recordingFilter, setRecordingFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoMsg, setDemoMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const evs = await api.events(recordingFilter || undefined, statusFilter || undefined);
      setEvents(evs);
      setError(null);
      setSelectedId((prev) => (prev && evs.some((e) => e.id === prev) ? prev : evs[0]?.id ?? null));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setEvents([]);
    }
  }, [recordingFilter, statusFilter]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const thresholdFor = (modelId: string) => models.find((m) => m.id === modelId)?.threshold ?? 0.55;
  const selected = events?.find((e) => e.id === selectedId) ?? events?.[0] ?? null;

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

  return (
    <section className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <label htmlFor="ev-recording" className="bl-label min-w-0 flex-1 basis-52">
            Recording
            <select id="ev-recording" value={recordingFilter} onChange={(e) => setRecordingFilter(e.target.value)} className="bl-input">
              <option value="">all recordings</option>
              {recordings.map((r) => <option key={r.id} value={r.id}>{r.id}</option>)}
            </select>
          </label>
          <label htmlFor="ev-status" className="bl-label min-w-0 flex-1 basis-52">
            Review status
            <select id="ev-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="bl-input">
              <option value="">all</option>
              <option value="unreviewed">unreviewed</option>
              <option value="patient_reviewed">patient reviewed</option>
              <option value="clinician_reviewed">clinician reviewed</option>
            </select>
          </label>
          <span className="pb-2 text-sm text-slate-400">
            {events === null ? "loading…" : `${events.length} event(s)`}
            {events ? ` · ${events.filter((e) => !e.latest_feedback).length} unreviewed in this filter` : ""}
          </span>
          <button onClick={applyDemoFeedback} disabled={demoBusy} className="ml-auto rounded-lg bg-violet-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
            {demoBusy ? "Applying…" : "Guided demo: simulate patient feedback"}
          </button>
        </div>
      </Card>

      {demoMsg && <div className="rounded-xl border border-violet-400/30 bg-violet-500/10 px-4 py-3 text-sm text-violet-100">{demoMsg}</div>}
      {error && <ErrorBanner>{error}</ErrorBanner>}

      {events === null ? (
        <LoadingBlock label="Loading candidate events…" />
      ) : events.length === 0 ? (
        <EmptyState title="No candidate events match">
          Run a replay in Monitoring (or seed the demo), then adjust the filters above. Candidate events from synthetic and real recordings are listed here with their provenance.
        </EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
          <Card className="min-w-0 p-2">
            <p className="px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-widest text-slate-500">Select an event to inspect</p>
            <ul className="flex gap-2 overflow-x-auto pb-1 lg:max-h-[640px] lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden" role="listbox" aria-label="Candidate events">
              {events.map((ev) => {
                const active = selected?.id === ev.id;
                return (
                  <li key={ev.id} className="shrink-0 lg:shrink">
                    <button
                      role="option"
                      aria-selected={active}
                      onClick={() => setSelectedId(ev.id)}
                      className={`w-64 rounded-xl px-3 py-2.5 text-left ring-1 transition-colors lg:w-full ${
                        active ? "bg-cyan-500/12 ring-cyan-400/40" : "bg-[var(--surface-2)] ring-[var(--border)] hover:ring-[var(--border-strong)]"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${ev.latest_feedback === "yes" ? "bg-emerald-400" : ev.latest_feedback === "no" ? "bg-rose-400" : ev.latest_feedback === "uncertain" ? "bg-amber-400" : "bg-slate-500"}`} aria-hidden />
                        <span className="font-mono text-xs font-semibold">{fmtTime(ev.start_time)}–{fmtTime(ev.end_time)}</span>
                        {ev.is_synthetic ? <Badge kind="synthetic">SYN</Badge> : <Badge kind="real">REAL</Badge>}
                      </span>
                      <span className="mt-1 block truncate font-mono text-[11px] text-slate-400">{ev.recording_id}</span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        peak {fmt(ev.peak_model_score, 2)} · {ev.latest_feedback ?? "unreviewed"} · {ev.model_version_id}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card className="min-w-0">
            {selected ? (
              <EventDetail ev={selected} threshold={thresholdFor(selected.model_version_id)} onChanged={() => { onChanged(); load(); }} />
            ) : (
              <EmptyState title="Select an event">Choose a candidate event from the list to inspect its waveform and record feedback.</EmptyState>
            )}
          </Card>
        </div>
      )}
    </section>
  );
}
