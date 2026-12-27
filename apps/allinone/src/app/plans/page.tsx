import { businessDate } from "@/lib/funding/dates";
import { listPlans } from "@/lib/plans";
import { Plans } from "./plans";
import "./plans.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "年度计划 · AllInOne" };

export default async function PlansPage({ searchParams }: {
  searchParams: Promise<{ year?: string; view?: string }>;
}) {
  const { year: query, view } = await searchParams;
  const today = businessDate();
  const year = typeof query === "string" && /^[1-9]\d{3}$/.test(query) ? Number(query) : Number(today.slice(0, 4));
  const filter = view === "open" || view === "overdue" || view === "done" ? view : "all";
  return <Plans key={`${year}-${filter}`} year={year} today={today} plans={listPlans(year)} view={filter} />;
}
