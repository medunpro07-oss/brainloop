"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL, WS_URL, api, fmt, fmtTime, type ModelInfo, type RecordingInfo } from "@/lib/api";
import { ScoreChart, WaveformCanvas, type ReplayFrame } from "./charts";

type LiveEvent = Record<string, unknown> & { type?: string };

export default function Monitoring({ recordings, models, onEventsChanged }: {
  recordings: RecordingInfo[];
  models: ModelInfo[];
  onEventsChanged: () => void;
}) {
  const [recordingId, setRecordingId] = useState("synthetic_demo_adaptation");
  const [modelId, setModelId] = useState("");
  const [speed, setSpeed] = useState(8);
  const [frames, setFrames] = useState<ReplayFrame[]>([]);
  const [liveEvents, setLiveEvents] = useState<LiveEvent[]>([]);
  const [playing, setPlaying] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const active = models.find((m) => m.status === "active");
    if (!modelId && active) setModelId(active.id);
  }, [models, modelId]);

  const stop = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
    setPlaying(false);
  }, []);

  useEffect(() => () => stop(), [stop]);

  const play = useCallback(() => {
    stop();
    setFrames([]);
    setLiveEvents([]);
    setDone(false);
    setError(null);
    setNotice(null);
    setPlaying(true);
    const q = new URLSearchParams({ speed: String(speed) });
    if (modelId) q.set("model_id", modelId);
    const ws = new WebSocket(`${WS_URL}/ws/replay/${recordingId}?${q.toString()}`);
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as LiveEvent;
        if (msg.type === "frame") {
          setFrames((prev) => [...prev.slice(-179), msg as unknown as ReplayFrame]);
        } else if (msg.type === "event") {
          setLiveEvents((prev) => [...prev, msg]);
          onEventsChanged();
        } else if (msg.type === "done") {
          setDone(true);
          setPlaying(false);
          onEventsChanged();
        } else if (msg.type === "error") {
          setError(String(msg.detail ?? "replay error"));
          setPlaying(false);
        }
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onerror = () => {
      setError(`WebSocket failed (${WS_URL}). Is the API running at ${API_URL}? Falling back is available via “Replay (REST)”.`);
      setPlaying(false);
    };
    ws.onclose = () => setPlaying(false);
  }, [modelId, recordingId, speed, stop, onEventsChanged]);

  const replayRest = async () => {
    setError(null);
    setNotice("Running REST replay (computing features for the whole recording)…");
    try {
      const summary = await api.replay(recordingId, modelId || undefined);
      setNotice(`REST replay finished: ${summary.frame_count} windows, ${summary.events.length} candidate event(s) (${summary.persisted_event_ids.length} newly persisted). Open Event Review to label them.`);
      setLiveEvents(summary.events as LiveEvent[]);
      onEventsChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const last = frames[frames.length - 1];
  const rec = recordings.find((r) => r.id === recordingId);

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-amber-700/60 bg-amber-950/40 p-4 text-sm text-amber-200">
        <strong>Offline recorded replay — not live monitoring.</strong> The recording is processed as a
        finished segment with zero-phase filtering, then streamed here at accelerated speed. Scores are
        uncalibrated classifier outputs, not clinical probabilities.
        {rec && (
          <span className="mt-1 block text-amber-300/90">
            {rec.id}: {rec.is_synthetic ? <b>SYNTHETIC</b> : rec.source} · {rec.channels.length} channels ·{" "}
            {rec.sfreq} Hz · {fmt(rec.duration, 0)} s · partition “{rec.partition}”
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-700 bg-slate-900 p-4">
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Recording
          <select value={recordingId} onChange={(e) => setRecordingId(e.target.value)} className="rounded bg-slate-800 px-2 py-2 text-sm text-slate-100">
            {recordings.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} ({r.is_synthetic ? "synthetic" : r.source}, {r.partition})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Model (blank = active)
          <select value={modelId} onChange={(e) => setModelId(e.target.value)} className="rounded bg-slate-800 px-2 py-2 text-sm text-slate-100">
            <option value="">active model</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} ({m.kind}, {m.status})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Speed
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="rounded bg-slate-800 px-2 py-2 text-sm text-slate-100">
            {[1, 4, 8, 30, 120, 240].map((s) => (
              <option key={s} value={s}>{s}×</option>
            ))}
          </select>
        </label>
        {!playing ? (
          <button onClick={play} className="rounded bg-sky-600 px-4 py-2 text-sm font-semibold hover:bg-sky-500">▶ Play replay</button>
        ) : (
          <button onClick={() => { stop(); setNotice("Replay stopped by user; events emitted so far are persisted."); }} className="rounded bg-rose-700 px-4 py-2 text-sm font-semibold hover:bg-rose-600">■ Stop</button>
        )}
        <button onClick={replayRest} className="rounded bg-slate-700 px-4 py-2 text-sm hover:bg-slate-600">Replay (REST)</button>
        {last && (
          <span className="text-sm text-slate-300">
            t = {fmtTime(last.end_time)} · score <b className={last.above_threshold ? "text-rose-400" : "text-sky-300"}>{fmt(last.score, 2)}</b>{" "}
            / threshold {fmt(last.threshold, 2)} · quality {last.quality_status}
          </span>
        )}
        {done && <span className="rounded bg-emerald-800 px-2 py-1 text-xs">replay complete</span>}
      </div>

      {error && <div className="rounded border border-rose-700 bg-rose-950/50 p-3 text-sm text-rose-200">{error}</div>}
      {notice && <div className="rounded border border-slate-600 bg-slate-800 p-3 text-sm text-slate-200">{notice}</div>}

      <WaveformCanvas frames={frames} />
      <ScoreChart frames={frames} />

      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
        <h3 className="mb-2 font-semibold">Candidate events emitted in this replay ({liveEvents.length})</h3>
        {liveEvents.length === 0 ? (
          <p className="text-sm text-slate-400">None yet. Events appear here when a run of windows above threshold reaches the minimum duration, and are persisted immediately for review.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {liveEvents.map((e, i) => (
              <li key={i} className="flex flex-wrap gap-x-4 rounded bg-slate-800 px-3 py-2">
                <span className="font-mono">{fmtTime(Number(e.start_time))} – {fmtTime(Number(e.end_time))}</span>
                <span>peak score {fmt(Number(e.peak_model_score), 2)}</span>
                <span className={e.created ? "text-emerald-300" : "text-slate-400"}>{e.created ? "newly persisted" : "already stored (dedup)"}</span>
                <span className="text-slate-400">model {String(e.model_version_id)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
