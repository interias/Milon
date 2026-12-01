// Jahresrückblick als Bild: einzelne Story-Karte (1080 × 1920) und Plakat, gezeichnet auf ein Canvas.
import type { YearCard, YearReview } from "@/lib/api";

const W = 1080, H = 1920, PAD = 84, GROUND = "#e3eeeb";
const FIGURE = { run: "/img/run-teal-solid.png", lift: "/img/kraft-ink-slash.png" };

/** Grund- und Schriftfarbe einer Karte (Canvas und CSS nutzen dieselben Werte). */
export const CARD_COLORS: Record<YearCard["color"], [string, string]> = {
  teal: ["#0a6e66", "#ffffff"], paper: ["#fbfcfc", "#14201f"], mint: ["#9fe0d3", "#14201f"], ink: ["#14201f", "#ffffff"],
  run: ["#174f97", "#ffffff"], gym: ["#96295f", "#ffffff"], ride: ["#6b4f00", "#ffffff"], pad: ["#8a2710", "#ffffff"],
};

function image(src: string): Promise<HTMLImageElement | null> {
  return new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}

async function fonts() {
  // Schriften hängen als CSS-Variablen an .jahr-fonts (Big Shoulders) und <html> (Inter)
  const el = document.querySelector(".jahr-fonts") ?? document.documentElement;
  const css = getComputedStyle(el);
  const pick = (v: string) => css.getPropertyValue(v).trim() || "system-ui, sans-serif";
  const f = { disp: pick("--font-shoulders"), head: pick("--font-inter-tight"), body: pick("--font-inter") };
  await Promise.allSettled([`900 80px ${f.disp}`, `700 80px ${f.disp}`, `700 40px ${f.head}`, `500 40px ${f.body}`].map((x) => document.fonts.load(x)));
  return f;
}

function canvas(height = H): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  el.width = W; el.height = height;
  const ctx = el.getContext("2d");
  if (!ctx) throw new Error("canvas");
  return [el, ctx];
}

/** Bricht Text um und zeichnet ihn; liefert die nächste Grundlinie. */
function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, line: number, paint = true): number {
  let row = "";
  for (const word of text.split(" ")) {
    const next = row ? `${row} ${word}` : word;
    if (row && ctx.measureText(next).width > max) { if (paint) ctx.fillText(row, x, y); row = word; y += line; }
    else row = next;
  }
  if (row && paint) ctx.fillText(row, x, y);
  return row ? y + line : y;
}

/** Silhouette einfarbig und blass ins Bild legen. */
function figure(ctx: CanvasRenderingContext2D, img: HTMLImageElement, color: string, alpha: number, x: number, y: number, size: number) {
  const tmp = document.createElement("canvas");
  tmp.width = tmp.height = size;
  const t = tmp.getContext("2d");
  if (!t) return;
  t.drawImage(img, 0, 0, size, size);
  t.globalCompositeOperation = "source-in";
  t.fillStyle = color; t.fillRect(0, 0, size, size);
  ctx.globalAlpha = alpha; ctx.drawImage(tmp, x, y); ctx.globalAlpha = 1;
}

function dots(ctx: CanvasRenderingContext2D, y: number) {
  ctx.fillStyle = GROUND;
  for (let x = 12; x < W; x += 24) { ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); }
}

