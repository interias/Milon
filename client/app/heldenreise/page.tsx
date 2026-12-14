"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cinzel } from "next/font/google";
import { api, type Achievements, type Hero, type HeroItem, type Weather } from "@/lib/api";
import { play } from "@/lib/hero-sound";
import { applyEquip, applyEquipBest, applyItems, applyOutfit, applyRemove, applyUnequip } from "@/lib/hero-gear";
import { HeroOutfits, OutfitSuggestion, type OutfitActions } from "@/components/HeroOutfits";
import { WelcomeBack, useLastVisit } from "@/components/HeroLife";
import { HeroEvent, HeroFestival, HeroTrainer } from "@/components/HeroEvents";
import { HeroDragonCard } from "@/components/HeroDragon";
import { PageTitle, Loading, ApiError } from "@/components/ui";
import { HeroTrophyHall, HeroBags, HeroCharacter, HeroHeader, HeroLinkContext, HeroLog, HeroLogTicker, HeroPurse, HeroRules, HeroVaultCard, Icon, LootReveal, type Gear } from "@/components/Hero";
import { HeroChronicle, LevelUpBanner } from "@/components/HeroVisuals";
import dynamic from "next/dynamic";

// Teile, die nur in einem Tab erscheinen, kommen als eigene Pakete (erst geladen, wenn gebraucht).
const HeroDuel = dynamic(() => import("@/components/HeroDuels").then((m) => m.HeroDuel));
const HeroMounts = dynamic(() => import("@/components/HeroDuels").then((m) => m.HeroMounts));
const HeroMythic = dynamic(() => import("@/components/HeroDuels").then((m) => m.HeroMythic));
const HeroSagaCard = dynamic(() => import("@/components/HeroDuels").then((m) => m.HeroSagaCard));
const HeroAuction = dynamic(() => import("@/components/HeroTrade").then((m) => m.HeroAuction));
const HeroPotions = dynamic(() => import("@/components/HeroTrade").then((m) => m.HeroPotions));
const HeroClimbCard = dynamic(() => import("@/components/HeroClimb").then((m) => m.HeroClimbCard));
const HeroDreamsCard = dynamic(() => import("@/components/HeroClimb").then((m) => m.HeroDreamsCard));
const HeroWorld = dynamic(() => import("@/components/HeroWorld").then((m) => m.HeroWorld));
const HeroQuestLog = dynamic(() => import("@/components/HeroTalents").then((m) => m.HeroQuestLog));
const HeroTalentTree = dynamic(() => import("@/components/HeroTalents").then((m) => m.HeroTalentTree));
const HeroDungeons = dynamic(() => import("@/components/HeroBosses").then((m) => m.HeroDungeons));
const HeroRaid = dynamic(() => import("@/components/HeroBosses").then((m) => m.HeroRaid));
const HeroReputation = dynamic(() => import("@/components/HeroSocial").then((m) => m.HeroReputation));
const HeroTitleChooser = dynamic(() => import("@/components/HeroSocial").then((m) => m.HeroTitleChooser));
const AchievementsGrid = dynamic(() => import("@/components/Achievements").then((m) => m.AchievementsGrid));
const AchievementsSummary = dynamic(() => import("@/components/Achievements").then((m) => m.AchievementsSummary));


