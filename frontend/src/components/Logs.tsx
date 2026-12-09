"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import Icon from "./icons";
import { dateLabel, Empty, Notice, PageHead } from "./ui";

type Kind = "symptom" | "medication" | "sleep";
type Entry = { id: string; kind: Kind; date: string; title: string; detail: string };

const kinds = ["symptom", "medication", "sleep"] as const;
const kindLabels = { symptom: "Symptom", medication: "Medication", sleep: "Sleep" };

function localTime() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export default function Logs({ revision }: { revision: number }) {
  const [entries, setEntries] = useState<Entry[]>();
  const [kind, setKind] = useState<Kind>("symptom");
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    try {
      const [symptoms, medications, sleeps] = await Promise.all([api.symptoms(), api.medications(), api.sleeps()]);
      const list: Entry[] = [
        ...symptoms.map((row): Entry => ({
          id: String(row.id), kind: "symptom", date: String(row.occurred_at), title: String(row.description),
          detail: row.severity ? `Severity ${row.severity} / 10` : "",
        })),
        ...medications.map((row): Entry => ({
          id: String(row.id), kind: "medication", date: String(row.taken_at), title: String(row.medication_name),
          detail: [row.dose_text, row.notes].filter(Boolean).join(" · "),
        })),
        ...sleeps.map((row): Entry => ({
          id: String(row.id), kind: "sleep", date: String(row.ended_at),
          title: `${dateLabel(String(row.started_at))} – ${dateLabel(String(row.ended_at))}`,
          detail: [row.quality, row.notes].filter(Boolean).join(" · "),
        })),
      ];
      setEntries(list.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)));
      setLoadError("");
    } catch (failure) { setLoadError(String(failure)); }
  }, []);

  useEffect(() => { load(); }, [load, revision]);

  const open = (entryKind: Kind, button: HTMLButtonElement) => {
    setSaveError("");
    setNotice("");
    form.current?.reset();
    setKind(entryKind);
    returnFocus.current = button;
    dialog.current?.showModal();
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const iso = (key: string) => new Date(value(key)).toISOString();
    setSaveError("");
    setBusy(true);
    try {
      if (kind === "symptom") await api.addSymptom(value("description"), value("severity") ? Number(value("severity")) : undefined);
      if (kind === "medication") await api.addMedication({ medication_name: value("name"), dose_text: value("dose") || null, taken_at: iso("taken") });
      if (kind === "sleep") {
        const from = iso("started");
        const to = iso("ended");
        if (Date.parse(to) <= Date.parse(from)) throw new Error("Sleep must end after it starts.");
        await api.addSleep({ started_at: from, ended_at: to, quality: value("quality") || null });
      }
      setNotice(`${kindLabels[kind]} entry saved.`);
      dialog.current?.close();
      setFilter("all");
      await load();
    } catch (failure) { setSaveError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  };

  const shown = entries?.filter((item) => filter === "all" || item.kind === filter) ?? [];

  return <section>
    <PageHead title="Patient journal" description="Keep a chronological record of symptoms, medication and sleep for research context.">
      <button ref={trigger} className="button primary" onClick={(event) => open("symptom", event.currentTarget)}><Icon name="plus" size={18}/> New entry</button>
    </PageHead>
    {notice && <Notice>{notice}</Notice>}
    {loadError && <Notice error>{loadError} <button className="text-button" onClick={load}>Retry journal</button></Notice>}
    <div className="journal-grid">
      <aside className="journal-aside">
        <h2>Entry types</h2>
        <ul className="line-list journal-key">{kinds.map((item) => <li key={item}><Icon name={item}/><span>{kindLabels[item]}</span>
          <b>{entries ? entries.filter((entry) => entry.kind === item).length : "—"}</b></li>)}</ul>
        <p>Journal entries provide personal context. Event annotations are recorded in Event Review.</p>
      </aside>
      <section className="journal-record">
        <header className="section-head"><h2>Journal timeline</h2>
          <label><span className="sr-only">Filter journal by entry type</span><select value={filter} onChange={(change) => setFilter(change.target.value as Kind | "all")}>
            <option value="all">All entries</option>{kinds.map((item) => <option key={item} value={item}>{kindLabels[item]}</option>)}
          </select></label>
        </header>
        {!entries && !loadError && <p role="status">Loading entries…</p>}
        {entries && !shown.length && <Empty title={filter === "all" ? "Your journal is ready" : `No ${filter} entries`}>
          Add an entry to record what you noticed and when.
        </Empty>}
        {entries?.length === 0 && <div className="actions journal-start">{kinds.map((item) =>
          <button className="button" key={item} onClick={(event) => open(item, event.currentTarget)}><Icon name={item} size={16}/>{kindLabels[item]}</button>)}</div>}
        <ol className="journal-timeline">{shown.map((entry) => <li key={entry.id}>
          <span className="journal-node"><Icon name={entry.kind} size={18}/></span>
          <div><span className="entry-type">{kindLabels[entry.kind]}</span><h3>{entry.title}</h3>
            {entry.detail && <p>{entry.detail}</p>}
          </div><time dateTime={entry.date}>{dateLabel(entry.date, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
        </li>)}</ol>
      </section>
    </div>
    <dialog ref={dialog} aria-labelledby="journal-entry-heading" onClose={() => {
      const target = returnFocus.current?.isConnected ? returnFocus.current : trigger.current;
      target?.focus();
    }}
      onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <header className="section-head"><h2 id="journal-entry-heading">New journal entry</h2>
        <button className="button icon-button" aria-label="Close entry" type="button" disabled={busy} onClick={() => dialog.current?.close()}><Icon name="close"/></button>
      </header>
      <form ref={form} className="entry-form" onSubmit={save}>
        <label>Entry type<select value={kind} disabled={busy} onChange={(event) => { setSaveError(""); setKind(event.target.value as Kind); }}>
          {kinds.map((item) => <option key={item} value={item}>{kindLabels[item]}</option>)}
        </select></label>
        <div className="entry-fields" key={kind}>
          {kind === "symptom" && <>
            <label>What did you notice?<textarea name="description" rows={3} maxLength={500} required/></label>
            <label>Severity (optional)<input type="number" name="severity" min={1} max={10} placeholder="Scale of 1 to 10"/></label>
          </>}
          {kind === "medication" && <>
            <label>Medication name<input name="name" maxLength={200} required/></label>
            <label>Dose as recorded (optional)<input name="dose"/></label>
            <label>Taken at<input type="datetime-local" name="taken" defaultValue={localTime()} required suppressHydrationWarning/></label>
          </>}
          {kind === "sleep" && <>
            <label>Started at<input type="datetime-local" name="started" required/></label>
            <label>Ended at<input type="datetime-local" name="ended" required/></label>
            <label>How did you sleep? (optional)<input name="quality"/></label>
          </>}
        </div>
        {saveError && <Notice error>{saveError}</Notice>}
        <div className="actions"><button className="button" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save entry"}</button></div>
      </form>
    </dialog>
  </section>;
}
