"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

type Row = Record<string, unknown>;

function nowLocalInput(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function toIso(local: string): string {
  return new Date(local).toISOString();
}

export default function Logs({ refreshKey }: { refreshKey: number }) {
  const [symptoms, setSymptoms] = useState<Row[]>([]);
  const [medications, setMedications] = useState<Row[]>([]);
  const [sleeps, setSleeps] = useState<Row[]>([]);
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

  const inputCls = "rounded bg-slate-800 px-2 py-2 text-sm text-slate-100 border border-slate-700";

  return (
    <section className="space-y-4">
      <p className="text-sm text-slate-400">
        Patient-entered context logs (demonstration use). These are stored verbatim for research context;
        BrainChat can summarize them, but nothing here is a clinical record and entries never alter model
        training labels.
      </p>
      {error && <div className="rounded border border-rose-700 bg-rose-950/50 p-3 text-sm text-rose-200">{error}</div>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
          <h3 className="font-semibold">Symptom log</h3>
          <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); guard("symptom", () => api.addSymptom(symText, symSev ? Number(symSev) : undefined)); setSymText(""); setSymSev(""); }}>
            <input value={symText} onChange={(e) => setSymText(e.target.value)} required placeholder="Description (required)" className={`${inputCls} w-full`} maxLength={500} />
            <input value={symSev} onChange={(e) => setSymSev(e.target.value)} type="number" min={1} max={10} placeholder="Severity 1–10 (optional)" className={`${inputCls} w-full`} />
            <button disabled={busy !== ""} className="rounded bg-sky-700 px-3 py-2 text-sm hover:bg-sky-600 disabled:opacity-50">Add symptom</button>
          </form>
          <ul className="mt-3 space-y-1 text-sm text-slate-300">
            {symptoms.map((s, i) => (
              <li key={i} className="rounded bg-slate-800 px-2 py-1">{String(s.description)} {s.severity != null ? `· severity ${String(s.severity)}` : ""} <span className="text-slate-500">{String(s.occurred_at ?? "")}</span></li>
            ))}
            {symptoms.length === 0 && <li className="text-slate-500">No symptom logs yet.</li>}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
          <h3 className="font-semibold">Medication log</h3>
          <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); guard("medication", () => api.addMedication({ taken_at: toIso(medWhen), medication_name: medText, dose_text: medDose || null })); setMedText(""); setMedDose(""); }}>
            <input value={medText} onChange={(e) => setMedText(e.target.value)} required placeholder="Medication name (required)" className={`${inputCls} w-full`} maxLength={200} />
            <input value={medDose} onChange={(e) => setMedDose(e.target.value)} placeholder="Dose text (optional)" className={`${inputCls} w-full`} />
            <label className="block text-xs text-slate-400">Taken at<input value={medWhen} onChange={(e) => setMedWhen(e.target.value)} required type="datetime-local" className={`${inputCls} mt-1 w-full`} /></label>
            <button disabled={busy !== ""} className="rounded bg-sky-700 px-3 py-2 text-sm hover:bg-sky-600 disabled:opacity-50">Add medication</button>
          </form>
          <ul className="mt-3 space-y-1 text-sm text-slate-300">
            {medications.map((s, i) => (
              <li key={i} className="rounded bg-slate-800 px-2 py-1">{String(s.medication_name)} {s.dose_text ? `· ${String(s.dose_text)}` : ""} <span className="text-slate-500">{String(s.taken_at ?? "")}</span></li>
            ))}
            {medications.length === 0 && <li className="text-slate-500">No medication logs yet.</li>}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
          <h3 className="font-semibold">Sleep log</h3>
          <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); guard("sleep", () => api.addSleep({ started_at: toIso(sleepStart), ended_at: toIso(sleepEnd), quality: sleepQuality || null })); setSleepQuality(""); }}>
            <label className="block text-xs text-slate-400">Started<input value={sleepStart} onChange={(e) => setSleepStart(e.target.value)} required type="datetime-local" className={`${inputCls} mt-1 w-full`} /></label>
            <label className="block text-xs text-slate-400">Ended<input value={sleepEnd} onChange={(e) => setSleepEnd(e.target.value)} required type="datetime-local" className={`${inputCls} mt-1 w-full`} /></label>
            <input value={sleepQuality} onChange={(e) => setSleepQuality(e.target.value)} placeholder="Quality (optional)" className={`${inputCls} w-full`} />
            <button disabled={busy !== ""} className="rounded bg-sky-700 px-3 py-2 text-sm hover:bg-sky-600 disabled:opacity-50">Add sleep</button>
          </form>
          <ul className="mt-3 space-y-1 text-sm text-slate-300">
            {sleeps.map((s, i) => (
              <li key={i} className="rounded bg-slate-800 px-2 py-1">{String(s.started_at)} → {String(s.ended_at)} {s.quality ? `· ${String(s.quality)}` : ""}</li>
            ))}
            {sleeps.length === 0 && <li className="text-slate-500">No sleep logs yet.</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}
