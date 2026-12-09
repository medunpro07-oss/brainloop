"use client";

import { useEffect, useId, useState } from "react";
import { api, fmt, type EventInfo, type ModelInfo, type RecordingInfo } from "@/lib/api";
import { Instrument, seconds, useRawSignal } from "./charts";
import { dateLabel, Empty, Notice, PageHead } from "./ui";
import Icon from "./icons";

const reviewLabels: Record<string, string> = {
  unreviewed: "Awaiting review", patient_reviewed: "Patient reviewed", clinician_reviewed: "Clinician reviewed",
};
const sourceLabels: Record<string, string> = {
  patient: "Patient", clinician: "Clinician", demonstration_patient: "Demonstration patient", simulated_annotation: "Simulated annotation",
};
const feedback = [
  { value: "yes", patient: "Yes", clinician: "Label yes" },
  { value: "no", patient: "No", clinician: "Label no" },
  { value: "uncertain", patient: "Unsure", clinician: "Label uncertain" },
] as const;

function timecode(seconds: number) {
  const ticks = Math.round(seconds * 10);
  const minutes = Math.floor(ticks / 600);
  const rest = String(Math.floor(ticks / 10) % 60).padStart(2, "0");
  return `${String(minutes).padStart(2, "0")}:${rest}.${ticks % 10}`;
}

function EventScore({ values, threshold }: { values: number[]; threshold?: number }) {
  const title = useId();
  const points = values.map((value, index) => `${1 + index / Math.max(1, values.length - 1) * 498},${70 - value * 62}`).join(" ");
  return <div className="event-score">
    <div className="section-head"><h3>Classifier score</h3><span>{values.length} retained windows</span></div>
    {values.length > 0 ? <div className="event-score-plot">
      <div aria-hidden="true"><span>1.0</span><span>0.5</span><span>0.0</span></div>
      <svg role="img" aria-labelledby={title} viewBox="0 0 500 80" preserveAspectRatio="none">
        <title id={title}>Classifier score from zero to one by retained window order</title>
        <path d="M0 8h500M0 39h500M0 70h500" stroke="#d4d4d8" fill="none"/>
        {threshold !== undefined && <line x1="0" x2="500" y1={70 - threshold * 62} y2={70 - threshold * 62}
          stroke="#a05d14" strokeDasharray="5 4" vectorEffect="non-scaling-stroke"/>}
        <polyline points={points} fill="none" stroke="#27272a" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
        {values.length === 1 && <circle cx="2" cy={70 - values[0] * 62} r="2" fill="#27272a"/>}
      </svg>
    </div> : <p>No score trace stored.</p>}
    <p>Window order · uncalibrated score{threshold !== undefined && ` · dashed threshold ${fmt(threshold, 2)}`}</p>
  </div>;
}

