"use server";

import { getDocumentsDB } from "./documents/db";
import { getFilmDb } from "./filmlog/store";
import { FundingStore } from "./funding/store";
import { dbQuery } from "./ledger/db";
import { getRemindersDB } from "./reminders/store";
import { plansDB } from "./plans";
import { periodLabel, planHref, type Range } from "./plan-period";
import { loadCatalog } from "./tools";
import { getTravelDB } from "./travel/db";
import { getDB } from "@/modules/stocks/store";

export type RecordMatch = { title: string; href: string; module: string };
type Row = { id: number; title: string };

// Only return short display names. Account balances, document numbers, CDKs and notes stay in their modules.
export async function searchRecords(input: string) {
  const results: RecordMatch[] = [];
  const unavailable: string[] = [];
  const keyword = typeof input === "string" ? input.trim().toLowerCase().slice(0, 80) : "";
  if (!keyword) return { results, unavailable };
  const { tools } = loadCatalog();
  const collect = async (id: string, read: () => Array<Omit<RecordMatch, "module">> | Promise<Array<Omit<RecordMatch, "module">>>) => {
    const tool = tools.find(t => t.id === id && t.lifecycle === "active" && t.integration === "path");
    if (!tool) return;
    try {
      for (const row of (await read()).slice(0, 6)) {
        results.push({ ...row, title: row.title.split("\n")[0].slice(0, 42), module: tool.name });
      }
    } catch { unavailable.push(tool.name); }
  };
  await collect("documents", () => (getDocumentsDB().prepare(`SELECT id,title FROM documents
    WHERE instr(lower(title), ?) ORDER BY id DESC LIMIT 6`).all(keyword) as Row[])
    .map(r => ({ title: r.title, href: `/documents?focus=${r.id}` })));
  await collect("travel", () => (getTravelDB().prepare(`SELECT id,title FROM trips WHERE instr(lower(title), ?)
    OR EXISTS (SELECT 1 FROM places WHERE trip_id=trips.id AND instr(lower(name), ?)) ORDER BY updated_at DESC LIMIT 6`).all(keyword, keyword) as Row[])
    .map(r => ({ title: r.title, href: `/travel/${r.id}` })));
  await collect("reminders", () => (getRemindersDB().prepare(`SELECT id,substr(text,1,42) AS title FROM reminders
    WHERE instr(lower(text), ?) ORDER BY id DESC LIMIT 6`).all(keyword) as Row[])
    .map(r => ({ title: r.title || `提醒 #${r.id}`, href: `/reminders#reminder-${r.id}` })));
  await collect("plans", () => (plansDB().prepare(`SELECT id,period,start_date AS start,end_date AS "end",title FROM plans
    WHERE instr(lower(title), ?) ORDER BY start_date DESC,id DESC LIMIT 6`).all(keyword) as (Row & Range)[])
    .map(r => ({ title: `${r.title} · ${periodLabel(r)}`, href: planHref(r.period, r.start, r.id) })));
  await collect("filmlog", () => (getFilmDb().prepare(`SELECT id,trim(brand || ' ' || film) AS title FROM film_rolls
    WHERE instr(lower(brand || ' ' || film || ' ' || camera || ' ' || lab), ?) ORDER BY id DESC LIMIT 6`).all(keyword) as Row[])
    .map(r => ({ title: r.title, href: `/filmlog#roll-${r.id}` })));
  await collect("tickersentry", () => (getDB().prepare(`SELECT id,symbol AS title FROM stocks
    WHERE instr(lower(symbol), ?) OR instr(lower(note), ?) ORDER BY symbol LIMIT 6`).all(keyword, keyword) as Row[])
    .map(r => ({ title: r.title, href: `/stocks/${r.id}` })));
  await collect("funding", () => {
    const store = new FundingStore();
    const accounts = store.list("accounts");
    const names = new Map(accounts.map(a => [a.id, a.name]));
    const matches = accounts.filter(a => a.name.toLowerCase().includes(keyword)).slice(0, 2)
      .map(a => ({ title: a.name, href: `/funding?tab=transfers&account=${encodeURIComponent(a.id)}` }));
    for (const t of store.list("transfers")) {
      const path = [names.get(t.fromAccountId || ""), names.get(t.toAccountId || "")].filter(Boolean).join(" → ");
      const title = `${path} · ${t.kind === 'broker' ? '入金' : '转账'} ${t.number || ''}`;
      if (title.toLowerCase().includes(keyword)) matches.push({ title, href: `/funding?tab=transfers&focus=${encodeURIComponent(t.id)}` });
      if (matches.length >= 6) break;
    }
    return matches;
  });
  await collect("cdk-ledger", async () => {
    const { rows } = await dbQuery<{ id: string; title: string }>(`SELECT e.id,
      coalesce(p.name,'台账记录') || ' · ' || coalesce(sp.name,'') || ' ' || substr(e.occurred_at,1,10) AS title
      FROM events e LEFT JOIN packages p ON p.code=e.package_code LEFT JOIN sales_platforms sp ON sp.code=e.platform_code
      WHERE instr(lower(coalesce(p.name,'') || ' ' || coalesce(sp.name,'') || ' ' || coalesce(e.record_ref,'')), $1)
      ORDER BY e.occurred_at DESC LIMIT 6`, [keyword]);
    return rows.map(r => ({ title: r.title, href: `/events/${encodeURIComponent(r.id)}` }));
  });
  return { results, unavailable };
}