const cinzel = Cinzel({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-cinzel" });

export default function Heldenreise() {
  const [hero, setHero] = useState<Hero | null>(null);
  const [ach, setAch] = useState<Achievements | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Ausrüsten wirkt sofort lokal; die Anfragen laufen der Reihe nach im Hintergrund.
  // Erst wenn die Warteschlange leer ist, gilt wieder der Server-Stand (ältere Antworten werden verworfen).
  const gearQueue = useRef<Promise<unknown>>(Promise.resolve());
  const gearPending = useRef(0);
  const [gearError, setGearError] = useState<string | null>(null);
  const load = useCallback(() => api.hero().then((h) => { if (gearPending.current === 0) setHero(h); }).catch((e) => setErr(String(e))), []);
  const changeGear = useCallback((local: (h: Hero) => Hero, send: () => Promise<unknown>,
                                   fx: () => void = () => play("equip"), failed = "Ausrüsten hat nicht geklappt") => {
    setHero((h) => (h ? local(h) : h));
    fx();
    setGearError(null);
    gearPending.current += 1;
    gearQueue.current = gearQueue.current
      .then(send)
      .catch(() => setGearError(`${failed} – der gespeicherte Stand ist wieder da.`))
      .finally(() => { gearPending.current -= 1; if (gearPending.current === 0) void load(); });
    return Promise.resolve();
  }, [load]);
  useEffect(() => {
    load();
    api.runAchievements().then(setAch).catch(() => {});
    api.weather(0, 0).then(setWeather).catch(() => {});
  }, [load]);
  const [weather, setWeather] = useState<Weather | null>(null);
  const visit = useLastVisit(hero);
  const [welcomeDone, setWelcomeDone] = useState(false);
  const [reveal, setReveal] = useState<HeroItem | null>(null);
  const claim = useCallback(async (week: string, slot: number) => {
    const { item } = await api.heroClaim(week, slot);
    setReveal(item);
    await load();
  }, [load]);
  // Gesehene Beute merken (localStorage); beim ersten Besuch gilt alles als gesehen.
  const [seen, setSeen] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!hero || seen) return;
    let ids: string[] | null = null;
    try { ids = JSON.parse(localStorage.getItem("milon.hero.seen") || "null"); } catch { /* leer */ }
    const initial = new Set(ids ?? hero.inventory.map((it) => it.id));
    try { localStorage.setItem("milon.hero.seen", JSON.stringify([...initial])); } catch { /* ohne Speicher */ }
    setSeen(initial);
  }, [hero, seen]);
  const markSeen = useCallback((id: string) => setSeen((prev) => {
    if (!prev || prev.has(id)) return prev;
    const next = new Set(prev).add(id);
    try { localStorage.setItem("milon.hero.seen", JSON.stringify([...next])); } catch { /* ohne Speicher */ }
    return next;
  }), []);
  const [dragging, setDragging] = useState<string | null>(null);
  const [titles, setTitles] = useState(false);
  const repairing = useCallback(async (send: () => Promise<unknown>) => {
    setGearError(null);
    try { await send(); play("equip"); } catch (e) { setGearError(e instanceof Error ? e.message : "Reparieren hat nicht geklappt."); }
    await load();
  }, [load]);
  const gear = useMemo<Gear>(() => ({
    equipment: hero?.equipment ?? {},
    equip: (itemId) => changeGear((h) => applyEquip(h, itemId), () => api.heroEquip(itemId)),
    unequip: (slot) => changeGear((h) => applyUnequip(h, slot), () => api.heroUnequip(slot)),
    equipBest: () => changeGear(applyEquipBest, () => api.heroEquipBest()),
    disenchant: (itemId) => changeGear((h) => applyRemove(h, itemId, "disenchant"), () => api.heroDisenchant(itemId),
                                       () => play("chest"), "Entzaubern hat nicht geklappt"),
    upgrade: async (itemId) => { await api.heroUpgrade(itemId); play("loot", "lila"); await load(); },
    sell: (itemId) => changeGear((h) => applyRemove(h, itemId, "sell"), () => api.heroSell(itemId),
                                 () => play("loot", "weiss"), "Verkaufen hat nicht geklappt"),
    archive: async (itemId) => { await api.heroArchive(itemId); play("chest"); await load(); },
    repair: async (itemId) => { await repairing(() => api.heroRepair(itemId)); },
    repairAll: async () => { await repairing(() => api.heroRepairAll()); },
    unarchive: async (itemId) => { await api.heroUnarchive(itemId); play("equip"); await load(); },
    dust: hero?.dust ?? 0,
    dragging, setDragging,
    isNew: (id) => !!seen && !seen.has(id),
    markSeen,
  }), [hero, load, changeGear, repairing, dragging, seen, markSeen]);

  const outfitAct = useMemo<OutfitActions>(() => ({
    wear: (o) => { void changeGear((h) => applyOutfit(h, o.slots), () => api.heroOutfitWear(o.id)); },
    wearItems: (ids) => { void changeGear((h) => applyItems(h, ids), () => ids.reduce<Promise<unknown>>((p, id) => p.then(() => api.heroEquip(id)), Promise.resolve())); },
    save: async (name, season) => { await api.heroOutfitSave(name, season); await load(); },
    update: async (id, body) => { await api.heroOutfitUpdate(id, body); await load(); },
    remove: async (id) => { await api.heroOutfitDelete(id); await load(); },
  }), [changeGear, load]);

  // Tabs: aktiver Tab steht im Hash (#erfolge usw.), damit Links direkt hinführen.
  const [tab, setTab] = useState<TabKey>("charakter");
  const [jump, setJump] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      const raw = window.location.hash.slice(1);
      if (JUMPS.some(([id]) => id === raw)) { setTab("abenteuer"); setJump(raw); return; }  // z. B. #ab-drache
      const h = (raw === "erfolge" ? "sammlung" : raw) as TabKey;  // alter Link der Laufen-Seite
      if (TABS.some((t) => t.key === h)) setTab(h);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const choose = (key: TabKey) => {
    setTab(key);
    play("click");
    history.replaceState(null, "", `#${key}`);
    // Auf dem Handy beginnt der neue Tab direkt unter der (klebenden) Tab-Leiste.
    const bar = document.querySelector<HTMLElement>("[role=tablist]");
    if (bar && window.innerWidth < 640) {
      const top = bar.getBoundingClientRect().top + window.scrollY - 68;
      if (window.scrollY > top) window.scrollTo({ top });
    }
  };

  const buyThing = useCallback(async (kind: "listing" | "potion", ref: string) => {
    await api.heroBuy(kind, ref);
    play("loot", "lila");
    await load();
  }, [load]);

  const links = useMemo(() => ({
    items: new Map((hero?.inventory ?? []).map((it) => [it.id, it] as const)),
    achievements: new Map((ach?.achievements ?? []).map((a) => [a.name, a] as const)),
  }), [hero, ach]);

  const hints: Partial<Record<TabKey, string>> = {};
  if (hero) {
    if (hero.vault.veteran || hero.vault.claimable.length || (hero.daily?.today && !hero.daily.today.done)) hints.abenteuer = "!";
    const upgrade = hero.inventory.some((it) => !it.equipped && it.ilvl > (hero.equipment[it.slot]?.ilvl ?? 0));
    if (upgrade || hero.inventory.some((it) => !it.equipped && gear.isNew(it.id))) hints.charakter = "▲";
    if (hero.talents.some((r) => r.unlocked && r.options.length && !r.chosen)) hints.talente = "•";
  }

  return (
    <HeroLinkContext.Provider value={links}>
    <div className={`wow ${cinzel.variable}`}>
      <div className="hidden sm:block"><PageTitle title="Heldenreise" sub="Dein Training als Rollenspiel – Klasse, Stufe, Beute und Erfolge aus echten Daten" /></div>
      <h1 className="mb-3 font-display text-xl font-bold sm:hidden" style={{ color: "#ffd100" }}>Heldenreise</h1>
      {err ? <ApiError error={err} /> : !hero ? <Loading /> : (
        <div className="space-y-4">
          <HeroHeader data={hero} onSpec={async (spec) => { await api.heroSpec(spec); await load(); }} onClass={async (cls) => { await api.heroClass(cls); await load(); }} onTitle={() => setTitles(true)} fromXp={visit?.fromXp} />
          {visit && !welcomeDone && <WelcomeBack news={visit.news} gained={visit.gained} onClose={() => setWelcomeDone(true)} />}
          {titles && <HeroTitleChooser data={hero} onChoose={async (key) => { await api.heroTitle(key); await load(); }} onClose={() => setTitles(false)} />}
          <LevelUpBanner level={hero.hero.level} title={hero.hero.title} />
          {reveal && <LootReveal item={reveal} onClose={() => setReveal(null)} />}
          <HeroLogTicker data={hero} onOpen={() => choose("log")} />
          <OutfitSuggestion data={hero} act={outfitAct} />
          {gearError && <p role="alert" className="rounded-card border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">{gearError}</p>}
          <div>
            <div className="min-w-0">
              <div role="tablist" aria-label="Bereiche der Heldenreise"
                   className="wow-tabs sticky top-[61px] z-20 -mx-1 mb-4 grid grid-cols-7 gap-0.5 px-1 pt-2 sm:static sm:mx-0 sm:flex sm:w-0 sm:min-w-full sm:overflow-x-auto sm:overflow-y-hidden sm:px-0 sm:pr-2">
                {TABS.map((t) => (
                  <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} id={`tab-${t.key}`}
                          aria-controls={`panel-${t.key}`} onClick={() => choose(t.key)}
                          className={`wow-tab shrink-0 ${tab === t.key ? "wow-tab-active" : ""}`}>
                    <span className="sm:hidden"><Icon size={18}>{TAB_ICON[t.key]}</Icon></span>
                    <span className="sm:hidden">{t.short}</span>
                    <span className="hidden sm:inline">{t.label}</span>
                    {hints[t.key] && <span className="wow-tab-hint" aria-label="Neues">{hints[t.key]}</span>}
                  </button>
                ))}
              </div>
              <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} key={tab} className="@container ach-fade space-y-4">
                {tab === "charakter" && <>
                  <HeroOutfits data={hero} act={outfitAct} />
                  <HeroCharacter data={hero} gear={gear} weather={weather} />
                  <HeroBags items={hero.inventory} gear={gear} data={hero} />
                </>}
                {tab === "abenteuer" && <Adventure hero={hero} claim={claim} load={load} jump={jump} onJumped={() => setJump(null)} />}
                {tab === "talente" && <HeroTalentTree data={hero} onChoose={async (row, choice) => { await api.heroTalent(row, choice); await load(); }} />}
                {tab === "handel" && <>
                  <HeroAuction data={hero} gear={gear} onBuy={buyThing} />
                  <div className="grid items-start gap-4 @3xl:grid-cols-2 [&>*]:min-w-0">
                    <HeroPotions data={hero} onBuy={buyThing} onDrink={async (key) => { await api.heroDrink(key); play("quest"); await load(); }} />
                    <HeroPurse data={hero} gear={gear} />
                  </div>
                </>}
                {tab === "chronik" && <>
                  <HeroSagaCard />
                  <HeroChronicle data={hero} />
                  <div className="grid items-start gap-4 @3xl:grid-cols-2 [&>*]:min-w-0">
                    <HeroReputation data={hero} />
                    <HeroRules data={hero} />
                  </div>
                </>}
                {tab === "sammlung" && <>
                  <HeroTrophyHall data={hero} gear={gear} />
                  <HeroMounts data={hero} onChoose={async (key) => { await api.heroMount(key); play("equip"); await load(); }} />
                  <HeroDreamsCard data={hero} />
                  <HeroMythic data={hero} />
                  {ach ? <><AchievementsSummary data={ach} showLevel={false} /><AchievementsGrid data={ach} collapsible /></> : <Loading />}
                </>}
                {tab === "log" && <HeroLog data={hero} listClass="max-h-[70vh]" />}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
    </HeroLinkContext.Provider>
  );
}

