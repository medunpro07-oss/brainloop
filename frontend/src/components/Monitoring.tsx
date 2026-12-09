"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL, WS_URL, api, fmt, fmtTime, type ModelInfo, type RecordingInfo } from "@/lib/api";
import { ScoreChart, WaveformCanvas, type ReplayFrame } from "./charts";
import { Badge, Card, CardTitle, EmptyState, ErrorBanner, StatusDot } from "./ui";
import Icon from "./icons";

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
    // Default to the active model for this recording's family (blank = server-side active).
    const rec = recordings.find((r) => r.id === recordingId);
    const active = models.find((m) => m.status === "active" && (!rec || m.family === rec.model_family));
    if (active) setModelId(active.id);
  }, [models, recordingId, recordings]);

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
  const qualityKind = last?.quality_status === "ok" ? "ok" : last?.quality_status === "warning" ? "warn" : "idle";

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-amber-100">
        <span className="font-semibold">Offline recorded replay — not live monitoring.</span>{" "}
        The recording is processed as a finished segment with zero-phase filtering, then streamed at
        accelerated speed. Scores are uncalibrated model outputs, not clinical probabilities, and event
        “detection times” are positions in the recording — not notification times.
        {rec && (
          <span className="mt-1.5 flex flex-wrap items-center gap-2 text-amber-200/90">
            <span className="font-mono text-xs">{rec.id}</span>
            {rec.is_synthetic ? <Badge kind="synthetic">SYNTHETIC</Badge> : <Badge kind="real">REAL RESEARCH · {rec.source.toUpperCase()}</Badge>}
            <span>{rec.channels.length} channels · {rec.sfreq} Hz · {fmt(rec.duration, 0)} s · partition “{rec.partition}”</span>
          </span>
        )}
      </div>

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <label htmlFor="mon-recording" className="bl-label min-w-0 flex-1 basis-56">
            Recording
            <select id="mon-recording" value={recordingId} onChange={(e) => setRecordingId(e.target.value)} className="bl-input">
              {recordings.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} ({r.is_synthetic ? "synthetic" : r.source}, {r.partition})
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="mon-model" className="bl-label min-w-0 flex-1 basis-56">
            Model (blank = active)
            <select id="mon-model" value={modelId} onChange={(e) => setModelId(e.target.value)} className="bl-input">
              <option value="">active model</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id} ({m.kind}, {m.status})
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="mon-speed" className="bl-label w-28 shrink-0">
            Speed
            <select id="mon-speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="bl-input">
              {[1, 4, 8, 30, 120, 240].map((s) => (
                <option key={s} value={s}>{s}×</option>
              ))}
            </select>
          </label>
          {!playing ? (
            <button onClick={play} className="flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-500"><Icon name="play" size={15} /> Play replay</button>
          ) : (
            <button onClick={() => { stop(); setNotice("Replay stopped by user; events emitted so far are persisted."); }} className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500"><Icon name="stop" size={14} /> Stop</button>
          )}
          <button onClick={replayRest} className="rounded-lg border border-[var(--border-strong)] px-4 py-2 text-sm text-slate-200 hover:bg-white/[0.04]">Replay (REST)</button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-slate-300" aria-live="polite">
          <span className="flex items-center gap-2">
            <StatusDot kind={playing ? "ok" : done ? "idle" : "idle"} />
            {playing ? "Streaming recorded frames…" : done ? "Replay complete" : "Idle"}
          </span>
          {last && (
            <>
              <span>position <b className="font-mono">{fmtTime(last.end_time)}</b> / {rec ? fmtTime(rec.duration) : "—"}</span>
              <span>score <b className={last.above_threshold ? "text-rose-300" : "text-cyan-200"}>{fmt(last.score, 2)}</b> / threshold {fmt(last.threshold, 2)}</span>
              <span className="flex items-center gap-1.5">
                signal quality
                <Badge kind={qualityKind === "ok" ? "ok" : qualityKind === "warn" ? "warn" : "neutral"}>
                  {last.quality_status === "ok" ? "OK" : last.quality_status === "warning" ? "WARNING flags" : last.quality_status}
                </Badge>
              </span>
            </>
          )}
          {done && <Badge kind="ok">replay complete</Badge>}
        </div>
      </Card>

      {error && <ErrorBanner>{error}</ErrorBanner>}
      {notice && <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-slate-200">{notice}</div>}

      <Card>
        <CardTitle hint="Stacked channels (µV, preprocessed for display). Pink shading marks windows at/above threshold — the runs the tracker turns into candidate events.">
          EEG waveform
          {rec && <span className="ml-2 font-mono text-xs font-normal text-slate-500">{rec.channels.length} ch · {rec.sfreq} Hz</span>}
        </CardTitle>
        <WaveformCanvas frames={frames} height={300} />
        <div className="mt-4">
          <CardTitle hint="Uncalibrated classifier score per 2 s window. Dashed line = locked threshold. This is a recorded replay score, not a notification.">
            Model score
          </CardTitle>
          <ScoreChart frames={frames} />
        </div>
      </Card>

      <Card>
        <CardTitle hint="Persisted immediately on emission (exactly once per recording/model/interval) and available in Event Review.">
          Candidate events emitted in this replay ({liveEvents.length})
        </CardTitle>
        {liveEvents.length === 0 ? (
          <EmptyState title="No candidate events yet in this replay">
            Press Play — events appear here when a run of windows above threshold reaches the minimum duration.
          </EmptyState>
        ) : (
          <ul className="space-y-2 text-sm">
            {liveEvents.map((e, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 ring-1 ring-[var(--border)]">
                <span className="font-mono text-xs font-semibold">{fmtTime(Number(e.start_time))} – {fmtTime(Number(e.end_time))}</span>
                <span>peak {fmt(Number(e.peak_model_score), 2)}</span>
                <span className={e.created ? "text-emerald-300" : "text-slate-400"}>{e.created ? "newly persisted" : "already stored (dedup)"}</span>
                <span className="font-mono text-[11px] text-slate-500">{String(e.model_version_id)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
