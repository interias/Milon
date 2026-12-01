"use client";

// Jahresrückblick: Story-Band aus Startnummern-Karten, Album und Plakat (Daten + Texte: metrics/year_review.py).
import { useCallback, useEffect, useRef, useState } from "react";
import { mediaUrl, type YearCard, type YearReview } from "@/lib/api";
import { CARD_COLORS, posterPng, sharePng, storyPng } from "@/lib/year-poster";
import s from "./YearReview.module.css";

const SPORT = { run: "Laufen", gym: "Kraft", ride: "Rad", pad: "Laufband" } as const;
type SportKey = keyof typeof SPORT;
const SPORTS = Object.keys(SPORT) as SportKey[];
const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const PRIVATE = { weight: "dein Gewicht", food: "dein Essen" } as const;
const num = (v: number, d = 0) => v.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

// lange Wörter (Sport-Typ) kleiner, Zahlen groß
const numberSize = (t: string) => (/[a-zäöü]{3}/i.test(t) ? (t.length > 11 ? 54 : 66) : t.length > 6 ? 84 : t.length > 4 ? 104 : 118);

function Bib({ card, year, onClick }: { card: YearCard; year: number; onClick: () => void }) {
  const [bg, fg] = CARD_COLORS[card.color];
  return (
    <article className={s.bib} style={{ "--c": bg, "--fg": fg } as React.CSSProperties} onClick={onClick}>
      <div className={s.band}><span>MILON</span><span>{year}</span></div>
      <div className={s.in}>
        <h2 className={s.kick}>{card.title}</h2>
        {card.number && <p className={s.num} style={{ "--fs": `${numberSize(card.number)}px` } as React.CSSProperties}>{card.number}</p>}
        {card.unit && <p className={s.unit}>{card.unit}</p>}
        {card.rows && <div className={s.list}>{card.rows.map(([a, b]) => <div key={b}><b>{a}</b><span>{b}</span></div>)}</div>}
        {card.bars && <div className={s.bars}>{card.bars.map(([a, b]) => <div key={a}><span>{a}, {b} %</span><i style={{ width: `${b}%` }} /></div>)}</div>}
        {card.figure && <span className={`${s.fig} ${card.figure === "run" ? s.maskRun : s.maskLift}`} aria-hidden="true" />}
        <p className={s.txt}>{card.text}</p>
      </div>
      <p className={s.tear}>{card.foot}</p>
    </article>
  );
}