// Abenteuer: drei Unterreiter; nur der gewählte wird eingehängt (Code und Karte laden erst beim Öffnen).
type Section = "heute" | "kaempfe" | "welt";
const SECTIONS: { key: Section; label: string }[] = [
  { key: "heute", label: "Heute & Woche" }, { key: "kaempfe", label: "Kämpfe" }, { key: "welt", label: "Welt" }];
const JUMPS: [string, string, Section][] = [["ab-gorm", "Gorm", "heute"], ["ab-event", "Event", "heute"], ["ab-truhe", "Truhe", "heute"],
  ["ab-auftraege", "Aufträge", "heute"], ["ab-drache", "Drache", "kaempfe"], ["ab-bosse", "Bosse", "kaempfe"], ["ab-instanzen", "Instanzen", "kaempfe"],
  ["ab-duell", "Duell", "kaempfe"], ["ab-gipfel", "Gipfel", "kaempfe"], ["ab-karte", "Karte", "welt"]];
const SECTION_KEY = "milon.hero.adventure";

function Adventure({ hero, claim, load, jump, onJumped }: { hero: Hero; claim: (week: string, slot: number) => Promise<void>; load: () => Promise<unknown>;
                                                         jump: string | null; onJumped: () => void }) {
  const [section, setSection] = useState<Section>("heute");
  useEffect(() => {
    const saved = localStorage.getItem(SECTION_KEY) as Section | null;
    if (saved && SECTIONS.some((s) => s.key === saved)) setSection(saved);
  }, []);
  const open = (s: Section) => { setSection(s); try { localStorage.setItem(SECTION_KEY, s); } catch { /* ohne Speicher */ } };
  // Sprung: erst den Unterreiter öffnen, dann hinscrollen, sobald der Abschnitt eingehängt ist.
  useEffect(() => {
    if (!jump) return;
    const target = JUMPS.find(([id]) => id === jump);
    if (!target) return;
    setSection(target[2]);
    let tries = 0, timer = 0;
    const seek = () => {
      const el = document.getElementById(jump);
      if (el) { window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 128 }); onJumped(); }
      else if (++tries < 25) timer = window.setTimeout(seek, 150);
      else onJumped();
    };
    timer = window.setTimeout(seek, 50);
    return () => window.clearTimeout(timer);
  }, [jump, onJumped]);
  const hint: Partial<Record<Section, string>> = {};
  if (hero.vault.veteran || hero.vault.claimable.length || (hero.daily?.today && !hero.daily.today.done)) hint.heute = "!";
  const jumps = JUMPS.filter(([id]) => id !== "ab-drache" || hero.dragon);
  return <>
    <div role="tablist" aria-label="Abenteuer-Bereiche" className="flex gap-1.5">
      {SECTIONS.map((s) => {
        const on = section === s.key;
        return <button key={s.key} type="button" role="tab" aria-selected={on} onClick={() => { open(s.key); play("click"); }}
                       className="relative flex-1 rounded-md border px-2 py-1.5 font-display text-xs font-bold sm:flex-none sm:px-4"
                       style={on ? { borderColor: "#ffd100", color: "#ffd100", background: "rgba(255,209,0,.08)" }
                                 : { borderColor: "var(--color-wow-edge)", color: "var(--color-wow-muted)", background: "rgba(0,0,0,.3)" }}>
          {s.label}{hint[s.key] && <span className="wow-tab-hint" aria-label="Neues">{hint[s.key]}</span>}
        </button>;
      })}
    </div>
    <nav aria-label="Abschnitte" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:hidden">
      {jumps.map(([id, label, sec]) => (
        <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); if (sec !== section) open(sec); window.setTimeout(() => {
             const el = document.getElementById(id);
             if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 128 });
           }, sec !== section ? 120 : 0); }}
           className="shrink-0 rounded-full border px-2.5 py-1 text-[11px]"
           style={sec === section ? { borderColor: "var(--color-wow-edge)", color: "var(--color-wow-muted)", background: "rgba(0,0,0,.3)" }
                                  : { borderColor: "var(--color-wow-edge-dim)", color: "var(--color-wow-gray)", background: "transparent" }}>{label}</a>
      ))}
    </nav>
    {section === "heute" && <>
      <div className="grid items-start gap-4 @3xl:grid-cols-2 [&>*]:min-w-0 [&>*]:scroll-mt-32">
        <div id="ab-truhe"><HeroVaultCard data={hero} onClaim={claim} /></div>
        <div id="ab-auftraege"><HeroQuestLog data={hero} /></div>
      </div>
      <div className="grid items-start gap-4 @3xl:grid-cols-2 [&>*]:min-w-0 [&>*]:scroll-mt-32">
        <div id="ab-gorm"><HeroTrainer data={hero} /></div>
        <div id="ab-event" className="space-y-4"><HeroFestival data={hero} /><HeroEvent data={hero} /></div>
      </div>
    </>}
    {section === "kaempfe" && <>
      {hero.dragon && <div id="ab-drache" className="scroll-mt-32"><HeroDragonCard data={hero} /></div>}
      <div className="grid items-start gap-4 @3xl:grid-cols-2 [&>*]:min-w-0 [&>*]:scroll-mt-32">
        <div id="ab-bosse"><HeroRaid data={hero} /></div>
        <div id="ab-instanzen"><HeroDungeons data={hero} /></div>
      </div>
      <div className="grid items-start gap-4 @3xl:grid-cols-2 [&>*]:min-w-0 [&>*]:scroll-mt-32">
        <div id="ab-duell"><HeroDuel data={hero} /></div>
        <div id="ab-gipfel"><HeroClimbCard data={hero} /></div>
      </div>
    </>}
    {section === "welt" && <div id="ab-karte" className="scroll-mt-32"><HeroWorld data={hero} onChanged={() => { void load(); }} /></div>}
  </>;
}
type TabKey = "charakter" | "abenteuer" | "talente" | "handel" | "chronik" | "sammlung" | "log";
const TABS: { key: TabKey; label: string; short: string }[] = [
  { key: "charakter", label: "Charakter", short: "Held" },
  { key: "abenteuer", label: "Abenteuer", short: "Reise" },
  { key: "talente", label: "Talente", short: "Talente" },
  { key: "handel", label: "Handel", short: "Handel" },
  { key: "chronik", label: "Chronik", short: "Saga" },
  { key: "sammlung", label: "Sammlung", short: "Erfolge" },
  { key: "log", label: "Log", short: "Log" },
];
const TAB_ICON: Record<TabKey, React.ReactNode> = {
  charakter: <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />,
  abenteuer: <><circle cx="12" cy="12" r="10" /><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12z" /></>,
  talente: <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" />,
  handel: <><circle cx="8" cy="8" r="6" /><path d="M18.09 10.37A6 6 0 1 1 10.34 18" /><path d="M7 6h1v4" /><path d="m16.71 13.88.7.71-2.82 2.82" /></>,
  chronik: <><path d="M15 12h-5" /><path d="M15 8h-5" /><path d="M19 17V5a2 2 0 0 0-2-2H4" /><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" /></>,
  log: <><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4" /><path d="m3 15 2 2 4-4" /></>,
  sammlung: <><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></>,
};
