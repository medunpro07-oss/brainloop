"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type EvaluationInfo, type EventInfo, type ModelInfo, type RecordingInfo, type Stats } from "@/lib/api";
import Adaptive from "@/components/Adaptive";
import BrainChat from "@/components/BrainChat";
import EventReview from "@/components/EventReview";
import Logs from "@/components/Logs";
import Logo from "@/components/Logo";
import Monitoring from "@/components/Monitoring";
import Overview from "@/components/Overview";
import Icon, { type IconName } from "@/components/icons";
import { Notice } from "@/components/ui";

const workspaces = [
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "monitoring", label: "Monitoring", icon: "monitoring" },
  { id: "events", label: "Event review", icon: "events" },
  { id: "adaptive", label: "Adaptive intelligence", icon: "adaptive" },
  { id: "chat", label: "BrainChat", icon: "chat" },
  { id: "logs", label: "Patient logs", icon: "logs" },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

type Workspace = typeof workspaces[number]["id"];
type Activity = Awaited<ReturnType<typeof api.activity>>;

export default function Home() {
  const [tab, setTab] = useState<Workspace>("overview");
  const [recordingId, setRecordingId] = useState("synthetic_demo_adaptation");
  const [modelId, setModelId] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [recordings, setRecordings] = useState<RecordingInfo[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [activity, setActivity] = useState<Activity>([]);
  const [demoEvents, setDemoEvents] = useState<EventInfo[]>([]);
  const [demoEvaluations, setDemoEvaluations] = useState<EvaluationInfo[]>([]);
  const [connection, setConnection] = useState<"connecting" | "online" | "offline">("connecting");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const route = () => {
      if (window.location.hash === "#workspace") return;
      const next = workspaces.find((item) => item.id === window.location.hash.slice(1));
      if (next || !window.location.hash) {
        setTab(next?.id ?? "overview");
        window.scrollTo(0, 0);
      }
    };
    route();
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);

  const changed = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    let current = true;
    Promise.all([api.stats(), api.recordings(), api.models(), api.activity(),
      api.events("synthetic_demo_adaptation"), api.evaluations("synthetic_demo_evaluation")])
      .then(([snapshot, data, versions, history, events, evaluations]) => {
        if (!current) return;
        setStats(snapshot);
        setRecordings(data);
        setModels(versions);
        setActivity(history);
        setDemoEvents(events);
        setDemoEvaluations(evaluations);
        setConnection("online");
      }).catch(() => { if (current) setConnection("offline"); });
    return () => { current = false; };
  }, [revision]);

  const recording = recordings.find((item) => item.id === recordingId) ?? recordings[0];
  const activeModel = models.find((item) => item.status === "active" && item.family === recording?.model_family);
  const model = models.find((item) => item.id === modelId && item.family === recording?.model_family) ?? activeModel;
  const shared = { recordings, models, revision, onChanged: changed };

  return <>
    <a className="skip" href="#workspace">Skip to workspace</a>
    <header className="shell">
      <div className="shell-inner">
        <a className="wordmark" href="#overview" aria-label="BrainLoop overview"><Logo label="" /></a>
        <nav aria-label="Workspaces">
          {workspaces.map((item) => <a href={"#" + item.id} key={item.id} aria-current={tab === item.id ? "page" : undefined}>
            <Icon name={item.icon} /><span>{item.label}</span>
          </a>)}
        </nav>
        <span className={"connection " + connection}><i />{connection === "online" ? "API connected" : connection === "offline" ? "API unavailable" : "Connecting"}</span>
      </div>
    </header>
    <div className="context"><div className="context-inner">
      <span><b>Research use only</b><span className="context-extra"> · Offline replay</span></span>
      <details className="context-details">
        <summary>{recording ? recording.is_synthetic ? "Synthetic context" : "CHB-MIT context" : "Recording context"}</summary>
        <div><p>Recording <code>{recording?.id ?? "Unavailable"}</code></p>
          <p>Active model <code>{activeModel?.id ?? "Unavailable"}</code></p>
          {model && model.id !== activeModel?.id && <p>Replay model <code>{model.id}</code></p>}
        </div>
      </details>
    </div></div>
    <main className="workspace" id="workspace" tabIndex={-1}>
      {connection === "offline" && <Notice error>BrainLoop could not load the local API. <button className="text-button" onClick={changed}>Retry connection</button></Notice>}
      {tab === "overview" && <Overview {...shared} stats={stats} activity={activity} demoEvents={demoEvents} demoEvaluations={demoEvaluations} />}
      {tab === "monitoring" && <Monitoring {...shared} recording={recording} model={model} onRecording={(id) => { setRecordingId(id); setModelId(""); }} onModel={setModelId} />}
      {tab === "events" && <EventReview {...shared} />}
      {tab === "adaptive" && <Adaptive {...shared} />}
      {tab === "chat" && <BrainChat recording={recording} />}
      {tab === "logs" && <Logs revision={revision} />}
    </main>
    <footer className="footer"><Logo width={92} /><p>Research prototype · No clinical use or live patient monitoring</p></footer>
  </>;
}
