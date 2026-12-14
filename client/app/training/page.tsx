"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { lastTraining } from "@/lib/nav";
import { Loading } from "@/components/ui";

// /training hat keinen eigenen Inhalt: öffnet die zuletzt genutzte Sportart (Standard Laufen).
export default function TrainingPage() {
  const router = useRouter();
  useEffect(() => { router.replace(lastTraining()); }, [router]);
  return <Loading />;
}
