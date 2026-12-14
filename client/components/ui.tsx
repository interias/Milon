"use client";

import React, { useEffect, useRef, useState } from "react";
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

/** Platzhalter mit fester Höhe, damit die Seite beim Nachladen nicht springt. */
export function Skeleton({ height = 96, className = "" }: { height?: number; className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-card bg-surface-alt motion-reduce:animate-none ${className}`} style={{ height }} />;
}

/** Ladezustand einer ganzen Seite: drei Kartenplatzhalter statt „lädt …“. */
export function Loading() {
  return <div role="status" aria-label="Wird geladen" className="space-y-4">
    <Skeleton height={140} /><Skeleton height={220} /><Skeleton height={160} />
  </div>;
}

/** Fehler mit Wiederholen statt „Seite neu laden“. */
export function ErrorState({ title = "Konnte nicht geladen werden", detail, onRetry }: { title?: string; detail?: React.ReactNode; onRetry?: () => void }) {
  return (
    <Card className="border-bad/30">
      <p role="alert" className="text-sm font-semibold text-bad">{title}</p>
      {detail && <p className="mt-1 text-xs text-muted">{detail}</p>}
      <Button size="sm" variant="secondary" className="mt-3" onClick={onRetry ?? (() => window.location.reload())}>Erneut versuchen</Button>
    </Card>
  );
}

export function ApiError({ error }: { error: string }) {
  return <ErrorState title="Server nicht erreichbar" detail={<>{error}. Läuft der Server (Docker bzw. Task „Server: FastAPI (Dev)“)?</>} />;
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" };

/** Einheitlicher Knopf. Für Links mit Knopf-Optik: `className={buttonClass(...)}`. */
export function Button({ variant = "primary", size = "md", className = "", type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={buttonClass(variant, size, className)} {...rest} />;
}

export function buttonClass(variant: ButtonProps["variant"] = "primary", size: ButtonProps["size"] = "md", extra = "") {
  return `btn btn-${variant}${size === "sm" ? " btn-sm" : ""}${extra ? ` ${extra}` : ""}`;
}

/** Ein Zeitraum-Umschalter für alle Diagramme (1M/3M/…, 60 T/1 J, 4/8/12 W). */
export function RangeSwitch<T extends string | number>({ value, options, onChange, label = "Zeitraum" }: {
  value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label?: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-line bg-surface-alt p-0.5 text-xs">
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => onChange(v)}
          className={`min-h-8 rounded-md px-2.5 font-semibold transition-colors ${v === value ? "bg-surface text-accent shadow-sm" : "text-muted hover:text-ink"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * Eingeklappte Nebeninfos einer Karte: sichtbar bleiben nur die Kernzahlen, der Rest liegt hinter „Mehr“.
 * Der Inhalt wird erst beim ersten Öffnen eingehängt — Karten darin laden ihre Daten also erst dann.
 */
export function More({ label = "Mehr", className = "mt-3", children }: { label?: string; className?: string; children: React.ReactNode }) {
  const [seen, setSeen] = useState(false);
  return (
    <details className={`group ${className}`} onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setSeen(true); }}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 py-1 text-xs font-semibold text-accent [&::-webkit-details-marker]:hidden">
        {label} <span className="transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="mt-2">{seen ? children : null}</div>
    </details>
  );
}

/** Hängt den Inhalt erst ein, wenn er in die Nähe des Bildschirms kommt (Karten weiter unten laden später). */
export function WhenVisible({ minHeight = 120, className = "", children }: { minHeight?: number; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || shown) return;
    if (typeof IntersectionObserver === "undefined") { setShown(true); return; }
    // Erst nach dem ersten Aufbau beobachten: solange die Karten darüber noch laden, ist die Seite kurz
    // und alles wäre „in Sicht“.
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setShown(true); io.disconnect(); } }, { rootMargin: "150px" });
    const timer = window.setTimeout(() => io.observe(el), 900);
    return () => { window.clearTimeout(timer); io.disconnect(); };
  }, [shown]);
  return <div ref={ref} className={className} style={shown ? undefined : { minHeight }}>{shown ? children : null}</div>;
}

/**
 * Aufklappbare Analyse-Zeile (Akkordeon): zu = eine Zeile, auf = Inhalt (meist eine Karte), erst dann eingehängt.
 * Öffnet sich selbst, wenn der Hash der Adresse auf einen ihrer Anker zeigt (z. B. /training/laufen#strecken).
 */
export function Disclosure({ title, hint, anchors = [], className = "mt-2", children }: {
  title: string; hint?: React.ReactNode; anchors?: string[]; className?: string; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const key = anchors.join(",");
  useEffect(() => {
    const ids = key ? key.split(",") : [];
    let timer = 0;
    const check = () => {
      const id = window.location.hash.slice(1);
      if (!ids.includes(id)) return;
      setOpen(true);
      // Inhalt lädt erst nach dem Öffnen: kurz auf das Sprungziel warten, dann hinscrollen.
      let tries = 0;
      const seek = () => {
        const el = document.getElementById(id);
        if (el) el.scrollIntoView({ block: "start" });
        else if (++tries < 25) timer = window.setTimeout(seek, 200);
      };
      timer = window.setTimeout(seek, 100);
    };
    check();
    window.addEventListener("hashchange", check);
    return () => { window.clearTimeout(timer); window.removeEventListener("hashchange", check); };
  }, [key]);
  return <div className={className}>
    <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-2.5 text-left hover:border-accent/50">
      <span className="min-w-0"><span className="block text-sm font-semibold">{title}</span>{hint && <span className="block truncate text-xs text-muted">{hint}</span>}</span>
      <span aria-hidden className={`shrink-0 text-accent transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
    </button>
    {open && <div className="mt-2 [&>*:first-child]:mt-0">{children}</div>}
  </div>;
}
