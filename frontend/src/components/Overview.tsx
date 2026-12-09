"use client";

import { useState } from "react";
import { api, fmt, fmtTime, type EvaluationInfo, type EventInfo, type ModelInfo, type RecordingInfo, type Stats } from "@/lib/api";
import Icon from "./icons";
import Logo from "./Logo";
import { dateLabel, Notice } from "./ui";

function LoopDiagram({ labelCount, evaluatedCount }: { labelCount?: number; evaluatedCount?: number }) {
  const feedback = labelCount === undefined ? "Feedback pending" : `${labelCount} with feedback`;
  const evaluation = evaluatedCount === undefined ? "Evaluation status pending" :
    `Evaluation · ${evaluatedCount} personalized ${evaluatedCount === 1 ? "version" : "versions"}`;
  return <svg className="loop-diagram" viewBox="0 0 504 299" role="img"
    aria-label={`Recorded EEG feeds detection. Human feedback returns to adaptation and evaluation. ${feedback}. ${evaluation}.`}>
    <defs><pattern id="workflow-grid" width="18" height="18" patternUnits="userSpaceOnUse">
      <path d="M18 0H0v18" stroke="#27272c" fill="none"/>
    </pattern></defs>
    <path fill="url(#workflow-grid)" d="M0 0h504v299H0z"/>
    <g fill="none" stroke="#a8a8b0" strokeWidth="1.25">
      <path d="M162 66h143m-6-5 6 5-6 5M377 87v73m-5-6 5 6 5-6M305 190H164m6-5-6 5 6 5"/>
      <path d="M98 214v33h279v-33m-5 6 5-6 5 6" strokeDasharray="4 5"/>
    </g>
    <g fill="#18181b" stroke="#777780">
      <path d="M28 46h134v41H28zM305 46h155v41H305zM305 168h155v45H305zM28 168h134v45H28z"/>
    </g>
    <g fill="#fafafa" className="diagram-node" fontSize="16" fontWeight="520">
      <text x="95" y="71" textAnchor="middle">Recordings</text><text x="382" y="71" textAnchor="middle">Detection</text>
      <text x="382" y="195" textAnchor="middle">Feedback</text><text x="95" y="195" textAnchor="middle">Adaptation</text>
    </g>
    <g fill="#b6b6be" className="diagram-detail" fontSize="13">
      <text x="233" y="54" textAnchor="middle">EEG windows</text><text x="367" y="124" textAnchor="end">Candidate events</text>
      <text x="233" y="177" textAnchor="middle">{feedback}</text>
      <text x="242" y="271" textAnchor="middle">{evaluation}</text>
    </g>
    <path fill="#fafafa" d="M92 81h6v6h-6zM371 81h6v6h-6zM371 207h6v6h-6zM95 207h6v6h-6z"/>
  </svg>;
}

type Props = {
  stats: Stats | null;
  recordings: RecordingInfo[];
  models: ModelInfo[];
  activity: Awaited<ReturnType<typeof api.activity>>;
  demoEvents: EventInfo[];
  demoEvaluations: EvaluationInfo[];
  onChanged: () => void;
};

