"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ChatMessageInfo, type RecordingInfo } from "@/lib/api";
import Icon from "./icons";
import { Notice, PageHead } from "./ui";

const prompts = [
  "How many unreviewed events are there?",
  "How well did the personalized model perform?",
  "Which model is active?",
  "What is the false alarm rate?",
  "List the recordings",
  "Summarize the feedback",
  "How many candidate events are there?",
  "What is BrainLoop?",
];

const sources: Record<string, string> = {
  get_statistics: "Event register", get_active_model: "Active models", list_models: "Model registry",
  list_evaluations: "Evaluation records", list_recordings: "Recording inventory",
  summarize_feedback: "Feedback history", list_logs: "Journal entries",
  list_recent_events: "Event register", list_events_for_recording: "Recording events",
};

function Messages({ items }: { items: ChatMessageInfo[] }) {
  return <ol className="dialogue">{items.map((message, index) => <li key={message.id ?? index} className={message.role === "user" ? "question" : "answer"}>
    <span className="speaker">{message.role === "user" ? "You asked" : "BrainChat"}</span>
    {message.safety?.category && message.tools?.length === 0 &&
      <p className="answer-safety" role="status">Safety guidance</p>}
    <div>{message.content.split(/\n\s*\n/).map((paragraph, i) => <p key={i}>{paragraph}</p>)}</div>
    {!!message.tools?.length && <details><summary>Sources · {[...new Set(message.tools.map((tool) => sources[tool.name] ?? tool.name.replaceAll("_", " ")))].join(", ")}</summary>
      <ul className="line-list">{message.tools.map((tool, i) => <li key={i}><code>{tool.name}</code></li>)}</ul>
    </details>}
  </li>)}</ol>;
}

export default function BrainChat({ recording }: { recording?: RecordingInfo }) {
  const [messages, setMessages] = useState<ChatMessageInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [historyError, setHistoryError] = useState(false);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [provider, setProvider] = useState("");
  const latest = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const submitted = useRef(false);

  const load = useCallback(() => {
    setLoading(true);
    setHistoryError(false);
    api.chatHistory().then(setMessages).catch(() => setHistoryError(true)).finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    if (submitted.current && !pending) latest.current?.scrollIntoView({ block: "nearest" });
  }, [messages, pending]);

  const send = async (value: string) => {
    const message = value.trim();
    if (!message || pending || loading) return;
    submitted.current = true;
    setPending(message);
    setInput("");
    setError("");
    try {
      const result = await api.chat(message);
      setProvider(result.provider);
      setMessages((previous) => [...previous, { role: "user", content: message },
        { role: "assistant", content: result.response, tools: result.tools, safety: result.safety }]);
    } catch (failure) { setInput(message); setError(String(failure)); }
    finally { setPending(""); }
  };

  return <section className="chat">
    <PageHead title="BrainChat" description="A read-only research companion for the data registered in BrainLoop."/>
    <div className="chat-grid">
      <div className="chat-reading">
        <div className="chat-compose">
          {!messages.length && !pending && !loading && <div className="chat-welcome">
            <svg viewBox="0 0 140 50" width="106" height="38" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3">
              <path d="M2 2h76v30H32L19 44V32H2zM65 41h40l15 8v-8h18V17H92M14 13h50m-50 8h33"/>
            </svg>
            <h2>What would you like to inspect?</h2>
            <p>Ask about candidate events, recording provenance or what changed after personalization.</p>
          </div>}
          <form className="composer" onSubmit={(event) => { event.preventDefault(); send(input); }}>
            <label className="sr-only" htmlFor="chat-question">Ask BrainChat</label>
            <textarea ref={inputRef} id="chat-question" rows={2} value={input} maxLength={2000} placeholder="Ask about the research data…" onChange={(event) => setInput(event.target.value)}/>
            <button className="button primary" disabled={!input.trim() || !!pending || loading}><span>Ask</span><Icon name="arrow" size={17}/></button>
          </form>
          {error && <Notice error>{error} Your question is ready to retry.</Notice>}
          {loading && <p role="status">Loading conversation…</p>}
          {historyError && <Notice error>Could not load the previous conversation. <button className="text-button" onClick={load}>Retry history</button></Notice>}
        </div>
        <details className="mobile-prompts"><summary>Suggested questions</summary>
          <ul className="prompt-list">{prompts.slice(0, 4).map((prompt) => <li key={prompt}><button disabled={!!pending || loading} onClick={() => send(prompt)}>{prompt}<Icon name="diagonal" size={15}/></button></li>)}</ul>
        </details>
        {messages.length > 4 && <details className="older-messages"><summary>Earlier conversation ({messages.length - 4} messages)</summary><Messages items={messages.slice(0, -4)}/></details>}
        <Messages items={messages.slice(-4)}/>
        {pending && <><Messages items={[{ role: "user", content: pending }]}/><p role="status">Checking research sources…</p></>}
        <div ref={latest} />
      </div>
      <aside className="chat-aside">
        <header className="section-head"><h2>Research context</h2></header>
        {recording && <div className="chat-context"><code>{recording.id}</code><p>{recording.is_synthetic ? "Synthetic recording" : "CHB-MIT research recording"}</p></div>}
        <p>Questions can draw on any recording or saved evaluation in this project.</p>
        <p className="chat-provider">{provider === "safety-router" ? "Source: local safety router" : provider === "deterministic" ? "Source: local deterministic responder" : provider ? `Responder: ${provider}` : "Local deterministic responder by default"}</p>
        <h3 className="desktop-prompts">Try a question</h3>
        <ul className="prompt-list desktop-prompts">{prompts.slice(0, 4).map((prompt) => <li key={prompt}><button disabled={!!pending || loading} onClick={() => send(prompt)}>{prompt}<Icon name="diagonal" size={15}/></button></li>)}</ul>
        <details><summary>More questions</summary><ul className="prompt-list">{prompts.slice(4).map((prompt) => <li key={prompt}><button disabled={!!pending || loading} onClick={() => send(prompt)}>{prompt}<Icon name="diagonal" size={15}/></button></li>)}</ul></details>
      </aside>
    </div>
  </section>;
}
