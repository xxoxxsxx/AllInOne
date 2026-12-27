import { HomeView } from "@/components/home-view";
import "./home.css";
import { loadCatalog } from "@/lib/tools";
import { homeQueue } from "@/lib/home-queue";
import { collectHomeModuleStats } from "@/lib/home-stats";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { tools, error } = loadCatalog();
  const enabled = tools.filter(t => t.visible && t.lifecycle === "active").map(t => t.id);
  const [queue, stats] = await Promise.all([
    homeQueue(enabled),
    collectHomeModuleStats({
      cdkLedger: enabled.includes("cdk-ledger"),
      reminders: false, // 今日待办由 homeQueue 直接列出，避免重复读取计划。
      stocks: enabled.includes("tickersentry"),
    }),
  ]);
  return <HomeView tools={tools} loadError={error} queue={queue} stats={stats} />;
}