export default function Overview({ stats, recordings, models, activity, demoEvents, demoEvaluations, onChanged }: Props) {
  const [guide, setGuide] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const demoRecording = recordings.find((r) => r.id === "synthetic_demo_adaptation");
  const demoModels = models.filter((model) => model.family === demoRecording?.model_family);
  const personalized = demoModels.filter((model) => model.kind === "personalized");
  const reviewed = demoEvents.filter((event) => event.annotations.length > 0).length;
  const evaluated = new Set(demoEvaluations.filter((row) => row.model_kind === "personalized").map((row) => row.model_version_id)).size;
  const steps = [
    { label: "Recordings", state: demoRecording ? "Demo recording available" : "Awaiting demo data", target: "recordings", active: !!demoRecording },
    { label: "Detection", state: demoEvents.length ? `${demoEvents.length} candidate events` : "Awaiting recorded replay", target: "monitoring", active: demoEvents.length > 0 },
    { label: "Feedback", state: reviewed ? `${reviewed} events with feedback` : "Awaiting review", target: "events", active: reviewed > 0 },
    { label: "Adaptation", state: personalized.length ? `${personalized.length} personalized versions` : "Awaiting training", target: "adaptive", active: personalized.length > 0 },
    { label: "Evaluation", state: evaluated ? `${evaluated} versions evaluated` : "Awaiting comparison", target: "adaptive", active: evaluated > 0 },
  ];

  const demoAction = async (kind: string, action: () => Promise<string>) => {
    setBusy(kind);
    setError(false);
    setNotice("");
    try { setNotice(await action()); onChanged(); }
    catch (failure) { setError(true); setNotice(String(failure)); }
    finally { setBusy(""); }
  };

  return <>
    <section className="overview-hero">
      <div className="hero-copy">
        <h1 className="hero-wordmark"><span className="sr-only">BrainLoop</span><Logo width={440} label="" /></h1>
        <h2>Human feedback.<br/>Measured adaptation.</h2>
        <p>Replay recorded brain signals, review candidate events and test whether human feedback improves detection.</p>
        <div className="actions">
          <button className="button primary" aria-expanded={guide} aria-controls={guide ? "guided-demo" : undefined} onClick={() => setGuide(!guide)}>Guided demo <Icon name="arrow" /></button>
          <a className="button quiet" href="#monitoring">Open instrument <Icon name="diagonal" size={16} /></a>
        </div>
      </div>
      <figure className="hero-figure"><figcaption><strong>The feedback loop</strong><span>Synthetic demo · workflow</span></figcaption><LoopDiagram labelCount={stats ? reviewed : undefined} evaluatedCount={stats ? evaluated : undefined}/></figure>
    </section>
    {guide && <section id="guided-demo" className="guide">
      <div><h2>Run the synthetic demo</h2><p>Seed the recording, play it back, add feedback and evaluate a candidate on untouched data.</p></div>
      <div className="actions">
        <button className="button primary" disabled={!!busy} onClick={() => demoAction("seed", async () => { await api.seedDemo(); return "Synthetic demo is ready."; })}>{busy === "seed" ? "Seeding…" : "Seed demo"}</button>
        <a className="button" href="#monitoring">Replay and inspect</a>
        <a className="button" href="#events">Add feedback</a>
        <a className="button" href="#adaptive">Train and evaluate</a>
      </div>
      {notice && <Notice error={error}>{notice}</Notice>}
    </section>}
    <section className="workflow" aria-labelledby="workflow-heading">
      <header className="section-head"><h2 id="workflow-heading">The research loop</h2><span>Synthetic demonstration</span></header>
      <ol className="steps">
        {steps.map((step, index) => <li key={step.label} className={step.active ? "has-data" : ""}>
          <a href={step.target === "recordings" ? "#overview" : "#" + step.target} onClick={step.target === "recordings" ? (event) => {
            event.preventDefault();
            const details = document.querySelector<HTMLDetailsElement>("#recording-inventory");
            if (details) { details.open = true; details.querySelector("summary")?.focus(); details.scrollIntoView({ block: "nearest" }); }
          } : undefined}>
            <span className="step-track"><span>{String(index + 1).padStart(2, "0")}</span><svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true"><path d="M0 6h98m-8-5 8 5-8 5"/></svg></span>
            <strong>{step.label}</strong><small>{step.state}</small>
          </a>
        </li>)}
      </ol>
    </section>
    <div className="overview-lower">
      <section className="signal-summary">
        <header className="section-head"><h2>Event register</h2><span>All recordings</span></header>
        <div className="metrics-line">
          <div><strong>{stats?.candidate_events ?? "—"}</strong><span>Candidate events</span></div>
          <div><strong>{stats?.reviewed_events ?? "—"}</strong><span>Reviewed</span></div>
          <div><strong>{stats ? stats.candidate_events - stats.reviewed_events : "—"}</strong><span>Awaiting review</span></div>
        </div>
        {stats && <p>{stats.confirmed_events} labeled yes · {stats.rejected_events} no · {stats.uncertain_events} unsure</p>}
        <a className="inline-link" href="#events">Open event review <Icon name="arrow" size={16}/></a>
      </section>
      <section className="context-summary">
        <header className="section-head"><h2>Research inventory</h2></header>
        <ul className="line-list">
          <li><span>Synthetic recordings</span><b>{stats ? recordings.filter((r) => r.is_synthetic).length : "—"}</b></li>
          <li><span>Real research recordings</span><b>{stats ? recordings.filter((r) => !r.is_synthetic).length : "—"}</b></li>
        </ul>
        <details id="recording-inventory"><summary>Recording provenance</summary>
          <ul className="line-list">{recordings.map((r) => <li key={r.id}><div><code>{r.id}</code><small>{r.is_synthetic ? "Synthetic" : r.source.toUpperCase()} · {r.partition}</small></div><span>{fmtTime(r.duration)}</span></li>)}</ul>
        </details>
        <details><summary>Active model versions</summary>
          <ul className="line-list">{models.filter((m) => m.status === "active").map((m) => <li key={m.id}><code>{m.id}</code><span>Threshold {fmt(m.threshold, 2)}</span></li>)}</ul>
        </details>
      </section>
    </div>
    <section className="activity"><header className="section-head"><h2>Recent activity</h2></header>
      <ul className="line-list">{activity.slice(0, 5).map((item) => <li key={item.id}><span>{item.message}</span><time dateTime={item.created_at}>{dateLabel(item.created_at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time></li>)}</ul>
      {!activity.length && <p>No recent activity to display.</p>}
    </section>
  </>;
}
