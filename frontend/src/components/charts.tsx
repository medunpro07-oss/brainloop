"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { api, fmt } from "@/lib/api";

export type ReplayFrame = {
  type: "frame";
  window_index: number;
  start_time: number;
  end_time: number;
  score: number;
  threshold: number;
  above_threshold: boolean;
  quality_status: string;
  waveform: { channels: string[]; sfreq: number; samples: number[][] };
};

export type Interval = { start_time: number; end_time: number };
export type Trace = { time: number; value: number };
export type SignalBlock = { channels: string[]; samples: number[][]; times: number[] };

export function seconds(value: number, digits = 1) {
  const minutes = Math.floor(value / 60);
  const rest = value % 60;
  return minutes ? `${minutes}:${rest.toFixed(digits).padStart(digits ? digits + 3 : 2, "0")}` : `${rest.toFixed(digits)} s`;
}

export function useRawSignal(recording: string, start: number, end: number, sampleRate: number, retry = 0) {
  const [data, setData] = useState<{ key: string; block?: SignalBlock; error?: string }>();
  const key = `${recording}/${start}/${end}/${sampleRate}/${retry}`;
  useEffect(() => {
    if (!recording || end <= start || !sampleRate) return;
    let current = true;
    const count = Math.ceil((end - start) * sampleRate / 4000);
    const windows = Array.from({ length: count }, (_, index) => [
      start + (end - start) * index / count,
      start + (end - start) * (index + 1) / count,
    ]);
    Promise.all(windows.map(([from, to]) => api.waveform(recording, from, to, 5000))).then((parts) => {
      if (!current) return;
      const samples = parts[0].channels.map((_, index) => parts.flatMap((part) => part.samples[index]));
      const times = parts.flatMap((part) => part.samples[0].map((_, index) =>
        (Math.floor(part.start_time * part.sfreq) + index) / part.sfreq));
      setData({ key, block: { channels: parts[0].channels, samples, times } });
    }).catch((error) => { if (current) setData({ key, error: String(error) }); });
    return () => { current = false; };
  }, [recording, start, end, sampleRate, key]);
  return data?.key === key ? data : undefined;
}

export function replaySignal(frames: ReplayFrame[]): SignalBlock | undefined {
  if (!frames.length) return undefined;
  const channels = frames[0].waveform.channels;
  const samples: number[][] = channels.map(() => []);
  const times: number[] = [];
  let lastEnd = -Infinity;
  for (const frame of frames) {
    const { samples: rows, sfreq } = frame.waveform;
    const span = Math.round((frame.end_time - frame.start_time) * sfreq) - 1;
    rows[0]?.forEach((_, index, row) => {
      const time = frame.start_time + Math.round(index * span / Math.max(1, row.length - 1)) / sfreq;
      if (time < lastEnd) return;
      times.push(time);
      rows.forEach((values, channel) => samples[channel].push(values[index]));
    });
    lastEnd = frame.end_time;
  }
  return { channels, samples, times };
}

function setup(canvas: HTMLCanvasElement, width: number, height: number) {
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d");
  if (!context) return;
  context.scale(ratio, ratio);
  return context;
}

function line(ctx: CanvasRenderingContext2D, x: number, y: number, toX: number, toY: number) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(toX, toY);
  ctx.stroke();
}

