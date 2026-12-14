"use client";

import { PageTitle, Disclosure } from "@/components/ui";
import { DayPlanEditor, DayPlanHistory, TodayPlan } from "@/components/DayPlan";

export default function TagesablaufPage() {
  return <div>
    <PageTitle title="Mein Tag" sub="Dein Werktag als Plan — und was die Uhr davon gesehen hat." />
    <TodayPlan onPage />
    <DayPlanHistory />
    <Disclosure className="mt-4" title="Vorlagen bearbeiten" hint="Blöcke je Tagesart"><DayPlanEditor /></Disclosure>
  </div>;
}
