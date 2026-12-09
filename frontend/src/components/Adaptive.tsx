"use client";

import { useEffect, useState } from "react";
import { api, fmt, type EvaluationInfo, type ModelInfo, type RecordingInfo } from "@/lib/api";
import { Empty, Notice, PageHead } from "./ui";
import Icon from "./icons";

type Gate = Awaited<ReturnType<typeof api.promotionGate>>;

const metrics = [
  ["event_sensitivity", "Event sensitivity", 3],
  ["strict_event_sensitivity", "Strict event sensitivity", 3],
  ["false_alarms_per_hour", "False alarms / hour", 1],
  ["event_precision", "Event precision", 3],
  ["window_sensitivity", "Window sensitivity", 3],
  ["window_specificity", "Window specificity", 3],
  ["auprc", "Precision–recall area", 3],
] as const;

function numberAt(values: Record<string, unknown> | undefined, key: string) {
  const value = values?.[key];
  return typeof value === "number" ? value : null;
}

function primaryId(model: ModelInfo) {
  const evidence = model.training_config.partition_validation;
  if (!evidence || typeof evidence !== "object" || !("evaluation_recording_id" in evidence)) return undefined;
  return typeof evidence.evaluation_recording_id === "string" ? evidence.evaluation_recording_id : undefined;
}

function MetricTable({ baseline, candidate }: { baseline?: Record<string, unknown>; candidate?: Record<string, unknown> }) {
  return <table className="metric-table">
    <thead><tr><th scope="col">Measure</th><th scope="col">Baseline</th><th scope="col">Candidate</th><th scope="col">Change</th></tr></thead>
    <tbody>{metrics.map(([key, label, digits]) => {
      const a = numberAt(baseline, key);
      const b = numberAt(candidate, key);
      const delta = a === null || b === null ? null : b - a;
      return <tr key={key} className={key === "false_alarms_per_hour" ? "key-metric" : ""}>
        <th scope="row">{label}</th><td>{fmt(a, digits)}</td><td>{fmt(b, digits)}</td>
        <td>{delta === null ? "—" : `${delta > 0 ? "+" : ""}${fmt(delta, digits)}`}</td>
      </tr>;
    })}</tbody>
  </table>;
}

