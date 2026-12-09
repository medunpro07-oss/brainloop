"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card, CardTitle, EmptyState, ErrorBanner, LoadingBlock } from "./ui";

type Row = Record<string, unknown>;

function nowLocalInput(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function toIso(local: string): string {
  return new Date(local).toISOString();
}

function LogList({ items, emptyTitle, emptyHint, render }: {
  items: Row[];
  emptyTitle: string;
  emptyHint: string;
  render: (row: Row) => string;
}) {
  if (items.length === 0) {
    return <EmptyState title={emptyTitle}><p>{emptyHint}</p></EmptyState>;
  }
  return (
    <ul className="mt-3 space-y-1.5 text-sm text-slate-200">
      {items.map((s, i) => (
        <li key={i} className="rounded-lg bg-[var(--surface-2)] px-3 py-2 ring-1 ring-[var(--border)] break-words">
          {render(s)}
        </li>
      ))}
    </ul>
  );
}

export default function Logs({ refreshKey }: { refreshKey: number }) {
  const [symptoms, setSymptoms] = useState<Row[] | null>(null);
  const [medications, setMedications] = useState<Row[] | null>(null);
  const [sleeps, setSleeps] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState("");

  const [symText, setSymText] = useState("");
  const [symSev, setSymSev] = useState("");
  const [medText, setMedText] = useState("");
  const [medDose, setMedDose] = useState("");
  const [medWhen, setMedWhen] = useState(nowLocalInput());
  const [sleepStart, setSleepStart] = useState(nowLocalInput());
  const [sleepEnd, setSleepEnd] = useState(nowLocalInput());
  const [sleepQuality, setSleepQuality] = useState("");

  const load = useCallback(async () => {
    try {
      const [s, m, sl] = await Promise.all([api.symptoms(), api.medications(), api.sleeps()]);
      setSymptoms(s);
      setMedications(m);
      setSleeps(sl);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  const guard = async (kind: string, fn: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const loading = symptoms === null || medications === null || sleeps === null;

  return (
    <section className="space-y-4">
      <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
        Patient-entered context logs for the demonstration. Entries are stored verbatim for research
        context and can be summarized by BrainChat; they are not a clinical record and never alter
        model-training labels.
      </p>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {loading && <LoadingBlock label="Loading logs…" />}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="min-w-0">
          <CardTitle hint="Free-text symptom note with optional 1–10 severity.">Symptom log</CardTitle>
          <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); guard("symptom", () => api.addSymptom(symText, symSev ? Number(symSev) : undefined)); setSymText(""); setSymSev(""); }}>
            <label htmlFor="log-symptom" className="bl-label">Description
              <input id="log-symptom" value={symText} onChange={(e) => setSymText(e.target.value)} required placeholder="e.g. headache after poor sleep" className="bl-input" maxLength={500} />
            </label>
            <label htmlFor="log-severity" className="bl-label">Severity (optional)
              <input id="log-severity" value={symSev} onChange={(e) => setSymSev(e.target.value)} type="number" min={1} max={10} placeholder="1–10" className="bl-input" />
            </label>
            <button disabled={busy !== ""} className="rounded-lg bg-cyan-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">
              {busy === "symptom" ? "Adding…" : "Add symptom"}
            </button>
          </form>
          {!loading && (
            <LogList items={symptoms ?? []} emptyTitle="No symptom logs yet" emptyHint="Add the first entry above — it will appear here and BrainChat can summarize it on request."
              render={(s) => `${String(s.description)}${s.severity != null ? ` · severity ${String(s.severity)}/10` : ""}  ·  ${String(s.occurred_at ?? "")}`} />
          )}
        </Card>

        <Card className="min-w-0">
          <CardTitle hint="Medication name, optional free-text dose, and when taken.">Medication log</CardTitle>
          <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); guard("medication", () => api.addMedication({ taken_at: toIso(medWhen), medication_name: medText, dose_text: medDose || null })); setMedText(""); setMedDose(""); }}>
            <label htmlFor="log-med" className="bl-label">Medication name
              <input id="log-med" value={medText} onChange={(e) => setMedText(e.target.value)} required placeholder="e.g. demo-med" className="bl-input" maxLength={200} />
            </label>
            <label htmlFor="log-dose" className="bl-label">Dose (optional)
              <input id="log-dose" value={medDose} onChange={(e) => setMedDose(e.target.value)} placeholder="e.g. 5 mg" className="bl-input" />
            </label>
            <label htmlFor="log-medwhen" className="bl-label">Taken at
              <input id="log-medwhen" value={medWhen} onChange={(e) => setMedWhen(e.target.value)} required type="datetime-local" className="bl-input" />
            </label>
            <button disabled={busy !== ""} className="rounded-lg bg-cyan-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">
              {busy === "medication" ? "Adding…" : "Add medication"}
            </button>
          </form>
          {!loading && (
            <LogList items={medications ?? []} emptyTitle="No medication logs yet" emptyHint="Record a (demonstration) intake above — BrainChat reports counts and the most recent entries, nothing more."
              render={(s) => `${String(s.medication_name)}${s.dose_text ? ` · ${String(s.dose_text)}` : ""}  ·  ${String(s.taken_at ?? "")}`} />
          )}
        </Card>

        <Card className="min-w-0">
          <CardTitle hint="Sleep window with optional subjective quality. End must be after start.">Sleep log</CardTitle>
          <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); guard("sleep", () => api.addSleep({ started_at: toIso(sleepStart), ended_at: toIso(sleepEnd), quality: sleepQuality || null })); setSleepQuality(""); }}>
            <label htmlFor="log-sleepstart" className="bl-label">Started
              <input id="log-sleepstart" value={sleepStart} onChange={(e) => setSleepStart(e.target.value)} required type="datetime-local" className="bl-input" />
            </label>
            <label htmlFor="log-sleepend" className="bl-label">Ended
              <input id="log-sleepend" value={sleepEnd} onChange={(e) => setSleepEnd(e.target.value)} required type="datetime-local" className="bl-input" />
            </label>
            <label htmlFor="log-sleepq" className="bl-label">Quality (optional)
              <input id="log-sleepq" value={sleepQuality} onChange={(e) => setSleepQuality(e.target.value)} placeholder="e.g. restless" className="bl-input" />
            </label>
            <button disabled={busy !== ""} className="rounded-lg bg-cyan-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">
              {busy === "sleep" ? "Adding…" : "Add sleep"}
            </button>
          </form>
          {!loading && (
            <LogList items={sleeps ?? []} emptyTitle="No sleep logs yet" emptyHint="Add a sleep window above; invalid ranges (end before start) are rejected with an explanation."
              render={(s) => `${String(s.started_at)} → ${String(s.ended_at)}${s.quality ? ` · ${String(s.quality)}` : ""}`} />
          )}
        </Card>
      </div>
    </section>
  );
}
