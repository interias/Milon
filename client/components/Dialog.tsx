"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/** Allgemeiner Dialog (Desktop mittig, Handy als Blatt von unten). Esc und „Schließen“ schließen ihn. */
export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current!;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = "hidden";
    return () => { element.close(); document.body.style.overflow = overflow; previous?.focus(); };
  }, []);
  return <dialog ref={dialog} aria-labelledby={titleId} onKeyDown={(event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }} onCancel={(event) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.target === event.currentTarget) onClose();
  }}
    className={`fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] ${wide ? "max-w-6xl" : "max-w-3xl"} overflow-y-auto rounded-card border border-line bg-surface p-4 text-ink shadow-xl backdrop:bg-black/35 max-sm:mb-0 max-sm:max-h-[90dvh] max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none sm:p-6`}>
    <div className="mb-4 flex items-center justify-between gap-4">
      <h2 id={titleId} className="text-base font-semibold">{title}</h2>
      <button type="button" autoFocus onClick={onClose} className="btn btn-secondary btn-sm">Schließen</button>
    </div>
    {children}
  </dialog>;
}
