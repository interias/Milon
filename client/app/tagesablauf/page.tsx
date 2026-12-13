"use client";

import { PageTitle } from "@/components/ui";
import { DayPlanEditor, DayPlanHistory, TodayPlan } from "@/components/DayPlan";

export default function TagesablaufPage() {
  return <div>
    <PageTitle title="Tagesablauf" sub="Dein Werktag als Plan — und was die Uhr davon gesehen hat." />
    <TodayPlan onPage />
    <DayPlanHistory />
    <DayPlanEditor />
  </div>;
}