export async function storyPng(card: YearCard, year: number, size: (text: string) => number): Promise<HTMLCanvasElement> {
  const f = await fonts();
  const [el, ctx] = canvas();
  const [bg, fg] = CARD_COLORS[card.color];
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const img = card.figure ? await image(FIGURE[card.figure]) : null;
  if (img) figure(ctx, img, fg, 0.17, 100, 520, 1080);
  ctx.fillStyle = GROUND;
  for (const x of [70, W - 70]) { ctx.beginPath(); ctx.arc(x, 90, 24, 0, 7); ctx.fill(); }
  ctx.fillStyle = fg; ctx.font = `700 42px ${f.head}`;
  ctx.fillText("MILON", 124, 105); ctx.textAlign = "right"; ctx.fillText(String(year), W - 124, 105); ctx.textAlign = "left";
  ctx.font = `700 64px ${f.head}`;
  let y = wrap(ctx, card.title, PAD, 270, W - 2 * PAD, 76);
  if (card.number) {
    let px = size(card.number) * 3.1;
    do { ctx.font = `900 ${px}px ${f.disp}`; px -= 8; } while (px > 120 && ctx.measureText(card.number).width > W - 2 * PAD);
    y += px * 0.78; ctx.fillText(card.number, PAD, y); y += 60;
  }
  if (card.unit) { ctx.font = `700 100px ${f.disp}`; y = wrap(ctx, card.unit, PAD, y + 80, W - 2 * PAD, 104); }
  for (const [value, label] of card.rows ?? []) {
    ctx.font = `900 112px ${f.disp}`; y += 110; ctx.fillText(value, PAD, y);
    ctx.font = `500 44px ${f.body}`; y = wrap(ctx, label, PAD, y + 62, W - 2 * PAD, 56) - 10;
  }
  for (const [label, pct] of card.bars ?? []) {
    ctx.font = `500 46px ${f.body}`; y += 76; ctx.fillText(`${label}, ${pct} %`, PAD, y);
    ctx.fillRect(PAD, y + 20, (W - 2 * PAD) * pct / 100, 44); y += 64;
  }
  ctx.font = `500 50px ${f.body}`;
  const lines = (wrap(ctx, card.text, 0, 0, W - 2 * PAD, 68, false)) / 68;
  wrap(ctx, card.text, PAD, H - 330 - (lines - 1) * 68, W - 2 * PAD, 68);
  dots(ctx, H - 250);
  ctx.fillStyle = fg; ctx.font = `500 42px ${f.body}`;
  wrap(ctx, card.foot, PAD, H - 160, W - 2 * PAD, 56);
  return el;
}

export async function posterPng(data: YearReview, extra: [string, string][], photos: { url: string; date: string }[]): Promise<HTMLCanvasElement> {
  const f = await fonts();
  const rows = [...data.poster, ...extra];
  const photoH = photos.length > 1 ? 660 : 0;
  const [el, ctx] = canvas(560 + Math.ceil(rows.length / 2) * 240 + photoH + 170);
  const height = el.height;
  ctx.fillStyle = "#0a6e66"; ctx.fillRect(0, 0, W, height);
  const img = await image(FIGURE.run);
  if (img) figure(ctx, img, "#075750", 1, 180, 60, 1080);
  ctx.fillStyle = "#9fe0d3"; ctx.font = `900 440px ${f.disp}`; ctx.fillText(String(data.year), PAD, 430);
  ctx.fillStyle = "#ffffff";
  rows.forEach(([value, label], i) => {
    const x = PAD + (i % 2) * (W / 2 - PAD / 2), y = 650 + Math.floor(i / 2) * 240;
    let px = 140;
    do { ctx.font = `900 ${px}px ${f.disp}`; px -= 6; } while (px > 70 && ctx.measureText(value).width > W / 2 - PAD - 20);
    ctx.fillText(value, x, y);
    ctx.font = `500 42px ${f.body}`; ctx.fillText(label, x, y + 62);
  });
  if (photoH) {
    const w = (W - 2 * PAD - 40) / 2, h = photoH - 110, top = height - 170 - photoH + 20;
    const imgs = await Promise.all(photos.map((p) => image(p.url)));
    imgs.forEach((p, i) => {
      if (!p) return;
      const x = PAD + i * (w + 40), k = Math.max(w / p.width, h / p.height);
      ctx.drawImage(p, (p.width - w / k) / 2, (p.height - h / k) / 2, w / k, h / k, x, top, w, h);
      ctx.fillStyle = "#ffffff"; ctx.font = `500 36px ${f.body}`; ctx.fillText(photos[i].date, x, top + h + 48);
    });
  }
  dots(ctx, height - 150);
  ctx.fillStyle = "#ffffff"; ctx.font = `700 48px ${f.head}`; ctx.fillText(`${data.type} · Milon`, PAD, height - 62);
  return el;
}

/** Teilen-Menü, wenn der Browser Dateien teilen kann, sonst PNG-Download. Liefert die Rückmeldung. */
export async function sharePng(el: HTMLCanvasElement, name: string, title: string): Promise<string | null> {
  const blob = await new Promise<Blob | null>((ok) => el.toBlob(ok, "image/png"));
  if (!blob) throw new Error("png");
  const file = new File([blob], name, { type: "image/png" });
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return null; }
    catch (e) { if ((e as Error).name === "AbortError") return null; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "Als PNG gespeichert.";
}
