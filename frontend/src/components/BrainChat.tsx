"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ChatMessageInfo } from "@/lib/api";

const SUGGESTIONS = [
  "How many candidate events are there?",
  "How many unreviewed events are there?",
  "Which model is active?",
  "How well did the personalized model perform?",
  "What is the false alarm rate?",
  "List the recordings",
  "Summarize the feedback",
  "What is BrainLoop?",
];

export default function BrainChat() {
  const [messages, setMessages] = useState<ChatMessageInfo[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    try {
      const h = await api.chatHistory();
      setMessages(h);
    } catch {
      /* history is best-effort on load */
    }
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: message }]);
    try {
      const r = await api.chat(message);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: r.response,
          tools: r.tools,
          safety: r.safety,
        },
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setMessages((prev) => [...prev, { role: "assistant", content: "(the chat request failed — see error above)" }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 text-sm text-slate-300">
        <b>BrainChat is read-only.</b> It answers from typed repository tools (statistics, events, models,
        evaluations, logs) — never arbitrary SQL — and says “unavailable” instead of inventing a number.
        Safety routing runs first: emergency, self-harm, live-monitoring, and diagnosis/treatment/
        medication/forecasting questions are refused or redirected. An optional server-side LLM may
        rephrase grounded answers but cannot override safety or invent facts.
      </div>

      <div className="flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button key={s} onClick={() => send(s)} className="rounded-full border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700">
            {s}
          </button>
        ))}
      </div>

      <div className="min-h-[320px] space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-4">
        {messages.length === 0 && (
          <p className="text-sm text-slate-400">Ask a question about stored data, e.g. “How many unreviewed events are there?”</p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${m.role === "user" ? "bg-sky-800 text-white" : "bg-slate-800 text-slate-100"}`}>
              <p className="whitespace-pre-wrap">{m.content}</p>
              {m.role === "assistant" && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {m.tools?.map((t, j) => (
                    <span key={j} className="rounded bg-slate-700 px-2 py-0.5 font-mono text-[11px] text-slate-300">tool: {t.name}</span>
                  ))}
                  {m.safety?.category && m.safety.category !== "none" && (
                    <span className="rounded bg-rose-800 px-2 py-0.5 text-[11px] text-rose-100">safety: {m.safety.category}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <p className="text-sm text-slate-400">BrainChat is retrieving…</p>}
        <div ref={bottomRef} />
      </div>

      {error && <div className="rounded border border-rose-700 bg-rose-950/50 p-3 text-sm text-rose-200">{error}</div>}

      <form
        onSubmit={(e) => { e.preventDefault(); send(input); }}
        className="flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about events, models, evaluations, feedback, or logs…"
          className="flex-1 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2.5 text-sm"
          maxLength={2000}
        />
        <button type="submit" disabled={busy || !input.trim()} className="rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-semibold hover:bg-sky-500 disabled:opacity-50">
          Send
        </button>
      </form>
    </section>
  );
}
