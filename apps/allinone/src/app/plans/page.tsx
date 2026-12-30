import { businessDate } from "@/lib/funding/dates";
import { isDate, isPeriod, periodRange } from "@/lib/plan-period";
import { listPlans } from "@/lib/plans";
import { Plans } from "./plans";
import "./plans.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "计划 · AllInOne" };

export default async function PlansPage({ searchParams }: {
  searchParams: Promise<{ period?: string; date?: string; year?: string; view?: string }>;
}) {
  const { period, date, year, view } = await searchParams;
  const now = Date.now();
  const today = businessDate(new Date(now).toISOString());
  const legacy = typeof year === "string" && /^[1-9]\d{3}$/.test(year);
  const range = isPeriod(period) ? periodRange(period, isDate(date) ? date : today)
    : legacy ? periodRange("year", `${year}-01-01`) : null;
  const filter = view === "open" || view === "overdue" || view === "done" || view === "minimum" || view === "upcoming" ? view : "all";
  return <Plans key={`${range?.period}-${range?.start}-${filter}`} range={range} now={now} today={today}
    plans={listPlans(range, today)} view={filter} />;
}