export function Instrument({ block, start, end, scores = [], threshold, intervals = [], title, channels = [], high = [], compact = false, scorePending }: {
  block?: SignalBlock; start: number; end: number; scores?: Trace[]; threshold?: number;
  intervals?: Interval[]; high?: Interval[]; title: string; channels?: string[]; compact?: boolean; scorePending?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const score = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);
  const labels = block?.channels ?? channels;
  const lane = labels.length > 8 || compact || width < 480 ? 30 : 35;
  const height = Math.max(1, labels.length) * lane;
  const showScores = scores.length > 0 || threshold !== undefined;
  const extent = Math.max(0.001, end - start);
  const count = width >= 900 ? 8 : width >= 245 ? 4 : 2;
  const domain = Array.from({ length: count + 1 }, (_, i) => start + i * extent / count);
  let peak = 0;
  for (const row of block?.samples ?? []) for (const value of row) peak = Math.max(peak, Math.abs(value));
  const gain = Math.max(25, Math.ceil(peak / 25) * 25);

  useEffect(() => {
    if (!wrap.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(wrap.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!wave.current) return;
    const ctx = setup(wave.current, width, height);
    if (!ctx) return;
    const x = (time: number) => (time - start) / extent * width;
    for (const item of intervals) {
      if (item.end_time < start || item.start_time > end) continue;
      const left = Math.max(0, x(item.start_time));
      const right = Math.min(width, x(item.end_time));
      ctx.fillStyle = "#24201a";
      ctx.fillRect(left, 0, right - left, height);
      ctx.fillStyle = "#bb884f";
      ctx.fillRect(left, 0, Math.max(1, right - left), 2);
      ctx.strokeStyle = "#8f6a41";
      if (item.start_time >= start) line(ctx, left, 0, left, height);
      if (item.end_time <= end) line(ctx, right, 0, right, height);
    }
    ctx.strokeStyle = "#27272a";
    for (let i = 1; i < count; i++) line(ctx, i * width / count, 0, i * width / count, height);
    for (let i = 1; i < labels.length; i++) line(ctx, 0, lane * i, width, lane * i);
    ctx.strokeStyle = "#35353a";
    ctx.setLineDash([2, 5]);
    for (let i = 0; i < labels.length; i++) line(ctx, 0, lane * (i + .5), width, lane * (i + .5));
    ctx.setLineDash([]);
    ctx.strokeStyle = "#e1e1e5";
    ctx.lineWidth = 1;
    block?.samples.forEach((row, channel) => {
      const center = lane * (channel + .5);
      const yFor = (v: number) => center - v / gain * lane * .42;
      let pixel = -1;
      let first = 0;
      let last = 0;
      let low = 0;
      let high = 0;
      const envelope = new Path2D();
      ctx.beginPath();
      const flush = () => {
        if (pixel < 0) return;
        ctx.lineTo(pixel + .5, first);
        ctx.lineTo(pixel + .5, last);
        envelope.moveTo(pixel + .5, low);
        envelope.lineTo(pixel + .5, high);
      };
      for (let index = 0; index < row.length; index++) {
        const time = block.times[index];
        if (time < start || time > end) continue;
        const px = Math.min(Math.ceil(width) - 1, Math.floor(x(time)));
        const y = yFor(row[index]);
        if (px !== pixel) {
          flush();
          pixel = px;
          first = low = high = y;
        }
        last = y;
        low = Math.min(y, low);
        high = Math.max(y, high);
      }
      flush();
      ctx.stroke();
      ctx.stroke(envelope);
    });
  }, [block, start, end, extent, gain, height, intervals, labels.length, lane, count, width]);

  useEffect(() => {
    if (!score.current) return;
    const ctx = setup(score.current, width, 86);
    if (!ctx) return;
    const x = (time: number) => (time - start) / extent * width;
    const y = (value: number) => 74 - value * 62;
    ctx.fillStyle = "#382d20";
    for (const interval of high) {
      const left = Math.max(0, x(interval.start_time));
      const right = Math.min(width, x(interval.end_time));
      if (right > left) ctx.fillRect(left, 0, right - left, 86);
    }
    ctx.strokeStyle = "#27272a";
    [0, .5, 1].forEach((value) => line(ctx, 0, y(value), width, y(value)));
    for (let i = 1; i < count; i++) line(ctx, i * width / count, 0, i * width / count, 86);
    if (threshold !== undefined) {
      ctx.strokeStyle = "#f0b768";
      ctx.setLineDash([6, 5]);
      line(ctx, 0, y(threshold), width, y(threshold));
      ctx.setLineDash([]);
    }
    const visible = scores.filter((point) => point.time >= start && point.time <= end);
    ctx.strokeStyle = "#f0f0f3";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    visible.forEach(({ time, value }) => ctx.lineTo(x(time), y(value)));
    ctx.stroke();
    if (visible.length === 1) {
      ctx.fillStyle = "#f0f0f3";
      ctx.fillRect(x(visible[0].time) - 2, y(visible[0].value) - 2, 4, 4);
    }
  }, [scores, threshold, start, end, extent, width, count, high, showScores]);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setCursor(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)));
  };
  const keyMove = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { setCursor(null); return; }
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    setCursor((previous) => event.key === "Home" ? 0 : event.key === "End" ? 1 :
      Math.max(0, Math.min(1, (previous ?? .5) + (event.key === "ArrowLeft" ? -.02 : .02))));
  };
  const cursorTime = cursor === null ? null : start + extent * cursor;
  const nearest = cursorTime === null ? undefined : scores.filter((point) => point.time >= start && point.time <= end)
    .reduce<Trace | undefined>((best, point) => !best || Math.abs(point.time - cursorTime) < Math.abs(best.time - cursorTime) ? point : best, undefined);

  return <figure className="instrument">
    <figcaption className="instrument-head"><div><strong>{title}</strong><span>{labels.length ? `${labels.length} channels · µV` : "EEG samples"}</span></div>
      <span className="scale">±{gain} µV / lane</span>
    </figcaption>
    <div className="scope-grid">
      <div className="scope-labels" aria-hidden="true">
        {labels.map((name, index) => <span title={name} key={`${name}-${index}`} style={{ height: lane }}>{name}</span>)}
        {showScores && <div className="score-legend"><span>1.0</span><span>Score</span><span>0.0</span></div>}
      </div>
      <div className="scope-content" ref={wrap} tabIndex={0} onPointerMove={move} onPointerLeave={() => setCursor(null)}
        onKeyDown={keyMove} onBlur={() => setCursor(null)}
        aria-label={`${title}. ${labels.join(", ")}. Arrow keys move time cursor.`}>
        <canvas aria-label={`Waveforms from ${seconds(start)} to ${seconds(end)}`} ref={wave} style={{ height }} />
        {showScores && <><canvas aria-label="Uncalibrated classifier score and model threshold" ref={score} className="score-canvas" />
          {!scores.length && scorePending && <span className="score-pending">{scorePending}</span>}</>}
        {cursor !== null && <span aria-hidden="true" className="scope-cursor" style={{ left: `${cursor * 100}%` }}/>}
      </div>
      <span className="axis-title">Time</span>
      <div className="time-axis">{domain.map((value, index) => <span key={index}>{seconds(value, Number.isInteger(value) ? 0 : 1)}</span>)}</div>
    </div>
    <div className="instrument-foot">
      <span><i className={intervals.length ? "event-key" : "signal-key"}/> {intervals.length ? "Shaded: candidate interval" : "Recorded signal"}</span>
      {threshold !== undefined && <span><i className="threshold-key"/> Threshold {fmt(threshold, 2)}</span>}
      {cursorTime !== null && <output>Cursor {seconds(cursorTime, 2)}{nearest && ` · score ${fmt(nearest.value, 3)} at ${seconds(nearest.time, 2)}`}</output>}
    </div>
  </figure>;
}
