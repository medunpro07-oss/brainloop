import type { ReactNode } from "react";

const drawings = {
  overview: <><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17.5h7M17.5 14v7"/></>,
  monitoring: <><path d="M3 19v2h18M3 13h4l2-7 4 12 3-9 2 4h3"/></>,
  events: <><path d="M3 5h18M3 12h18M3 19h18"/><path d="M7 3v4m10 3v4m-6 3v4"/></>,
  adaptive: <><path d="M3 20h18M6 16l4-5 4 2 5-8M14 5h5v5"/></>,
  chat: <><path d="M4 4h16v12H9l-5 4V4zM8 9h8m-8 3h5"/></>,
  logs: <><path d="M6 3h14v18H6zM3 7h5m-5 5h5m-5 5h5m3-9h5m-5 4h5"/></>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  diagonal: <path d="M5 19 19 5M8 5h11v11"/>,
  play: <path d="m8 5 12 7-12 7z"/>,
  pause: <path d="M9 5v14m6-14v14"/>,
  reset: <path d="M5 9a8 8 0 1 1 0 6M5 4v5h5"/>,
  plus: <path d="M12 4v16M4 12h16"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  symptom: <path d="M3 14h5l3-7 3 10 2-3h5"/>,
  medication: <><path d="M5 19a5 5 0 0 1 0-7l7-7a5 5 0 0 1 7 7l-7 7a5 5 0 0 1-7 0Z"/><path d="m8 9 7 7"/></>,
  sleep: <path d="M19.5 16A9 9 0 0 1 8 4.5a9 9 0 1 0 11.5 11.5z"/>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof drawings;

export default function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">{drawings[name]}</svg>;
}
