/** Ruft `fn` sofort und danach alle `ms` auf — aber nur, solange die Seite sichtbar ist.
 *  Wird sie wieder sichtbar, läuft `fn` gleich einmal. Liefert die Aufräumfunktion für `useEffect`. */
export function pollVisible(fn: () => void, ms: number): () => void {
  fn();
  const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
  const timer = setInterval(() => { if (visible()) fn(); }, ms);
  const onVisible = () => { if (visible()) fn(); };
  document.addEventListener("visibilitychange", onVisible);
  return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
}
