"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckIn, CHECKINS_CHANGED, recentCheckins } from "@/components/CheckIn";
import { YesterdayCheck } from "@/components/YesterdayCheck";
import { Dialog } from "@/components/Dialog";

type Open = { checkin: boolean; yesterday: boolean };

/**
 * Offene Tagesaufgaben als Chips (Übersicht): Check-in und Rückblick auf gestern öffnen je einen Dialog
 * und verschwinden, sobald erledigt. Das Wiegen bleibt eine eigene Karte, weil die gemerkte Waage
 * dort ohne Tippen in Bereitschaft geht.
 */
export function TodayTasks() {
  const [open, setOpen] = useState<Open | null>(null);
  const [dialog, setDialog] = useState<keyof Open | null>(null);
  const check = useCallback(() => {
    recentCheckins().then((data) => {
      const entries = data.entries as unknown as { day: string; hunger?: number | null; extra_food?: number | null }[];
      const yesterday = new Date(Date.parse(`${data.today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      const y = entries.find((e) => e.day === yesterday);
      const next = { checkin: !entries.some((e) => e.day === data.today), yesterday: !(y?.hunger != null && y?.extra_food != null) };
      setOpen(next);
      setDialog((d) => d && !next[d] ? null : d);  // erledigt → Dialog schließt
    }).catch(() => setOpen(null));
  }, []);
  useEffect(() => {
    check();
    window.addEventListener(CHECKINS_CHANGED, check);
    return () => window.removeEventListener(CHECKINS_CHANGED, check);
  }, [check]);
  if (!open || (!open.checkin && !open.yesterday)) return null;
  const chip = "min-h-11 rounded-full border border-accent/30 bg-accent/5 px-4 py-2 text-sm font-semibold text-accent hover:border-accent";
  return <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Offene Tagesaufgaben">
    {open.checkin && <button type="button" className={chip} onClick={() => setDialog("checkin")}>☺ Check-in</button>}
    {open.yesterday && <button type="button" className={chip} onClick={() => setDialog("yesterday")}>↺ Wie war gestern?</button>}
    {dialog === "checkin" && <Dialog title="Check-in" onClose={() => setDialog(null)}><CheckIn hideWhenDone className="" /></Dialog>}
    {dialog === "yesterday" && <Dialog title="Wie war gestern?" onClose={() => setDialog(null)}><YesterdayCheck /></Dialog>}
  </div>;
}