function EventDetail({ event, recording, model, onChanged }: {
  event: EventInfo; recording?: RecordingInfo; model?: ModelInfo; onChanged: () => void;
}) {
  const [position, setPosition] = useState(Math.max(0, event.start_time - 4));
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const upper = Math.min(recording?.duration ?? event.end_time + 4, event.end_time + 4);
  const end = Math.min(upper, position + 16);
  const wave = useRawSignal(event.recording_id, position, end, recording?.sfreq ?? 0, retry);
  const annotations = event.annotations;
  const channels = event.contributing_channels;
  const attribution = channels[0]?.attribution_basis;
  const attrDescription = attribution?.includes("global") ? "Global model feature importance. These values apply across the model." :
    attribution?.includes("local") ? "Single-window logistic coefficient contributions." :
    "Model attribution basis unavailable.";

  const annotate = async (label: string, source: string) => {
    setBusy(source + label);
    setError("");
    setMessage("");
    try {
      await api.annotate(event.id, label, source);
      setMessage(`${sourceLabels[source]} annotation saved.`);
      onChanged();
    } catch (failure) { setError(String(failure)); }
    finally { setBusy(""); }
  };

  return <article className="event-detail">
    <div className="evidence-head">
      <div><p className="eyebrow">{event.is_synthetic ? "Synthetic recording" : "Real research recording"}</p>
        <h2>{timecode(event.start_time)} <span>–</span> {timecode(event.end_time)}</h2>
        <p><code>{event.recording_id}</code> <span>·</span> {fmt(event.duration, 1)} s interval</p>
      </div>
      <strong className="review-state">{reviewLabels[event.review_status] ?? event.review_status}</strong>
    </div>
    {wave?.error && <Notice error>Could not load the waveform. <button className="text-button" onClick={() => setRetry(retry + 1)}>Retry waveform</button></Notice>}
    <Instrument block={wave?.block} channels={recording?.channels} start={position} end={end} intervals={[event]} compact
      title={wave?.block ? "Stored EEG · raw samples" : wave?.error ? "Waveform unavailable" : "Loading recorded EEG"}/>
    <div className="window-tools">
      <button className="button" disabled={position <= Math.max(0, event.start_time - 4)}
        onClick={() => setPosition(Math.max(event.start_time - 4, 0, position - 12))}>Earlier signal</button>
      <button className="button" disabled={end >= upper} onClick={() => setPosition(position + 12)}>Later signal</button>
      <span>Peak score <strong>{fmt(event.peak_model_score, 3)}</strong></span>
    </div>
    <EventScore values={event.score_trace} threshold={model?.threshold}/>
    <details className="evidence-methods"><summary>Model, attribution and timing</summary>
      <dl className="definitions">
        <dt>Recording provenance</dt><dd>{recording ? `${recording.source} · ${recording.partition} · ${recording.sfreq} Hz` : "Unavailable"}</dd>
        <dt>Model version</dt><dd><code>{event.model_version_id}</code></dd>
        <dt>First above threshold</dt><dd>{seconds(event.detection_time)} into the recording</dd>
        <dt>Signal quality</dt><dd>{event.quality.status ?? "Unavailable"}{event.quality.flagged_channels?.length ? ` · ${event.quality.flagged_channels.length} flagged channels` : ""}</dd>
        <dt>Attribution</dt><dd>{channels.length ? attrDescription : "No channel attribution stored."}
          {channels.length > 0 && <><p>Use these values to inspect the model. They cannot locate a seizure.</p><ul className="line-list">{channels.map((channel) => <li key={channel.channel}>
            <code>{channel.channel}</code><span>{fmt(channel.relative_attribution, 3)}</span></li>)}</ul></>}
        </dd>
      </dl>
      <p>The stored trace preserves score order. Timing between retained windows may include gaps.</p>
    </details>
    <section className="annotations">
      <header className="section-head"><h3>Annotate this event</h3><span>{event.latest_feedback ? `Current label: ${event.latest_feedback}` : "No label yet"}</span></header>
      {error && <Notice error>{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      <div className="annotation-roles">{(["patient", "clinician"] as const).map((source) => <fieldset key={source}>
        <legend>{source === "patient" ? "Patient feedback" : "Clinician review"}</legend>
        <p>{source === "patient" ? "Does this interval match what you experienced?" : "Record a review label from the evidence."}</p>
        <div className="actions">{feedback.map((item) => <button className="button" aria-label={`${sourceLabels[source]}: ${item[source]}`}
          disabled={!!busy} key={item.value} onClick={() => annotate(item.value, source)}>
          {busy === source + item.value ? "Saving…" : item[source]}</button>)}</div>
      </fieldset>)}</div>
      <details open={annotations.length > 0}><summary>Annotation history ({annotations.length})</summary>
        {!annotations.length && <p>No annotations recorded.</p>}
        <ul className="line-list">{annotations.map((item) => <li key={item.id}>
          <div><b>{sourceLabels[item.source] ?? item.source}</b> · {item.label}
            <small>{item.eligible_for_training ? `Eligible · weight ${fmt(item.weak_label_weight, 2)}` : "Excluded from training"}{item.notes && ` · ${item.notes}`}</small>
          </div><time dateTime={item.feedback_at}>{dateLabel(item.feedback_at)}</time>
        </li>)}</ul>
        <p>Clinician review takes precedence on disagreement. Patient responses are subjective. Unsure labels are excluded from training.</p>
      </details>
    </section>
  </article>;
}

export default function EventReview({ recordings, models, revision, onChanged }: {
  recordings: RecordingInfo[]; models: ModelInfo[]; revision: number; onChanged: () => void;
}) {
  const [recordingId, setRecordingId] = useState("");
  const [status, setStatus] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [data, setData] = useState<{ key: string; events: EventInfo[] }>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [demoBusy, setDemoBusy] = useState(false);
  const key = recordingId + "/" + status;
  const events = data?.key === key ? data.events : undefined;
  const selected = events?.find((event) => event.id === selectedId) ?? events?.[0];

  useEffect(() => {
    let current = true;
    api.events(recordingId || undefined, status || undefined).then((rows) => {
      if (current) { setData({ key, events: rows }); setError(""); }
    }).catch((failure) => { if (current) setError(String(failure)); });
    return () => { current = false; };
  }, [recordingId, status, key, revision]);

  const demo = async () => {
    setError("");
    setNotice("");
    setDemoBusy(true);
    try {
      const result = await api.demoFeedback();
      setNotice(`Demonstration feedback applied to ${result.count} synthetic events.`);
      onChanged();
    } catch (failure) { setError(String(failure)); }
    finally { setDemoBusy(false); }
  };

  return <section>
    <PageHead title="Event review" description="Inspect candidate intervals and record patient feedback or clinician review."/>
    <details className="filter-disclosure"><summary>Filters and demo feedback</summary><div className="toolbar review-filters">
      <label>Recording<select value={recordingId} onChange={(change) => setRecordingId(change.target.value)}>
        <option value="">All recordings</option>
        {recordings.map((item) => <option value={item.id} key={item.id}>{item.id}</option>)}
      </select></label>
      <label>Review status<select value={status} onChange={(change) => setStatus(change.target.value)}>
        <option value="">All review statuses</option>
        {Object.entries(reviewLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <button className="button" disabled={demoBusy || !recordings.some((item) => item.id === "synthetic_demo_adaptation")}
        onClick={demo}>{demoBusy ? "Applying feedback…" : "Simulate demo feedback"}</button>
    </div></details>
    {error && <Notice error>{error} <button className="text-button" onClick={onChanged}>Retry</button></Notice>}
    {notice && <Notice>{notice}</Notice>}
    {!events && !error && <Notice>Loading the event register…</Notice>}
    {events?.length === 0 && <Empty title="No matching events">Change the filters or replay a recording to find candidate intervals.</Empty>}
    {events && selected && <div className="review-grid">
      <aside className="event-index" aria-label="Candidate events">
        <h2>{events.length} candidate {events.length === 1 ? "event" : "events"}</h2>
        <label className="mobile-event-picker"><span>Inspect event</span><select value={selected.id} onChange={(change) => setSelectedId(change.target.value)}>
          {events.map((event) => <option key={event.id} value={event.id}>{timecode(event.start_time)} – {timecode(event.end_time)} · {reviewLabels[event.review_status]}</option>)}
        </select></label>
        <ol>{events.map((event) => <li key={event.id}><button type="button" aria-pressed={event.id === selected.id} onClick={() => setSelectedId(event.id)}>
          <strong>{timecode(event.start_time)} – {timecode(event.end_time)} <Icon name="arrow" size={15}/></strong>
          <code>{event.recording_id}</code><span>{reviewLabels[event.review_status] ?? event.review_status}</span>
        </button></li>)}</ol>
      </aside>
      <EventDetail event={selected} key={selected.id} model={models.find((item) => item.id === selected.model_version_id)}
        recording={recordings.find((item) => item.id === selected.recording_id)} onChanged={onChanged}/>
    </div>}
  </section>;
}
