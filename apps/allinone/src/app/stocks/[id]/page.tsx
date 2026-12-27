import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import {
  alertLimit,
  expectedReturn,
  getDB,
  getStock,
  listNotifications,
  reviewPrices,
  listStockQuotes,
  listStocks,
  setReturns,
  targetGap,
} from "@/modules/stocks/store";
import { levelUsage, timezoneValue } from "@/modules/stocks/windows";
import { displayClock } from "@/modules/stocks/tz";
import { flashText, money, statusText } from "../display";
import { levelActionAction, levelAddAction, levelUpdateAction, stockDeleteAction, stockUpdateAction } from "../actions";
import { ActionFlash } from "@/components/action-toast";
import { StockDialog } from "../stocks-client";

export const dynamic = "force-dynamic";

// 原版 web.go stockPage：Title 为股票代码。
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const numericID = Number(id);
  const stock =
    Number.isInteger(numericID) && numericID > 0 ? getStock(getDB(), numericID) : null;
  return { title: `${stock ? stock.Symbol : "股票详情"} · TickerSentry` };
}

// side-picker 子模板（templates/stock.html）。
function SidePicker({ side }: { side: string }) {
  return (
    <fieldset className="side-picker">
      <legend>提醒方向</legend>
      <label className="side-option buy-option">
        <input type="radio" name="side" value="buy" defaultChecked={side === "buy"} required />
        <span>
          <strong>↓ 买入提醒</strong>
          <small>价格 ≤ 目标价</small>
        </span>
      </label>
      <label className="side-option sell-option">
        <input type="radio" name="side" value="sell" defaultChecked={side === "sell"} required />
        <span>
          <strong>↑ 卖出提醒</strong>
          <small>价格 ≥ 目标价</small>
        </span>
      </label>
      <label className="side-option review-option">
        <input type="radio" name="side" value="review" defaultChecked={side === "review"} required />
        <span>
          <strong>↓ 重新评估</strong>
          <small>价格 ≤ 目标价</small>
        </span>
      </label>
    </fieldset>
  );
}

function triggerLevels(raw: string) {
  try {
    const levels: { side: string; target: string }[] = JSON.parse(raw);
    return levels.map(l => `${l.side === 'sell' ? '卖出 ≥' : l.side === 'review' ? '重新评估 ≤' : '买入 ≤'} ${money(l.target)}`).join(' · ') || '档位快照缺失';
  } catch {
    return '档位快照无法读取';
  }
}

function CooldownField({ minutes = 0 }: { minutes?: number }) {
  return <label>冷却（分钟）<input type="number" name="cooldown" inputMode="numeric" min={0} max={10080} defaultValue={minutes || ''} placeholder="留空或 0 不冷却" /></label>;
}

