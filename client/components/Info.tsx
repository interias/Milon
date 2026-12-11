"use client";

// Toggletip für Randinfos (Stand, Messtage, Methode, Vorsicht): Maus = Drüberfahren, Handy = Antippen,
// zweites Tippen, Tippen daneben oder Esc schließt. Inhalt liegt per Portal über allem, an den Rand geklemmt.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export function Info({ children, label = "Mehr Infos", className = "" }: { children: ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open || !button.current) return;
    const place = () => {
      const r = button.current!.getBoundingClientRect();
      const width = Math.min(288, window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8));
      const up = r.bottom + 160 > window.innerHeight && r.top > 160;
      setPos({ left, top: up ? r.top - 6 : r.bottom + 6, up });
    };
    place();
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !button.current?.contains(e.target as Node) && !bubble.current?.contains(e.target as Node)) {
        setOpen(false); setPinned(false);
      }
    };
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (children == null || children === false || children === "") return null;
  return <>
    <button ref={button} type="button" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); const next = !(open && pinned); setPinned(next); setOpen(next); }}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setOpen(true); }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse" && !pinned) setOpen(false); }}
      className={`relative inline-grid h-4 w-4 shrink-0 place-items-center rounded-full border border-current align-middle text-[10px] font-semibold leading-none text-muted/70 transition-colors before:absolute before:-inset-2.5 before:content-[''] hover:text-accent ${open ? "text-accent" : ""} ${className}`}>
      i
    </button>
    {open && pos && createPortal(
      <div ref={bubble} id={id} role="status" style={{ left: pos.left, top: pos.top, width: Math.min(288, window.innerWidth - 16), transform: pos.up ? "translateY(-100%)" : undefined }}
        className="fixed z-[70] space-y-1 rounded-card border border-line bg-surface px-3 py-2 text-xs font-normal leading-relaxed text-muted shadow-[0_6px_24px_rgba(20,32,31,0.14)]">
        {children}
      </div>, document.body)}
  </>;
}
