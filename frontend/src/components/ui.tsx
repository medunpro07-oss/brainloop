import type { ReactNode } from "react";

export function PageHead({ title, description, children }: {
  title: string; description: string; children?: ReactNode;
}) {
  return <header className="page-head">
    <div><h1>{title}</h1><p>{description}</p></div>
    {children}
  </header>;
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div className={"notice" + (error ? " notice-error" : "")} role={error ? "alert" : "status"}>{children}</div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function dateLabel(iso: string, options?: Intl.DateTimeFormatOptions) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(undefined, options);
}
