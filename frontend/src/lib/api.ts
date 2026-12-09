export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
export const WS_URL = API_URL.replace(/^http/, "ws");

export type Stats = {
  candidate_events: number;
  reviewed_events: number;
  confirmed_events: number;
  rejected_events: number;
  uncertain_events: number;
  active_recording: Record<string, unknown> | null;
  active_models: ModelInfo[];
  research_use_only: boolean;
  live_patient_monitoring: boolean;
};

export type RecordingInfo = {
  id: string;
  subject_id: string;
  display_name: string;
  source: string;
  is_synthetic: boolean;
  sfreq: number;
  duration: number;
  channels: string[];
  seizures: number[][];
  partition: string;
  model_family: string;
  chronological_index: number;
};

export type ModelInfo = {
  id: string;
  parent_id: string | null;
  family: string;
  kind: string;
  status: string;
  threshold: number;
  channels: string[];
  training_config: Record<string, unknown>;
  created_at: string;
  promoted_at: string | null;
};

export type AnnotationInfo = {
  id: string;
  label: string;
  source: string;
  weak_label_weight: number;
  eligible_for_training: boolean;
  feedback_at: string;
  notes: string | null;
};

export type EventInfo = {
  id: string;
  recording_id: string;
  recording_name: string;
  is_synthetic: boolean;
  model_version_id: string;
  start_time: number;
  end_time: number;
  duration: number;
  detection_time: number;
  original_model_score: number;
  peak_model_score: number;
  mean_model_score: number;
  score_trace: number[];
  quality: { status?: string; flagged_channels?: number[] };
  contributing_channels: { channel: string; relative_attribution: number | null; attribution_basis?: string; explanation_scope?: string }[];
  review_status: string;
  latest_feedback: string | null;
  annotations: AnnotationInfo[];
};

export type EvaluationInfo = {
  id: string;
  model_version_id: string;
  model_kind: string;
  model_status: string;
  recording_id: string;
  partition: string;
  metrics: Record<string, number | string | null>;
  confusion_matrix: number[][];
  created_at: string;
};

export type ChatMessageInfo = {
  id?: string;
  role: string;
  content: string;
  tools?: { name: string }[];
  safety?: { category?: string };
};

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail ?? JSON.stringify(body);
    } catch {
      /* keep status text */
    }
    throw new Error(`${res.status}: ${detail}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => req<{ status: string }>("/health"),
  stats: () => req<Stats>("/api/stats"),
  recordings: () => req<RecordingInfo[]>("/api/recordings"),
  recording: (id: string) => req<RecordingInfo>(`/api/recordings/${id}`),
  waveform: (id: string, start: number, end: number, maxPoints = 400) =>
    req<{ channels: string[]; samples: number[][]; seizures: number[][]; is_synthetic: boolean; start_time: number; end_time: number; sfreq: number }>(
      `/api/recordings/${id}/waveform?start=${start}&end=${end}&max_points=${maxPoints}`
    ),
  models: () => req<ModelInfo[]>("/api/models"),
  promote: (id: string, reason = "manual_promotion") =>
    req<ModelInfo>(`/api/models/${id}/promote`, { method: "POST", body: JSON.stringify({ reason }) }),
  promotionGate: (id: string) =>
    req<{ passed: boolean; reasons: string[]; candidate_model_id?: string; evaluation_recording_id?: string; parent?: Record<string, unknown>; candidate?: Record<string, unknown> }>(
      `/api/models/${id}/promotion-gate`
    ),
  trainBaseline: () => req<unknown>("/api/models/train-baseline", { method: "POST" }),
  trainPersonalized: (baselineId: string, evaluationRecordingId: string) =>
    req<{ candidate_model_id: string; promoted: boolean } & Record<string, unknown>>("/api/adaptation/train-evaluate", {
      method: "POST",
      body: JSON.stringify({ baseline_id: baselineId, evaluation_recording_id: evaluationRecordingId }),
    }),
  evaluations: (recordingId?: string) =>
    req<EvaluationInfo[]>(`/api/evaluations${recordingId ? `?recording_id=${encodeURIComponent(recordingId)}` : ""}`),
  events: (recordingId?: string, reviewStatus?: string) => {
    const q = new URLSearchParams();
    if (recordingId) q.set("recording_id", recordingId);
    if (reviewStatus) q.set("review_status", reviewStatus);
    const qs = q.toString();
    return req<EventInfo[]>(`/api/events${qs ? `?${qs}` : ""}`);
  },
  annotate: (eventId: string, label: string, source: string) =>
    req<EventInfo>(`/api/events/${eventId}/annotations`, {
      method: "POST",
      body: JSON.stringify({ label, source }),
    }),
  replay: (recordingId: string, modelId?: string) =>
    req<{ events: unknown[]; frame_count: number; persisted_event_ids: string[] }>("/api/replay", {
      method: "POST",
      body: JSON.stringify({ recording_id: recordingId, model_id: modelId ?? null }),
    }),
  seedDemo: () => req<unknown>("/api/demo/seed", { method: "POST" }),
  demoFeedback: (recordingId = "synthetic_demo_adaptation") =>
    req<{ count: number }>("/api/demo/feedback", { method: "POST", body: JSON.stringify({ recording_id: recordingId }) }),
  activity: () => req<{ id: string; kind: string; message: string; created_at: string }[]>("/api/activity?limit=30"),
  chat: (message: string) =>
    req<{ response: string; tools: { name: string; result?: unknown }[]; safety: { category?: string }; provider: string }>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ message }),
    }),
  chatHistory: () => req<ChatMessageInfo[]>("/api/chat/history"),
  symptoms: () => req<Record<string, unknown>[]>("/api/logs/symptoms"),
  addSymptom: (description: string, severity?: number) =>
    req<unknown>("/api/logs/symptoms", { method: "POST", body: JSON.stringify({ description, severity: severity ?? null }) }),
  medications: () => req<Record<string, unknown>[]>("/api/logs/medications"),
  addMedication: (body: Record<string, unknown>) =>
    req<unknown>("/api/logs/medications", { method: "POST", body: JSON.stringify(body) }),
  sleeps: () => req<Record<string, unknown>[]>("/api/logs/sleep"),
  addSleep: (body: Record<string, unknown>) =>
    req<unknown>("/api/logs/sleep", { method: "POST", body: JSON.stringify(body) }),
};

export function fmt(n: number | string | null | undefined, digits = 3): string {
  if (n === null || n === undefined || n === "") return "n/a";
  const v = typeof n === "string" ? Number(n) : n;
  return Number.isFinite(v) ? v.toFixed(digits) : String(n);
}

export function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m > 0 ? `${m}:${s.toString().padStart(2, "0")}` : `${s}s`;
}
