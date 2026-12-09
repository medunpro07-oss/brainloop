"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { WS_URL, api, fmt, type EventInfo, type ModelInfo, type RecordingInfo } from "@/lib/api";
import { Instrument, replaySignal, seconds, useRawSignal, type ReplayFrame } from "./charts";
import { Empty, Notice, PageHead } from "./ui";
import Icon from "./icons";

type ReplayEvent = Pick<EventInfo, "start_time" | "end_time" | "peak_model_score"> & {
  id?: string; event_id?: string; created?: boolean;
};
type Run = "ready" | "starting" | "playing" | "paused" | "complete";

export default function Monitoring({ recordings, models, recording, model, onRecording, onModel, onChanged, revision }: {
  recordings: RecordingInfo[]; models: ModelInfo[]; recording?: RecordingInfo; model?: ModelInfo;
  onRecording: (id: string) => void; onModel: (id: string) => void; onChanged: () => void; revision: number;
}) {
  const [speed, setSpeed] = useState(8);
  const [run, setRun] = useState<Run>("ready");
  const [frames, setFrames] = useState<ReplayFrame[]>([]);
  const [stored, setStored] = useState<EventInfo[]>([]);
  const [emitted, setEmitted] = useState<ReplayEvent[]>([]);
  const [position, setPosition] = useState(0);
  const [cursorDraft, setCursorDraft] = useState<number | null>(null);
  const [retry, setRetry] = useState(0);
  const [restBusy, setRestBusy] = useState(false);
  const [error, setError] = useState("");
  const [eventError, setEventError] = useState("");
  const [notice, setNotice] = useState("");
  const socket = useRef<WebSocket | null>(null);
  const queue = useRef<ReplayFrame[]>([]);
  const completed = useRef(false);
  const drawing = useRef(0);
  const playing = run === "playing" || run === "starting";
  const locked = playing || run === "paused" || restBusy;
  const id = recording?.id ?? "";
  const modelId = model?.id;
  const duration = recording?.duration ?? 0;
  const last = frames.at(-1);
  const end = last?.end_time ?? Math.min(duration, position + 16);
  const start = last ? Math.max(0, end - 16) : position;
  const raw = useRawSignal(!last ? id : "", start, end, recording?.sfreq ?? 0, retry);
  const filtered = useMemo(() => replaySignal(frames.filter((frame) => frame.end_time >= start)), [frames, start]);

  useEffect(() => () => { socket.current?.close(); socket.current = null; }, []);
  useEffect(() => {
    if (!id) return;
    let current = true;
    api.events(id).then((events) => {
      if (current) { setStored(events); setEventError(""); }
    }).catch((failure) => { if (current) setEventError(String(failure)); });
    return () => { current = false; };
  }, [id, revision, retry]);

  useEffect(() => {
    if (!playing) return;
    const period = Math.max(24, 1000 / speed);
    const timer = window.setInterval(() => {
      if (queue.current.length) {
        const now = performance.now();
        const count = Math.max(1, Math.floor((now - drawing.current) * speed / 1000));
        drawing.current = now;
        const fresh = queue.current.splice(0, count);
        setFrames((previous) => [...previous, ...fresh].slice(-24));
        setRun("playing");
      }
      if (completed.current && !queue.current.length) setRun("complete");
    }, period);
    return () => window.clearInterval(timer);
  }, [playing, speed]);

  const reset = () => {
    const oldSocket = socket.current;
    socket.current = null;
    oldSocket?.close();
    queue.current = [];
    completed.current = false;
    setFrames([]);
    setEmitted([]);
    setPosition(0);
    setCursorDraft(null);
    setRun("ready");
    setError("");
    setNotice("");
  };

  const begin = () => {
    reset();
    setRun("starting");
    drawing.current = performance.now();
    const query = new URLSearchParams({ speed: String(speed) });
    if (modelId) query.set("model_id", modelId);
    const ws = new WebSocket(`${WS_URL}/ws/replay/${encodeURIComponent(id)}?${query}`);
    socket.current = ws;
    const fail = (message: string) => {
      if (socket.current !== ws) return;
      socket.current = null;
      ws.close();
      setError(message);
      onChanged();
      setRun("ready");
    };
    ws.onmessage = ({ data }) => {
      if (socket.current !== ws) return;
      try {
        const item = JSON.parse(data);
        if (item.type === "frame") {
          if (!queue.current.length) drawing.current = performance.now();
          queue.current.push(item as ReplayFrame);
        } else if (item.type === "event") {
          setEmitted((previous) => [...previous, item as ReplayEvent]);
        } else if (item.type === "done") {
          completed.current = true;
          onChanged();
        } else if (item.type === "error") {
          fail(String(item.detail));
        }
      } catch {
        fail("Replay received an unreadable frame. Start again or use batch replay.");
      }
    };
    ws.onerror = () => fail("Could not connect to the replay stream. Try again or use batch replay.");
    ws.onclose = () => { if (!completed.current) fail("Replay disconnected before completion. Start again to retry."); };
  };

  const batch = async () => {
    setError("");
    setNotice("");
    setRestBusy(true);
    try {
      const result = await api.replay(id, modelId);
      setEmitted(result.events as ReplayEvent[]);
      setNotice(`Batch replay processed ${result.frame_count} windows and found ${result.events.length} candidate events.`);
      onChanged();
    } catch (failure) { setError(String(failure)); }
    finally { setRestBusy(false); }
  };

  const matching = stored.filter((item) => item.recording_id === id && (!modelId || modelId === item.model_version_id));
  const intervals = [...matching, ...emitted.filter((item) => !matching.some((saved) =>
    saved.start_time === item.start_time && saved.end_time === item.end_time))].sort((a, b) => a.start_time - b.start_time);
  const currentPosition = last?.end_time ?? position;
  const previewMax = Math.max(0, duration - 1);
  const seek = (time: number) => { reset(); setPosition(Math.min(previewMax, Math.max(0, time))); };

  return <section>
    <PageHead title="EEG monitoring" description="Inspect recorded signals and follow model scores during offline replay."/>
    <div className="toolbar monitor-select">
      <label>Recording<select id="mon-recording" value={id} disabled={locked || !recordings.length} onChange={(event) => { reset(); onRecording(event.target.value); }}>
        {!recordings.length && <option value="">No recordings available</option>}
        {recordings.map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
      </select></label>
      <label>Replay model<select id="mon-model" value={modelId ?? ""} disabled={locked || !id} onChange={(event) => { reset(); onModel(event.target.value); }}>
        <option value="">Use active model</option>
        {models.filter((item) => item.family === recording?.model_family).map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
      </select></label>
      {recording && <div className="channel-rate"><strong>{recording.sfreq} Hz · {recording.channels.length} channels</strong>
        <span>{recording.is_synthetic ? "Synthetic recording" : recording.source === "chbmit" ? "CHB-MIT research EEG" : `${recording.source} research EEG`} · {recording.partition}</span></div>}
    </div>
    {error && <Notice error>{error}</Notice>}
    {notice && <Notice>{notice}</Notice>}
    {raw?.error && <Notice error>Unable to load the recorded waveform. <button className="text-button" onClick={() => setRetry(retry + 1)}>Retry waveform</button></Notice>}
    {recording ? <div className="monitor-console">
      <div className="transport">
        <div className="transport-controls">
          <button className="button primary" disabled={restBusy} onClick={playing ? () => setRun("paused") :
            run === "paused" ? () => { drawing.current = performance.now(); setRun("playing"); } : begin}>
            <Icon name={playing ? "pause" : "play"} size={16}/>{playing ? "Pause" : run === "paused" ? "Resume" : "Play replay"}
          </button>
          <button className="button icon-button" aria-label="Reset replay" title="Reset replay" onClick={reset} disabled={restBusy}><Icon name="reset" size={17}/></button>
          <label className="speed-label"><span className="sr-only">Replay speed</span><select id="mon-speed" value={speed} disabled={locked} onChange={(event) => setSpeed(Number(event.target.value))}>
            {[1, 4, 8, 30, 120, 240].map((value) => <option key={value} value={value}>{value}×</option>)}
          </select></label>
        </div>
        <div className="transport-time">
          <span className="clock"><strong>{seconds(currentPosition, 0)}</strong> / {seconds(duration, 0)}</span>
          {locked ? <progress max={duration || 1} value={currentPosition} aria-label="Replay position"/> :
            <input type="range" min={0} max={previewMax} step={1} aria-label="Preview time in seconds"
              value={cursorDraft ?? Math.min(currentPosition, previewMax)}
              onChange={(event) => setCursorDraft(Number(event.currentTarget.value))}
              onPointerUp={() => { if (cursorDraft !== null) seek(cursorDraft); }}
              onKeyUp={() => { if (cursorDraft !== null) seek(cursorDraft); }}
              onBlur={() => { if (cursorDraft !== null) seek(cursorDraft); }}/>}
        </div>
        <span className="run-state" role="status">{({ ready: "Preview", starting: "Preparing replay", playing: "Replay running", paused: "Playback paused", complete: "Replay complete" })[run]}</span>
      </div>
      <Instrument block={last ? filtered : raw?.block} start={start} end={end} channels={recording.channels}
        title={last ? "Filtered replay signal" : raw?.block ? "Recorded EEG preview" : raw?.error ? "Waveform unavailable" : "Loading recorded EEG"}
        scorePending={run === "starting" ? "Preparing classifier scores…" : "Scores appear during replay"}
        scores={frames.map((frame) => ({ time: frame.end_time, value: frame.score }))}
        high={frames.filter((frame) => frame.above_threshold)} threshold={last?.threshold ?? model?.threshold} intervals={intervals}/>
      <div className="scope-status">
        <span>Signal quality <b>{last?.quality_status === "ok" ? "No flags reported" : last?.quality_status === "warning" ? "Flagged for inspection" : last?.quality_status ?? "Available during replay"}</b></span>
        <span>Classifier score <b>{last ? fmt(last.score, 3) : "—"}</b></span>
        {run === "paused" && <span>The display is paused. The server continues processing the recording.</span>}
      </div>
    </div> : <Empty title="No recording selected">Seed the synthetic demo from Overview to open the instrument.</Empty>}
    <div className="monitor-below">
      <section>
        <header className="section-head"><h2>Candidate timeline</h2><span>{intervals.length} for this recording and model</span></header>
        {eventError && <Notice error>Unable to load stored events. <button className="text-button" onClick={() => setRetry(retry + 1)}>Retry</button></Notice>}
        <ul className="line-list candidate-list">{intervals.map((item) => <li key={`${item.start_time}-${item.end_time}`}>
          <button className="text-button mono" disabled={locked} onClick={() => seek(item.start_time - 3)}>{seconds(item.start_time)} to {seconds(item.end_time)}</button><span>Peak {fmt(item.peak_model_score, 2)}</span>
        </li>)}</ul>
        {!intervals.length && <p>Candidate events appear here when the model emits an interval.</p>}
        <a className="inline-link" href="#events">Review stored events <Icon name="arrow" size={16}/></a>
      </section>
      <section className="methods"><h2>Replay options</h2><p>Scores are uncalibrated classifier outputs. Signal flags call for inspection.</p>
        <button className="button" disabled={!id || locked} onClick={batch}>{restBusy ? "Processing…" : "Run batch replay"}</button>
        <details><summary>Signal and timing</summary><p>Preview shows stored EEG samples. Replay uses offline zero-phase preprocessing and the waveform samples supplied by the replay service. Time denotes position in the recording. The service caps the delay at 250 ms per window.</p></details>
      </section>
    </div>
  </section>;
}
