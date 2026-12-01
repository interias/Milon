"use client";

import { useEffect, useState } from "react";
import { Big_Shoulders } from "next/font/google";
import { api, type YearReview } from "@/lib/api";
import { ApiError, Loading, PageTitle } from "@/components/ui";
import { YearReviewView } from "@/components/YearReview";

const shoulders = Big_Shoulders({ subsets: ["latin"], weight: ["700", "900"], variable: "--font-shoulders", adjustFontFallback: false });

export default function Jahr() {
  const [year, setYear] = useState<number | undefined>(undefined);
  const [data, setData] = useState<YearReview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api.yearReview(year).then((d) => alive && setData(d)).catch((e) => alive && setErr(String(e)));
    return () => { alive = false; };
  }, [year]);

  if (err) return <ApiError error={err} />;
  if (!data) return <Loading />;
  if (data.year === null) return <PageTitle title="Mein Jahr" sub="Noch keine Trainingsdaten. Nach dem ersten Training gibt es hier einen Rückblick." />;
  return <div className={`${shoulders.variable} jahr-fonts`}><YearReviewView data={data} onYear={setYear} /></div>;
}
