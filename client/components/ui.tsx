import React from "react";
import { Info } from "./Info";

/** Eindeutige Beschriftung fürs ⓘ (Screenreader hört sonst überall „Mehr Infos“). */
const infoLabel = (title: unknown) => typeof title === "string" ? `Infos zu ${title}` : undefined;

// Randinfos (Untertitel, Stand, Methode) stehen nicht sichtbar unter dem Titel, sondern im ⓘ daneben.

export function PageTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <header className="mb-6">
      <h1 className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-tight">{title}{sub && <Info label={infoLabel(title)}>{sub}</Info>}</h1>
    </header>
  );
}

export function Card({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={`rounded-card border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(20,32,31,0.04)] sm:p-5 ${className}`}>
      {children}
    </div>
  );
}

export function CardTitle({ title, sub }: { title: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">{title}{sub && <Info label={infoLabel(title)}>{sub}</Info>}</h3>
    </div>
  );
}

export function Kpi(props: {
  label: string;
  sub?: string;
  value: React.ReactNode;
  unit?: string;
  delta?: string;
  deltaKind?: "good" | "bad" | "muted";
  watermark?: string;
  children?: React.ReactNode;
}) {
  const { label, sub, value, unit, delta, deltaKind = "good", watermark, children } = props;
  const deltaCls = deltaKind === "bad" ? "text-bad" : deltaKind === "muted" ? "text-muted" : "text-good";
  return (
    <div className="relative overflow-hidden rounded-card border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(20,32,31,0.04)] sm:p-5">
      {watermark && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={watermark} alt="" className="pointer-events-none absolute -bottom-5 -right-4 w-28 opacity-[0.06]" />
      )}
      <div className="relative">
        <div className="flex items-center gap-1.5 text-sm font-semibold">{label}{sub && <Info label={infoLabel(label)}>{sub}</Info>}</div>
        <div className="mt-2 flex items-baseline gap-1.5">
          <span className="font-display text-3xl font-extrabold tracking-tight">{value}</span>
          {unit && <span className="text-sm font-semibold text-muted">{unit}</span>}
        </div>
        {delta && <span className={`text-xs font-bold ${deltaCls}`}>{delta}</span>}
        {children}
      </div>
    </div>
  );
}

export function StatRow({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-line pt-3 text-xs text-muted sm:flex sm:justify-between">
      {items.map(([k, v], i) => (
        <span key={i}>
          {k} <b className="text-ink">{v}</b>
        </span>
      ))}
    </div>
  );
}

export function Loading() {
  return <div className="text-sm text-muted">lädt …</div>;
}

export function ApiError({ error }: { error: string }) {
  return (
    <Card className="border-bad/30">
      <p className="text-sm font-semibold text-bad">Backend nicht erreichbar</p>
      <p className="mt-1 text-xs text-muted">
        {error}. Läuft der Server auf <code>:8000</code>? (Task „Server: FastAPI (Dev)")
      </p>
    </Card>
  );
}

/** Eingeklappte Nebeninfos einer Karte: sichtbar bleiben nur die Kernzahlen, der Rest liegt hinter „Mehr“. */
export function More({ label = "Mehr", className = "mt-3", children }: { label?: string; className?: string; children: React.ReactNode }) {
  return (
    <details className={`group ${className}`}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 py-1 text-xs font-semibold text-accent [&::-webkit-details-marker]:hidden">
        {label} <span className="transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
