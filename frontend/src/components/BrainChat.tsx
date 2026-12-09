"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ChatMessageInfo } from "@/lib/api";
import Logo from "./Logo";
import { Badge, ErrorBanner } from "./ui";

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
  const [loaded, setLoaded] = useState(false);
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
    } finally {
      setLoaded(true);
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
      <div className="bl-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start gap-3">
          <Logo size={40} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold tracking-tight">BrainChat — grounded, read-only</h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-400">
              Answers come from typed repository tools (statistics, events, models, evaluations, logs) — never
              arbitrary SQL — and unavailable measures are reported as unavailable, never invented. Safety
              routing runs first: emergency, self-harm, live-monitoring, and diagnosis / treatment /
              medication / forecasting questions are refused or redirected. The deterministic local responder
              is the default; no external LLM is required.
            </p>
          </div>
          <Badge kind="info">DETERMINISTIC · LOCAL</Badge>
        </div>
        <div className="mt-3 flex flex-wrap gap-2" aria-label="Suggested questions">
          {SUGGESTIONS.map((s) => (
            <button key={s} onClick={() => send(s)} className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400/40 hover:text-cyan-100">
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="bl-card min-h-[340px] space-y-4 p-4 sm:p-5" aria-live="polite">
        {!loaded && <p className="text-sm text-slate-500">Loading conversation history…</p>}
        {loaded && messages.length === 0 && (
          <div className="px-2 py-10 text-center">
            <p className="font-semibold text-slate-300">No messages yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              Ask about stored data — try a suggestion above. Answers show which typed tool produced each fact.
            </p>
          </div>
        )}
        {messages.map((m, i) => (
          m.role === "user" ? (
            <div key={i} className="flex justify-end gap-2.5">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-cyan-700 px-4 py-3 text-sm leading-relaxed text-white">
                <p className="whitespace-pre-wrap break-words">{m.content}</p>
              </div>
              <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-3)] text-[11px] font-bold text-slate-300 ring-1 ring-[var(--border)]">YOU</span>
            </div>
          ) : (
            <div key={i} className="flex justify-start gap-2.5">
              <span className="mt-0.5 shrink-0"><Logo size={32} /></span>
              <div className="max-w-[88%] rounded-2xl rounded-bl-md bg-[var(--surface-2)] px-4 py-3 text-sm leading-relaxed text-slate-100 ring-1 ring-[var(--border)]">
                <p className="whitespace-pre-wrap break-words">{m.content}</p>
                {(m.tools?.length || (m.safety?.category && m.safety.category !== "none")) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2">
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">Sources</span>
                    {m.tools?.map((t, j) => (
                      <span key={j} className="rounded-full bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-cyan-200 ring-1 ring-[var(--border)]">tool: {t.name}</span>
                    ))}
                    {m.safety?.category && m.safety.category !== "none" && (
                      <Badge kind="bad">safety: {m.safety.category}</Badge>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        ))}
        {busy && (
          <div className="flex items-center gap-2.5 text-sm text-slate-400" role="status">
            <Logo size={28} />
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-600 border-t-cyan-300" />
              BrainChat is retrieving stored data…
            </span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {error && <ErrorBanner>{error}</ErrorBanner>}

      <form
        onSubmit={(e) => { e.preventDefault(); send(input); }}
        className="bl-card flex items-end gap-2 p-3"
      >
        <label htmlFor="chat-input" className="sr-only">Ask BrainChat</label>
        <input
          id="chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about events, models, evaluations, feedback, or logs…"
          className="bl-input flex-1"
          maxLength={2000}
          autoComplete="off"
        />
        <button type="submit" disabled={busy || !input.trim()} className="shrink-0 rounded-lg bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">
          {busy ? "…" : "Send"}
        </button>
      </form>
      <p className="-mt-2 text-xs text-slate-500">Read-only: BrainChat cannot train, promote, annotate, or delete anything. Medical, emergency, and live-monitoring requests are refused by the safety router.</p>
    </section>
  );
}