export default function Adaptive({ recordings, models, revision, onChanged }: {
  recordings: RecordingInfo[]; models: ModelInfo[]; revision: number; onChanged: () => void;
}) {
  const [evaluations, setEvaluations] = useState<EvaluationInfo[]>();
  const [gates, setGates] = useState<Record<string, Gate | null>>({});
  const [baselineId, setBaselineId] = useState("baseline-synthetic-demo-v1");
  const [evalId, setEvalId] = useState("synthetic_demo_evaluation");
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState<ModelInfo>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const baselines = models.filter((m) => m.kind === "baseline");
  const baseline = baselines.find((m) => m.id === baselineId) ?? baselines[0];
  const available = recordings.filter((r) => r.model_family === baseline?.family);
  const evaluation = available.find((r) => r.id === evalId) ?? available.find((r) => r.partition.includes("evaluation")) ?? available[0];

  useEffect(() => {
    let current = true;
    api.evaluations().then((rows) => { if (current) setEvaluations(rows); })
      .catch((failure) => { if (current) setError(String(failure)); });
    Promise.all(models.filter((model) => model.kind === "personalized").map(async (model) => {
      const result = await api.promotionGate(model.id).catch(() => null);
      return [model.id, result] as const;
    })).then((values) => { if (current) setGates(Object.fromEntries(values)); });
    return () => { current = false; };
  }, [models, revision]);

  const action = async (name: string, operation: () => Promise<string>) => {
    setBusy(name);
    setError("");
    setNotice("");
    try { setNotice(await operation()); }
    catch (failure) { setError(String(failure)); }
    finally { setBusy(""); }
  };

  const check = (id: string) => action(id, async () => {
    const result = await api.promotionGate(id);
    setGates((previous) => ({ ...previous, [id]: result }));
    return result.passed ? "Promotion gate passed." : "Promotion gate refused promotion.";
  });

  const promote = (model: ModelInfo) => action(model.id, async () => {
    await api.promote(model.id, model.kind === "baseline" ? "frontend_rollback" : "frontend_promotion");
    setConfirm(undefined);
    onChanged();
    return `${model.id} is active. The previous active version in this family was archived.`;
  });

  const train = () => {
    if (baseline && evaluation) action("train", async () => {
      const result = await api.trainPersonalized(baseline.id, evaluation.id);
      const group = evaluation.is_synthetic ? "synthetic" : "real";
      setSelected((previous) => ({ ...previous, [group]: result.candidate_model_id }));
      onChanged();
      return `Candidate ${result.candidate_model_id} evaluated on ${evaluation.id}. Review the gate before promotion.`;
    });
  };

  const personalized = models.filter((model) => model.kind === "personalized");
  const synthetic = (model: ModelInfo) => recordings.find((r) => r.id === primaryId(model))?.is_synthetic ??
    recordings.find((r) => r.model_family === model.family)?.is_synthetic ?? (model.family === "synthetic-demo");
  const groups = [
    { id: "real", title: "Real-data evaluation", models: personalized.filter((m) => !synthetic(m)) },
    { id: "synthetic", title: "Synthetic demonstration", models: personalized.filter(synthetic) },
  ];
  const syntheticModel = groups[1].models.find((item) => item.id === selected.synthetic) ?? groups[1].models[0];
  const syntheticGate = syntheticModel ? gates[syntheticModel.id] : undefined;

  return <section>
    <PageHead title="Adaptive intelligence" description="Did personalization improve detection enough to justify promotion?">
      {syntheticModel && <a className="inline-link secondary-experiment" href="#synthetic-decision">
        {syntheticGate ? `Synthetic gate ${syntheticGate.passed ? "passed" : "failed"}` : "Synthetic evaluation"} <Icon name="diagonal" size={15}/>
      </a>}
    </PageHead>
    {(error || notice) && <div className="adaptive-notices">{error && <Notice error>{error} <button className="text-button" onClick={() => { setError(""); onChanged(); }}>Refresh evidence</button></Notice>}
      {notice && <Notice>{notice}</Notice>}</div>}
    {confirm && <div className="confirmation" role="group" aria-label="Confirm model activation">
      <div><h2>{confirm.kind === "baseline" ? "Confirm baseline activation" : "Confirm candidate promotion"}</h2>
        <p><code>{confirm.id}</code> will become the active research model in its family.</p></div>
      <div className="actions"><button className="button" disabled={!!busy} onClick={() => setConfirm(undefined)}>Cancel</button>
        <button className="button primary" disabled={!!busy} onClick={() => promote(confirm)}>{busy ? "Activating…" : "Confirm activation"}</button></div>
    </div>}
    {!evaluations && !error && <Notice>Loading model evaluations…</Notice>}
    {evaluations && !personalized.length && <Empty title="No candidates evaluated">Train a candidate once eligible feedback is available.</Empty>}
    {groups.map((group) => {
      const model = group.models.find((item) => item.id === selected[group.id]) ?? group.models[0];
      if (!model) return null;
      const gate = gates[model.id];
      const id = gate?.evaluation_recording_id ?? primaryId(model);
      const candidateRow = evaluations?.find((row) => row.model_version_id === model.id && row.recording_id === id);
      const parentRow = evaluations?.find((row) => row.model_version_id === model.parent_id && row.recording_id === id);
      const a = numberAt(gate?.parent ?? parentRow?.metrics, "false_alarms_per_hour");
      const b = numberAt(gate?.candidate ?? candidateRow?.metrics, "false_alarms_per_hour");
      const delta = a !== null && b !== null ? b - a : null;
      const parent = models.find((item) => item.id === model.parent_id);
      const related = evaluations?.filter((row) => row.model_version_id === model.id && row.recording_id !== id) ?? [];

      return <article key={group.id} className="evaluation" id={group.id + "-decision"}>
        <header className="section-head evaluation-title">
          <div><h2>{group.title}</h2><p>Primary evaluation {id ? <code>{id}</code> : "unavailable"}{group.id === "real" && " · CHB-MIT"}</p></div>
          {group.models.length > 1 && <label>Personalized version<select aria-label="Personalized version" value={model.id} onChange={(event) => setSelected((previous) => ({ ...previous, [group.id]: event.target.value }))}>
            {group.models.map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
          </select></label>}
        </header>
        <div className="evaluation-grid">
          <section className="gate-lead">
            <span className={gate ? gate.passed ? "verdict passed" : "verdict refused" : "verdict"}>
              {gate ? gate.passed ? "Gate passed" : "Gate failed" : gate === null ? "Gate unavailable" : "Checking gate"}
            </span>
            {a !== null && b !== null && <div className="delta-display" aria-label={`False alarms per hour, baseline ${a}, candidate ${b}`}>
              <span>{a}</span><Icon name="arrow" size={31}/><strong className={delta && delta > 0 ? "degraded" : ""}>{b}</strong>
            </div>}
            <h3>False alarms per hour</h3>
            <p>{delta === null ? "Primary comparison unavailable." : delta > 0 ? `The candidate added ${fmt(delta, 1)} false alarms per hour.` :
              delta === 0 ? "The false-alarm rate held steady." : `The candidate reduced false alarms by ${fmt(-delta, 1)} per hour.`}</p>
            <details><summary>Decision criteria</summary>
              <p>The gate requires comparable primary evaluations, eligible partitions, reference events, no drop in event sensitivity and no increase in false alarms.</p>
              {gate?.reasons.length ? <ul>{gate.reasons.map((reason) => <li key={reason}>{reason.replace(" -> ", " → ")}</li>)}</ul> : null}
            </details>
          </section>
          <section className="comparison" aria-label={group.title + " comparison"}>
            <div className="model-relation"><div><span>Parent baseline</span><code>{model.parent_id ?? "Unavailable"}</code></div>
              <Icon name="arrow" size={18}/><div><span>Personalized · {model.status}</span><code>{model.id}</code></div></div>
            <MetricTable baseline={parentRow?.metrics ?? gate?.parent} candidate={candidateRow?.metrics ?? gate?.candidate}/>
            <div className="actions evaluation-actions">
              <button className="button" disabled={!!busy} onClick={() => check(model.id)}>{busy === model.id ? "Checking…" : "Check promotion gate"}</button>
              {model.status !== "active" && <button className="button primary" disabled={!gate?.passed || !!busy} onClick={() => setConfirm(model)}>Promote candidate</button>}
              {model.status === "active" && parent && parent.status !== "active" &&
                <button className="button" disabled={!!busy} onClick={() => setConfirm(parent)}>Roll back to baseline</button>}
            </div>
          </section>
        </div>
        <details className="evaluation-detail"><summary>Evaluation provenance{related.length > 0 && " and secondary results"}</summary>
          <dl className="definitions">
            <dt>Recording</dt><dd><code>{id ?? "Unavailable"}</code></dd>
            <dt>Partition</dt><dd>{candidateRow?.partition.replaceAll("_", " ") ?? "Unavailable"}</dd>
            <dt>Reference events</dt><dd>{candidateRow?.metrics.reference_events ?? "Unavailable"}</dd>
            <dt>Evaluated hours</dt><dd>{fmt(candidateRow?.metrics.evaluated_hours, 3)}</dd>
          </dl>
          <p>{group.id === "real" ? "Research dataset. Inspect the version’s feedback provenance below." : "Synthetic results exercise the research workflow and model gate."}</p>
          {related.map((row) => <div key={row.id}><h3>Secondary recording <code>{row.recording_id}</code></h3>
            <MetricTable baseline={evaluations?.find((item) => item.recording_id === row.recording_id && item.model_version_id === model.parent_id)?.metrics} candidate={row.metrics}/></div>)}
        </details>
      </article>;
    })}
    <section className="adaptive-tools">
      <div><h2>Train a candidate</h2><p>Compare an adapted model with its parent on the same untouched recording. The server checks partition eligibility before training.</p></div>
      <div className="toolbar training-selects">
        <label>Baseline model<select id="ad-baseline" value={baseline?.id ?? ""} disabled={!!busy} onChange={(event) => setBaselineId(event.target.value)}>
          {!baselines.length && <option value="">No baseline available</option>}{baselines.map((item) => <option key={item.id}>{item.id}</option>)}
        </select></label>
        <label>Evaluation recording<select id="ad-recording" value={evaluation?.id ?? ""} disabled={!!busy} onChange={(event) => setEvalId(event.target.value)}>
          {!available.length && <option value="">No recording available</option>}{available.map((item) => <option key={item.id}>{item.id}</option>)}
        </select></label>
        <button className="button primary" disabled={!baseline || !evaluation || !!busy} onClick={train}>{busy === "train" ? "Training and evaluating…" : "Train and evaluate"}</button>
      </div>
    </section>
    <details className="evaluation-detail"><summary>Model version history ({models.length})</summary>
      <ul className="line-list version-list">{models.map((model) => <li key={model.id}><div><code>{model.id}</code><small>{model.kind} · {model.status} · threshold {fmt(model.threshold, 2)}</small>
        <details><summary>Training provenance</summary><pre>{JSON.stringify(model.training_config, null, 2)}</pre></details></div>
        {model.kind === "baseline" && model.status !== "active" && <button className="button" disabled={!!busy} onClick={() => setConfirm(model)}>Activate baseline</button>}
      </li>)}</ul>
    </details>
    <details className="evaluation-detail"><summary>All recorded evaluations ({evaluations?.length ?? 0})</summary>
      {evaluations?.map((row) => <details key={row.id}><summary><code>{row.recording_id}</code> · <code>{row.model_version_id}</code></summary>
        <p>{row.partition.replaceAll("_", " ")}</p><pre>{JSON.stringify(row.metrics, null, 2)}</pre></details>)}
    </details>
  </section>;
}
