"use client";

import { useEffect, useRef } from "react";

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

const COLORS = ["#38e1ff", "#2dd4bf", "#fbbf24", "#f472b6", "#818cf8", "#fb923c", "#4ade80", "#f87171"];

/** Stacked multi-channel waveform from the latest replay frames (canvas). */
export function WaveformCanvas({ frames, height = 260 }: { frames: ReplayFrame[]; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0c1420";
    ctx.fillRect(0, 0, W, H);
    if (frames.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "14px sans-serif";
      ctx.fillText("No frames yet — press Play to stream an offline replay.", 16, 28);
      return;
    }
    const channels = frames[frames.length - 1].waveform.channels;
    const laneH = H / Math.max(channels.length, 1);
    // Flatten last ~24 windows into one polyline per channel.
    const recent = frames.slice(-24);
    const pointsPerWindow = recent[0]?.waveform.samples[0]?.length ?? 0;
    const total = recent.length * pointsPerWindow;
    if (total === 0) return;
    // Candidate-event highlighting: shade windows whose score is at/above
    // threshold (the same runs the tracker turns into candidate events).
    recent.forEach((f, i) => {
      if (!f.above_threshold) return;
      const x0 = (i * pointsPerWindow / total) * W;
      const x1 = ((i + 1) * pointsPerWindow / total) * W;
      ctx.fillStyle = "rgba(248, 113, 113, 0.10)";
      ctx.fillRect(x0, 0, Math.max(x1 - x0, 1), H);
    });
    channels.forEach((name, ch) => {
      const mid = ch * laneH + laneH / 2;
      // lane separator + label
      ctx.strokeStyle = "#1e293b";
      ctx.beginPath();
      ctx.moveTo(0, ch * laneH);
      ctx.lineTo(W, ch * laneH);
      ctx.stroke();
      ctx.fillStyle = "#94a3b8";
      ctx.font = "11px sans-serif";
      const labelW = ctx.measureText(name).width + 12;
      ctx.fillStyle = "rgba(8, 15, 26, 0.82)";
      ctx.beginPath();
      ctx.roundRect(4, ch * laneH + 3, labelW, 16, 4);
      ctx.fill();
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(name, 10, ch * laneH + 15);

      const series: number[] = [];
      for (const f of recent) {
        const row = f.waveform.samples[ch] ?? [];
        series.push(...row);
      }
      const maxAbs = Math.max(1, ...series.map((v) => Math.abs(v)));
      const amp = (laneH / 2) * 0.82;
      ctx.strokeStyle = COLORS[ch % COLORS.length];
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      series.forEach((v, i) => {
        const x = (i / Math.max(total - 1, 1)) * W;
        const y = mid - (v / maxAbs) * amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });
  }, [frames]);

  return <canvas ref={ref} width={960} height={height} className="w-full rounded-lg border border-slate-700" />;
}

/** Score history with threshold line (canvas). */
export function ScoreChart({ frames }: { frames: ReplayFrame[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0c1420";
    ctx.fillRect(0, 0, W, H);
    const threshold = frames[frames.length - 1]?.threshold ?? 0.55;
    const yFor = (s: number) => H - 8 - s * (H - 24);
    // gridlines at 0.25/0.5/0.75/1.0
    ctx.strokeStyle = "#1e293b";
    ctx.fillStyle = "#64748b";
    ctx.font = "10px sans-serif";
    for (const g of [0.25, 0.5, 0.75, 1.0]) {
      ctx.beginPath();
      ctx.moveTo(28, yFor(g));
      ctx.lineTo(W, yFor(g));
      ctx.stroke();
      ctx.fillText(g.toFixed(2), 2, yFor(g) + 3);
    }
    // threshold
    ctx.strokeStyle = "#f59e0b";
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(28, yFor(threshold));
    ctx.lineTo(W, yFor(threshold));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#f59e0b";
    ctx.fillText(`threshold ${threshold.toFixed(2)}`, W - 110, yFor(threshold) - 4);

    if (frames.length > 1) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      frames.forEach((f, i) => {
        const x = 28 + (i / (frames.length - 1)) * (W - 36);
        const y = yFor(Math.min(1, Math.max(0, f.score)));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      const last = frames[frames.length - 1];
      if (last.above_threshold) {
        ctx.fillStyle = "#f87171";
        ctx.beginPath();
        ctx.arc(28 + (W - 36), yFor(Math.min(1, last.score)), 4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = "#64748b";
      ctx.font = "13px sans-serif";
      ctx.fillText("Classifier score per 2 s window (uncalibrated — not a clinical probability).", 36, H / 2);
    }
  }, [frames]);

  return <canvas ref={ref} width={960} height={150} className="w-full rounded-lg border border-slate-700" />;
}

/** Small SVG sparkline for an event score trace. */
export function Sparkline({ values, threshold }: { values: number[]; threshold: number }) {
  if (!values || values.length === 0) return <span className="text-slate-500">no trace</span>;
  const W = 180;
  const H = 36;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / Math.max(values.length - 1, 1)) * W},${H - 2 - (v / max) * (H - 6)}`).join(" ");
  const ty = H - 2 - (Math.min(threshold, max) / max) * (H - 6);
  return (
    <svg width={W} height={H} className="inline-block rounded bg-slate-900" aria-label="score trace">
      <line x1={0} x2={W} y1={ty} y2={ty} stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1} />
      <polyline points={pts} fill="none" stroke="#38bdf8" strokeWidth={1.5} />
    </svg>
  );
}

/** Mini waveform (selected channels stacked) for an event detail, from API samples. */
export function MiniWaveform({ channels, samples }: { channels: string[]; samples: number[][] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0c1420";
    ctx.fillRect(0, 0, W, H);
    const show = samples.slice(0, 4);
    const laneH = H / Math.max(show.length, 1);
    show.forEach((row, ch) => {
      const mid = ch * laneH + laneH / 2;
      const maxAbs = Math.max(1, ...row.map((v) => Math.abs(v)));
      ctx.strokeStyle = COLORS[ch % COLORS.length];
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      row.forEach((v, i) => {
        const x = (i / Math.max(row.length - 1, 1)) * W;
        const y = mid - (v / maxAbs) * (laneH / 2) * 0.85;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.fillStyle = "#94a3b8";
      ctx.font = "10px sans-serif";
      ctx.fillText(channels[ch] ?? "", 4, ch * laneH + 11);
    });
  }, [channels, samples]);
  return <canvas ref={ref} width={640} height={120} className="w-full rounded border border-slate-700" />;
}
