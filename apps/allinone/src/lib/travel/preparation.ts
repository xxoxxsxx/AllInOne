import type { Place } from "./db";

export const bookingTypes = ["机票", "酒店", "车票"] as const;
export type Preparation = {
  bookings: Record<typeof bookingTypes[number], string>;
  packing: { name: string; packed: boolean }[];
  budget: string;
  expenses: { name: string; amount: string }[];
};

export function emptyPreparation(): Preparation {
  return { bookings: { 机票: "", 酒店: "", 车票: "" }, packing: [], budget: "", expenses: [] };
}

export function spending(plan: Preparation) {
  const cents = plan.expenses.reduce((sum, item) => sum + Math.round(Number(item.amount) * 100), 0);
  const balance = Math.round(Number(plan.budget) * 100) - cents;
  const actual = `实际花费 ¥${(cents / 100).toFixed(2)}`;
  return plan.budget ? `预算 ¥${plan.budget} · ${actual} · ${balance < 0 ? "超支" : "剩余"} ¥${(Math.abs(balance) / 100).toFixed(2)}` : actual;
}

export const estimateNote = "按直线距离和车速 30 km/h 本地估算，不联网，未计绕行与路况。";

export function estimate(a: Place, b: Place): string {
  if (a.lat === null || a.lng === null || b.lat === null || b.lng === null) return "缺少坐标，无法估算";
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  const km = 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  const distance = km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
  return `直线 ${distance} · 预计 ${Math.ceil(km * 60 / 30)} 分钟`;
}