function Story({ data }: { data: YearReview }) {
  const strip = useRef<HTMLDivElement>(null);
  const lock = useRef(0);
  const [idx, setIdx] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const cards = data.cards;

  const go = useCallback((i: number) => {
    const el = strip.current;
    if (!el) return;
    const next = Math.max(0, Math.min(cards.length - 1, i));
    const card = el.children[next] as HTMLElement;
    lock.current = Date.now() + 700;
    el.scrollTo({ left: card.offsetLeft - el.offsetLeft - (el.clientWidth - card.offsetWidth) / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setIdx(next);
  }, [cards.length]);

  useEffect(() => { setConfirm(false); setNote(null); }, [idx]);

  function onScroll() {
    const el = strip.current;
    if (!el || Date.now() < lock.current) return;
    let best = 0, dist = Infinity;
    [...el.children].forEach((c, i) => {
      const card = c as HTMLElement;
      const d = Math.abs(card.offsetLeft - el.offsetLeft + card.offsetWidth / 2 - el.scrollLeft - el.clientWidth / 2);
      if (d < dist) { dist = d; best = i; }
    });
    if (el.scrollLeft < 8) best = 0;
    else if (el.scrollLeft > el.scrollWidth - el.clientWidth - 8) best = cards.length - 1;
    setIdx(best);
  }

  const card = cards[idx];
  async function share() {
    if (card.private && !confirm) { setConfirm(true); return; }  // Gewicht/Essen nie mit einem Tipp teilen
    setBusy(true);
    try {
      const saved = await sharePng(await storyPng(card, data.year!, numberSize), `milon-${data.year}-${idx + 1}.png`, `Mein Jahr ${data.year}`);
      setNote(saved);
    } catch { setNote("Bild konnte nicht erstellt werden."); }
    finally { setBusy(false); setConfirm(false); }
  }

  return (
    <>
      <div className={s.storybar}>
        <button type="button" className={s.nav} onClick={() => go(idx - 1)} disabled={idx === 0} aria-label="Vorige Karte">←</button>
        <div className={s.segs}>
          {cards.map((c, i) => <button key={c.title} type="button" className={i <= idx ? s.on : undefined} onClick={() => go(i)} aria-label={`Karte ${i + 1}: ${c.title}`} aria-current={i === idx} />)}
        </div>
        <button type="button" className={s.nav} onClick={() => go(idx + 1)} disabled={idx === cards.length - 1} aria-label="Nächste Karte">→</button>
      </div>
      <div ref={strip} className={s.strip} onScroll={onScroll} tabIndex={0} role="region" aria-label="Story-Karten"
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(idx + 1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(idx - 1); } }}>
        {cards.map((c, i) => <Bib key={c.title} card={c} year={data.year!} onClick={() => go(i === idx ? i + 1 : i)} />)}
      </div>
      <div className={s.shareline}>
        <button type="button" className={s.btn} onClick={share} disabled={busy}>{confirm ? "Ja, trotzdem teilen" : "Karte teilen"}</button>
        <span role="status">{confirm && card.private ? `Diese Karte zeigt ${PRIVATE[card.private]}.` : note ?? `Karte ${idx + 1} von ${cards.length}: ${card.title}`}</span>
      </div>
    </>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return <dl className={s.facts}>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

function MonthBars({ title, values, color, unit }: { title: string; values: number[]; color: string; unit: string }) {
  const W = 520, H = 230, B = 30, TOP = 26, step = W / 12, max = Math.max(...values, 1);
  return (
    <div className={s.chart}>
      <h3>{title}</h3>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {values.map((v, i) => {
          const x = i * step + 3, w = step - 6, h = Math.max(5, (v / max) * (H - B - TOP)), mid = x + w / 2;
          return (
            <g key={MON[i]}>
              {v > 0 && <path d={`M${x} ${H - B}v${-(h - 4)}q0-4 4-4h${w - 8}q4 0 4 4v${h - 4}z`} fill={color}><title>{`${MON[i]}: ${num(v, 1)} ${unit}`}</title></path>}
              {v > 0 && <text className={s.v} x={mid} y={H - B - h - 7} textAnchor="middle">{num(v)}</text>}
              <text x={mid} y={H - 8} textAnchor="middle">{MON[i]}</text>
            </g>
          );
        })}
        <line x1="0" x2={W} y1={H - B} y2={H - B} stroke="var(--ink)" strokeWidth="1.5" />
      </svg>
      <details><summary>Als Tabelle</summary>
        <table><tbody>{values.map((v, i) => v > 0 && <tr key={MON[i]}><td>{MON[i]}</td><td>{num(v, 1)} {unit}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

function YearGrid({ data }: { data: YearReview }) {
  const [read, setRead] = useState("Fahre über ein Kästchen oder tippe es an.");
  const year = data.year!;
  const first = new Date(Date.UTC(year, 0, 1));
  const total = Math.round((Date.UTC(year + 1, 0, 1) - first.getTime()) / 864e5);
  const off = (first.getUTCDay() + 6) % 7, step = 19, H = 26 + 7 * step;
  const used = new Set<SportKey>();
  const cells = Array.from({ length: total }, (_, i) => {
    const d = new Date(first.getTime() + i * 864e5), day = iso(d), v = data.days[day] ?? {};
    const top = SPORTS.reduce((a, b) => ((v[b] ?? 0) > (v[a] ?? 0) ? b : a));
    let fill = "var(--none)";
    if ((v[top] ?? 0) >= 15) { fill = `var(--${top})`; used.add(top); }
    else if ((v.steps ?? 0) >= 10000) fill = "var(--soft)";
    return { d, day, fill, future: day > data.as_of, col: Math.floor((i + off) / 7), row: (i + off) % 7 };
  });
  const body = cells.map((c) => (
    <g key={c.day}>
      <rect data-d={c.future ? undefined : c.day} x={c.col * step + 1} y={24 + c.row * step} width="16" height="16" rx="3"
        fill={c.future ? "none" : c.fill} stroke={c.future ? "var(--line)" : undefined} />
      {c.d.getUTCDate() === 1 && <text x={c.col * step + (c.row ? step : 0) + 1} y="14">{MON[c.d.getUTCMonth()]}</text>}
    </g>
  ));
  const show = (e: React.SyntheticEvent) => {
    const day = (e.target as SVGElement).dataset?.d;
    if (!day) return;
    const v = data.days[day] ?? {};
    const parts = SPORTS.filter((k) => (v[k] ?? 0) > 0).map((k) => `${SPORT[k]} ${v[k]} min`);
    if (v.steps) parts.push(`${num(v.steps)} Schritte`);
    setRead(`${new Date(`${day}T12:00`).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}: ${parts.join(", ") || "keine Daten"}`);
  };
  const svg = (cls: string, x: number, w: number) => (
    <svg className={cls} viewBox={`${x} 0 ${w} ${H}`} role="img" aria-label="Jeder Tag des Jahres, gefärbt nach der längsten Sportart">{body}</svg>
  );
  return (
    <section>
      <h2>Jeder Tag zählt</h2>
      <p className={s.lead}>Ein Kästchen ist ein Tag. Die Farbe zeigt die Sportart, die am meisten Zeit bekam.</p>
      <div className={s.grid} onPointerOver={show} onClick={show}>
        {svg(s.full, 0, 53 * step + (off + total > 371 ? step : 0) + 2)}
        {svg(s.half, 0, 27 * step)}
        {svg(s.half, 27 * step, 27 * step)}
      </div>
      <div className={s.legend}>
        {SPORTS.filter((k) => used.has(k)).map((k) => <span key={k}><i style={{ background: `var(--${k})` }} />{SPORT[k]}</span>)}
        <span><i style={{ background: "var(--soft)" }} />nur 10.000 Schritte</span>
        <span><i style={{ background: "var(--none)", outline: "1px solid var(--muted)" }} />ruhig oder keine Daten</span>
      </div>
      <p className={s.read} aria-live="polite">{read}</p>
    </section>
  );
}

function Poster({ data }: { data: YearReview }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState({ weight: false, food: false, photos: false });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const weight = data.sections.private.find((p) => p.kind === "weight");
  const food = data.sections.private.find((p) => p.kind === "food");
  const photos = weight?.photos ?? [];

  useEffect(() => {
    let alive = true;
    const extra = [on.weight && weight?.poster, on.food && food?.poster].filter(Boolean) as [string, string][];
    posterPng(data, extra, on.photos ? photos.map((p) => ({ url: mediaUrl(p.file), date: p.date })) : [])
      .then((source) => {
        const el = canvas.current;
        if (!alive || !el) return;
        el.width = source.width; el.height = source.height;
        el.getContext("2d")?.drawImage(source, 0, 0);
      }).catch(() => alive && setNote("Plakat konnte nicht gezeichnet werden."));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- photos/weight/food hängen an data
  }, [data, on]);

  async function share() {
    if (!canvas.current) return;
    setBusy(true);
    try { setNote(await sharePng(canvas.current, `milon-${data.year}.png`, `Mein Jahr ${data.year}`)); }
    catch { setNote("Bild konnte nicht erstellt werden."); }
    finally { setBusy(false); }
  }
  const toggle = (key: keyof typeof on, label: string) => (
    <label><input type="checkbox" checked={on[key]} onChange={(e) => setOn({ ...on, [key]: e.target.checked })} />{label}</label>
  );
  return (
    <section>
      <h2>Plakat zum Teilen</h2>
      <div className={s.postergrid}>
        <canvas ref={canvas} aria-label={`Plakat Mein Jahr ${data.year}`} />
        <div>
          <h3>Was darf mit drauf?</h3>
          <p className={s.lead}>Orte und Routen kommen nie auf das Plakat. Alles Persönliche ist aus, bis du es einschaltest.</p>
          <div className={s.tog}>
            {weight && toggle("weight", "Gewicht")}
            {food && toggle("food", "Essen")}
            {photos.length > 1 && toggle("photos", "Fortschrittsfotos")}
          </div>
          <button type="button" className={s.btn} onClick={share} disabled={busy}>Plakat teilen / speichern</button>
          <p className={s.lead} role="status">{note ?? "Auf dem Handy öffnet sich das Teilen-Menü (nur über HTTPS), sonst wird ein PNG gespeichert."}</p>
        </div>
      </div>
    </section>
  );
}

export function YearReviewView({ data, onYear }: { data: YearReview; onYear: (year: number) => void }) {
  const { sections: sec } = data;
  return (
    <div className={s.root}>
      <header className={s.top}>
        <div><h1>Mein Jahr {data.year}</h1><p>{data.intro} Tippe dich durch die Karten oder scrolle weiter zum Album.</p></div>
        <div className={s.years} role="group" aria-label="Jahr wählen">
          {data.years.map((y) => (
            <button key={y} type="button" aria-pressed={y === data.year} onClick={() => onYear(y)}>
              {y}<small>{y === new Date().getFullYear() ? "läuft noch" : "abgelaufen"}</small>
            </button>
          ))}
        </div>
      </header>
      <Story key={data.year} data={data} />
      <YearGrid key={`g${data.year}`} data={data} />
      {sec.run && <section><h2>Laufen</h2><div className={s.cols}>
        <MonthBars title="Kilometer je Monat" values={sec.run.months} color="var(--run)" unit="km" />
        <div><h3>Bestmarken</h3><Facts rows={sec.run.facts} /></div>
      </div></section>}
      {sec.gym && <section><h2>Kraft</h2><div className={s.cols}>
        <MonthBars title="Tonnen je Monat" values={sec.gym.months} color="var(--gym)" unit="t" />
        <div><h3>Stärker geworden</h3><Facts rows={sec.gym.facts} /></div>
      </div></section>}
      {sec.more.length > 0 && <section><h2>Und sonst so</h2><div className={s.cols}>
        {sec.more.map(([title, rows]) => <div key={title}><h3>{title}</h3><Facts rows={rows} /></div>)}
      </div></section>}
      {sec.private.length > 0 && <section><h2>Körper und Teller</h2><div className={s.cols}>
        {sec.private.map((p) => (
          <div key={p.title}><h3>{p.title}</h3><Facts rows={p.facts} />
            {p.photos.length > 1 && <div className={s.photos}>{p.photos.map((ph) => (
              // eslint-disable-next-line @next/next/no-img-element
              <figure key={ph.file}><img src={mediaUrl(ph.file)} alt={`Fortschrittsfoto vom ${ph.date}`} loading="lazy" /><figcaption>{ph.date}</figcaption></figure>
            ))}</div>}
          </div>
        ))}
      </div></section>}
      <section><h2>Die Awards</h2><div className={s.awards}>
        {sec.awards.map((a) => <article key={a.title}><h3>{a.title}</h3><b>{a.value}</b><p>{a.text}</p></article>)}
      </div></section>
      {sec.timeline.length > 0 && <section><h2>Wendepunkte</h2>
        <ol className={s.time}>{sec.timeline.map(([d, t]) => <li key={d + t}><b>{d}</b><span>{t}</span></li>)}</ol>
      </section>}
      {sec.compare.length > 0 && <section><h2>Gegen das Vorjahr</h2>
        <p className={s.lead}>Verglichen wird nur, was in beiden Jahren im selben Zeitraum gemessen wurde.</p>
        <div className={s.table}><table><thead><tr><th>Gleicher Zeitraum</th><th>{data.year! - 1}</th><th>{data.year}</th></tr></thead>
          <tbody>{sec.compare.map((r) => <tr key={r[0]}>{r.map((x, i) => <td key={i}>{x}</td>)}</tr>)}</tbody></table></div>
      </section>}
      <Poster key={`p${data.year}`} data={data} />
    </div>
  );
}