// DOM 结构对应 templates/stock.html（含 stock-dialog）。
export default async function StockPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ flash?: string; error?: string; edit?: string; updated?: string; notice?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const db = getDB();
  const tz = timezoneValue(db);
  const numericID = Number(id);
  if (!Number.isInteger(numericID) || numericID <= 0) notFound();
  const base = getStock(db, numericID);
  if (!base) notFound();
  // 报价信息取自最近一次成功结果（web.go stockPage 从 listStocks 复制）。
  const all = listStocks(db);
  const info = all.find((s) => s.ID === numericID);
  const stock = { ...base };
  stock.LastPrice = info?.LastPrice ?? "";
  stock.Open = info?.Open ?? "";
  stock.PrevClose = info?.PrevClose ?? "";
  stock.DayChange = info?.DayChange ?? "";
  stock.DayPercent = info?.DayPercent ?? "";
  stock.DayClass = info?.DayClass ?? "";
  stock.LastAt = info?.LastAt ?? "";
  stock.LastSource = info?.LastSource ?? "";
  stock.LastStatus = info?.LastStatus ?? "";
  stock.LastError = info?.LastError ?? "";
  const { levels, window: activeWin } = levelUsage(db, numericID, stock.Symbol, new Date(), tz);
  const buyLevels = levels.filter((l) => l.Side === "buy");
  const sellLevels = levels.filter((l) => l.Side === "sell");
  stock.BuyLevels = buyLevels;
  stock.SellLevels = sellLevels;
  setReturns(stock);
  for (const l of levels) {
    if (l.Side === "sell") l.Profit = expectedReturn(stock.BuyBasis, l.Target);
    l.Gap = targetGap(l.Side, l.Target, stock.LastPrice);
    // 详情页时段未激活时也展示上限继承提示（Go 版仅激活时显示 Used/Limit）。
    if (!l.WindowActive) {
      l.Limit = alertLimit(l, activeWin);
    }
  }
  const notifications = listNotifications(db, stock.Symbol).map(n => ({ ...n, review: reviewPrices(db, n) }));
  const quotes = listStockQuotes(db, stock.Symbol);
  const editID = sp.edit ? Number(sp.edit) : 0;
  const updatedID = sp.updated ? Number(sp.updated) : 0;

  return (
    <div>
      <ActionFlash className="info-strip" text={sp.error ?? flashText(sp.flash ?? "")} tone={sp.error ? "error" : "success"} receipt={sp.notice} />

      <div className="stock-add-shortcut">
        <button className="primary add-stock-button" type="button" data-add-stock="true">
          ＋ 添加下一只股票
        </button>
      </div>

      <div className="page-head ui-heading">
        <div>
          <Link className="back-link" href="/stocks">
            ← 返回监控概览
          </Link>
          <h1>{stock.Symbol}</h1>
          <p className="ui-subtitle">{stock.Note ? stock.Note : "管理价格档位、查询记录与提醒状态。"}</p>
        </div>
        <span className={`status-pill${stock.Enabled ? "" : " is-off"}`}>{stock.Enabled ? "监控中" : "已暂停"}</span>
      </div>

      <nav className="stock-actions" aria-label="股票操作">
        <a className="primary-link" href="#add-level">
          添加提醒价格
        </a>
        <a href="#triggers">触价复盘</a>
        <a href="#stock-settings">修改股票</a>
        <a href="#delete-stock">删除股票</a>
      </nav>

      <section className="card stock-summary">
        <div className="summary-quote">
          <span className="summary-label">最近有效价格</span>
          <strong>{stock.LastPrice ? <>{money(stock.LastPrice)} <small>USD</small></> : "—"}</strong>
          <span className={`day-move ${stock.DayClass}`}>
            较昨收 {stock.DayPercent ? <>{stock.DayPercent} · {stock.DayChange} USD</> : "—"}
          </span>
          <div className="session-prices">
            <div className="session-price">
              <span>
                今开 <small>USD</small>
              </span>
              <b>{stock.Open ? money(stock.Open) : "—"}</b>
            </div>
            <div className="session-price">
              <span>
                昨收 <small>USD</small>
              </span>
              <b>{stock.PrevClose ? money(stock.PrevClose) : "—"}</b>
            </div>
          </div>
          <span className="muted">
            {stock.LastPrice ? (
              <>
                {displayClock(new Date(stock.LastAt), tz)} · {stock.LastSource}
              </>
            ) : (
              "尚无有效报价"
            )}
          </span>
        </div>
        <div className="summary-status">
          <span className="summary-label">最近查询</span>
          <strong>{stock.LastStatus ? statusText(stock.LastStatus) : "暂无记录"}</strong>
          <span className="muted">{stock.LastError}</span>
        </div>
      </section>

      <section className="card levels-section" id="price-levels">
        <div className="panel-head">
          <div>
            <h2>提醒价格</h2>
            <p>同一只股票可添加多个价格，每个价格单独管理。</p>
          </div>
        </div>
        <div className="add-level" id="add-level">
          <h3>添加提醒价格</h3>
          <p className="muted small">买入、重新评估：报价低于或等于目标价；卖出：报价高于或等于目标价。</p>
          <form action={levelAddAction} className="level-fields">
            <input type="hidden" name="id" value={stock.ID} />
            <SidePicker side="buy" />
            <CooldownField />
            <label>
              目标价 (USD)
              <input name="target" inputMode="decimal" required placeholder="例如 150.00" />
            </label>
            <label>
              本档每时段提醒上限（次）
              <input type="number" name="max_alerts" min={1} max={1000} placeholder="留空继承时段默认值" />
            </label>
            <label>
              备注
              <input name="note" maxLength={200} placeholder="可选" />
            </label>
            <button className="primary" type="submit">
              添加提醒
            </button>
          </form>
        </div>
        <details className="rule-help">
          <summary>提醒什么时候会发送？</summary>
          <p>冷却按档位独立计算。推送成功、部分成功或结果不确定后开始计时，全部失败可重试。冷却期间仍查询行情，不重复推送或占用提醒次数。</p>
          <p>
            每次有效查询，买入和重新评估分别选择已命中的最低目标价，卖出选择已命中的最高目标价；同价位只选最早创建的档位。重新评估命中时优先于买入，即使重新评估额度已用尽，也不会发送买入提醒。各档独立计数，已用尽的档位不会转用其他档位次数。多个方向同时命中时合并一条通知，分别扣各自次数。所有启用档位的时段额度都用尽后，停止这只股票的本时段自动查询。
          </p>
        </details>
        <h3 className="level-list-title">已设置的提醒价格</h3>
        {levels.length === 0 ? (
          <p className="empty-state">还没有提醒价格。上方可添加买入、卖出或重新评估价格。</p>
        ) : (
          levels.map((l) => (
            <div className={`level-card level-${l.Side}`} id={`level-${l.ID}`} key={l.ID}>
              {updatedID === l.ID ? <ActionFlash className="info-strip" text="提醒已保存。" receipt={sp.notice} /> : null}
              <div className="level-heading">
                <span className="side-badge">{l.Side === "review" ? "↓ 重新评估" : l.Side === "buy" ? "↓ 买入提醒" : "↑ 卖出提醒"}</span>
                <span className={`status-pill${l.Enabled ? "" : " is-off"}`}>{!l.Enabled ? '已暂停' : l.Cooldown ? `冷却 ${l.Cooldown} 分钟` : '每次命中提醒'}</span>
              </div>
              <div className="target-price">
                <span>{l.Side === "sell" ? "≥" : "≤"}</span> <strong>{money(l.Target)}</strong> <small>USD</small>
              </div>
              <p className="target-rule">
                {l.Side === "review" ? "报价低于或等于此价格时提醒重新评估" : l.Side === "buy" ? "报价低于或等于此价格时提醒买入" : "报价高于或等于此价格时提醒卖出"}
              </p>
              <p className="target-gap">{l.Gap} · 基于上方保存报价</p>
              <p className="level-quota">
                {l.MaxAlerts ? `本档每时段最多 ${l.MaxAlerts} 次` : "本档上限继承查询时段默认值"}
                {l.WindowActive ? (
                  <>
                    {" · 当前时段已提醒 "}
                    <strong>
                      {l.Used}/{l.Limit} 次
                    </strong>
                  </>
                ) : null}
              </p>
              {l.Note ? <p className="level-note">{l.Note}</p> : null}
              <details className="level-edit" id={`edit-level-${l.ID}`} open={editID === l.ID}>
                <summary>修改提醒 · 价格 / 方向 / 上限</summary>
                <form action={levelUpdateAction} className="level-fields">
                  <input type="hidden" name="id" value={stock.ID} />
                  <input type="hidden" name="level" value={l.ID} />
                  <SidePicker side={l.Side} />
                  <CooldownField minutes={l.Cooldown} />
                  <label>
                    目标价 (USD)
                    <input name="target" inputMode="decimal" required defaultValue={l.Target} />
                  </label>
                  <label>
                    本档每时段提醒上限（次）
                    <input
                      type="number"
                      name="max_alerts"
                      min={1}
                      max={1000}
                      placeholder="留空继承时段默认值"
                      defaultValue={l.MaxAlerts > 0 ? l.MaxAlerts : undefined}
                    />
                  </label>
                  <label>
                    备注
                    <input name="note" maxLength={200} defaultValue={l.Note} />
                  </label>
                  <div className="edit-actions">
                    <button className="primary" type="submit">
                      保存修改
                    </button>
                    <Link href={`/stocks/${stock.ID}#level-${l.ID}`}>取消</Link>
                  </div>
                </form>
              </details>
              <div className="level-actions">
                {l.Enabled ? (
                  <form action={levelActionAction}>
                    <input type="hidden" name="id" value={stock.ID} />
                    <input type="hidden" name="level" value={l.ID} />
                    <input type="hidden" name="action" value="pause" />
                    <button type="submit">暂停</button>
                  </form>
                ) : (
                  <form action={levelActionAction}>
                    <input type="hidden" name="id" value={stock.ID} />
                    <input type="hidden" name="level" value={l.ID} />
                    <input type="hidden" name="action" value="enable" />
                    <button type="submit">恢复</button>
                  </form>
                )}
                <form action={levelActionAction} data-confirm="删除此提醒价格？">
                  <input type="hidden" name="id" value={stock.ID} />
                  <input type="hidden" name="level" value={l.ID} />
                  <input type="hidden" name="action" value="delete" />
                  <button type="submit">删除提醒</button>
                </form>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="card">
        <h2>预计卖出收益</h2>
        <p className="muted">
          收益参考买入价：
          {stock.BuyBasis ? <>{money(stock.BuyBasis)} USD（可在首页切换）</> : "尚未设置"}
          。按目标价计算每股收益，不代表已成交，不含手续费和税费。
        </p>
        <div className="price-chips">
          {stock.SellLevels.length > 0 ? (
            stock.SellLevels.map((l) => (
              <div className="price-chip" key={l.ID}>
                <strong>卖出 ≥ {money(l.Target)} USD</strong>
                <span>{l.Profit}</span>
              </div>
            ))
          ) : (
            <p>添加卖出目标后即可查看。</p>
          )}
        </div>
      </section>

      <section className="card stock-settings" id="stock-settings">
        <div className="panel-head">
          <div>
            <h2>股票设置</h2>
            <p>修改代码会重新启用所有档位提醒。</p>
          </div>
        </div>
        <form id="stock-form" data-original-symbol={stock.Symbol} action={stockUpdateAction} className="stock-form">
          <label>
            股票代码
            <input name="symbol" maxLength={15} required defaultValue={stock.Symbol} />
          </label>
          <label>
            备注
            <input name="note" maxLength={200} defaultValue={stock.Note} />
          </label>
          <label>分组
            <input name="group" list="stock-groups" maxLength={32} defaultValue={info?.Group} placeholder="留空为未分组" />
            <datalist id="stock-groups">{[...new Set(all.map(s => s.Group).filter(Boolean))].map(g => <option key={g} value={g} />)}</datalist>
          </label>
          <label>排序（小号优先，0 置后）
            <input name="rank" type="number" inputMode="numeric" min={0} max={9999} defaultValue={info?.Rank} />
          </label>
          <label className="check">
            <input type="checkbox" name="enabled" value="1" defaultChecked={stock.Enabled} />
            启用查询
          </label>
          <button className="primary" type="submit">
            保存设置
          </button>
        </form>
      </section>

      <div className="settings-grid history-grid">
        <section className="card">
          <h2>最近查询</h2>
          {quotes.length > 0 ? (
            <ul className="record-list">
              {quotes.map((q, i) => (
                <li key={`${q.RunID}-${i}`}>
                  <Link href={`/stocks/runs/${q.RunID}`}>查询 #{q.RunID}</Link>
                  <span>
                    {statusText(q.Status)} {q.Error}
                  </span>
                  {q.Price ? (
                    <>
                      <strong>{money(q.Price)} USD</strong>
                      <div className="session-prices">
                        <div className="session-price">
                          <span>
                            今开 <small>USD</small>
                          </span>
                          <b>{q.Open ? money(q.Open) : "—"}</b>
                        </div>
                        <div className="session-price">
                          <span>
                            昨收 <small>USD</small>
                          </span>
                          <b>{q.PrevClose ? money(q.PrevClose) : "—"}</b>
                        </div>
                      </div>
                      <small>
                        行情 {displayClock(new Date(q.QuoteAt), tz)} · 查询 {displayClock(new Date(q.FetchedAt), tz)} ·{" "}
                        {q.Source}
                      </small>
                    </>
                  ) : null}
                  {q.AlertStatus ? <small>提醒：{q.AlertStatus}</small> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-state">暂无查询记录。</p>
          )}
        </section>
        <section className="card" id="triggers" data-sensitive>
          <h2>触价时间轴与复盘</h2>
          <p className="muted small">最近 30 次通知记录，含未送达。复盘只比较触发后保存的首笔和最新行情与触发价，时间按 {tz} 显示，价格单位 USD。</p>
          {notifications.length > 0 ? (
            <ul className="record-list">
              {notifications.map((n) => (
                <li key={n.ID}>
                  <Link href={`/stocks/runs/${n.RunID}`}>查询 #{n.RunID}</Link>
                  <span>
                    {n.Status} {n.Error}
                  </span>
                  <small>
                    {displayClock(new Date(n.CreatedAt), tz)} · {money(n.Price)} USD
                  </small>
                  {n.Channels.map((c) => (
                    <small key={c.Name}>
                      {c.Name}：{c.Status} {c.Error}
                    </small>
                  ))}
                  <strong>{triggerLevels(n.Levels)}</strong>
                  {n.review.length ? n.review.map(r => (
                    <small key={r.at}>{r.label} · {displayClock(new Date(r.at), tz)} · {money(r.price)}（{r.change || '无法计算涨跌'}）</small>
                  )) : <small>暂无触发后的有效行情快照，无法复盘。</small>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-state">暂无通知尝试。</p>
          )}
        </section>
      </div>

      <section className="card remove-card" id="delete-stock">
        <h2>删除股票</h2>
        <p className="muted">删除后提醒价格随之移除，历史查询和通知记录仍会保留。</p>
        <form action={stockDeleteAction} className="danger">
          <label>
            输入股票代码 {stock.Symbol} 确认删除
            <input name="confirm" required autoComplete="off" spellCheck={false} />
          </label>
          <button type="submit">确认删除 {stock.Symbol}</button>
        </form>
      </section>

      <StockDialog />
    </div>
  );
}
