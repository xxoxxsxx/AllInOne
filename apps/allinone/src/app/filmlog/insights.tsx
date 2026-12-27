import type { FilmRoll } from "@/lib/filmlog/store";

const model = (roll: FilmRoll) => [roll.brand, roll.film].filter(Boolean).join(" ");
const day = 86400000;

export function expiry(date: string, today: string) {
  if (!date) return null;
  const days = (Date.parse(date) - Date.parse(today)) / day;
  if (days < 0) return { text: `已过期 ${-days} 天`, status: "expired" };
  if (days <= 183) return { text: days === 0 ? "今天过期" : `${days} 天后过期`, status: "expiring" };
  return null;
}

function price(value: string) {
  const amount = Number(value);
  return value.trim() && Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null;
}

export function cost(roll: FilmRoll) {
  const purchase = price(roll.purchasePrice);
  const develop = price(roll.developPrice);
  return {
    total: ((purchase ?? 0) + (develop ?? 0)) / 100,
    complete: purchase !== null && develop !== null,
  };
}

function average(values: number[], digits: number) {
  return values.length ? (values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(digits) : "—";
}

function grouped(rolls: FilmRoll[], key: (roll: FilmRoll) => string) {
  const groups = new Map<string, FilmRoll[]>();
  for (const roll of rolls) {
    const name = key(roll);
    if (!name) continue;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(roll);
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length);
}

export function Stats({ rolls, today }: { rolls: FilmRoll[]; today: string }) {
  const costs = rolls.map(cost);
  const totals = costs.filter(c => c.complete).map(c => c.total);
  const cameras = grouped(rolls, r => r.camera);
  const pairs = grouped(rolls, r => r.camera && r.status !== "stock" ? `${r.camera} × ${model(r)}` : "");
  const labs = grouped(rolls, r => r.lab);
  const ranking = (groups: [string, FilmRoll[]][]) => groups.slice(0, 5).map(([name, items]) => `${name} ${items.length} 卷`).join(" · ") || "暂无记录";
  return <>
    <section className="fl-stats" aria-label="胶卷统计">
      <div><strong>{rolls.length}</strong><span>胶卷总数</span></div>
      <div><strong>{rolls.filter(r => r.status === "stock").length}</strong><span>库存胶卷</span></div>
      <div><strong>{rolls.filter(r => r.status === "shooting").length}</strong><span>拍摄中</span></div>
      <div><strong>{rolls.filter(r => r.status === "developed").length}</strong><span>已冲洗</span></div>
      <div><strong data-sensitive>{costs.reduce((sum, c) => sum + c.total, 0).toFixed(2)}</strong><span>已记录费用</span></div>
      <div><strong data-sensitive>{average(totals, 2)}</strong><span>每卷平均成本 · {totals.length} 卷</span></div>
    </section>
    {!!rolls.length && <details className="fl-insights">
      <summary>搭配与冲洗店统计 · 本年拍完 {rolls.filter(r => r.finishedAt.startsWith(today.slice(0, 4) + "-")).length} 卷</summary>
      <p>每卷平均成本只计同时填写购入价格和冲扫费用的胶卷。</p>
      <p>胶卷型号：{ranking(grouped(rolls, model))}</p>
      <p>相机：{ranking(cameras)}</p>
      <h3>相机 × 胶卷型号 · 已开始拍摄</h3>
      {pairs.length ? pairs.map(([name, items]) => <p className="fl-row" key={name}><span>{name}</span><b>{items.length} 卷</b></p>) : <p>暂无搭配记录</p>}
      <h3>冲洗店 · 平均冲扫费用与周期</h3>
      {labs.length ? labs.map(([name, items]) => {
        const prices = items.map(r => price(r.developPrice)).filter(p => p !== null).map(p => p / 100);
        const days = items.map(r => (Date.parse(r.developedAt) - Date.parse(r.sentAt)) / day).filter(n => n >= 0);
        return <div key={name} className="fl-lab">
          <p className="fl-row"><span>{name}</span><b>{items.length} 卷</b></p>
          <p>均价 <b data-sensitive>{average(prices, 2)}</b>（{prices.length} 卷） · 送洗至完成 {days.length ? `${average(days, 1)} 天` : "—"}（{days.length} 卷）</p>
        </div>;
      }) : <p>暂无店铺记录</p>}
    </details>}
  </>;
}

export function Inventory({ stock, today }: { stock: FilmRoll[]; today: string }) {
  if (!stock.length) return null;
  const ordered = [...stock].sort((a, b) => (a.expiresAt || "9999").localeCompare(b.expiresAt || "9999"));
  return <details className="fl-insights">
    <summary>库存与到期时间线 · {stock.length} 卷</summary>
    {grouped(stock, model).map(([name, items]) => <p className="fl-row" key={name}><span>{name}</span><b>{items.length} 卷</b></p>)}
    <ol className="fl-timeline">
      {ordered.map(r => {
        const exp = expiry(r.expiresAt, today);
        return <li key={r.id}><time>{r.expiresAt || "未填有效期"}</time>
          <a href={`#roll-${r.id}`}>{model(r)} · #{r.id}</a>
          {exp && <span className={`fl-expiry fl-expiry-${exp.status}`}>{exp.text}</span>}
        </li>;
      })}
    </ol>
  </details>;
}

export function RollTimeline({ roll }: { roll: FilmRoll }) {
  const events = [["购买", roll.purchasedAt], ["开始拍摄", roll.openedAt], ["拍摄完成", roll.finishedAt], ["送洗", roll.sentAt], ["冲洗完成", roll.developedAt]]
    .filter(([, date]) => date).sort((a, b) => a[1].localeCompare(b[1]));
  return events.length ? <ol className="fl-timeline" aria-label="购买、拍摄与冲洗时间轴">
    {events.map(([name, date]) => <li key={name}><time>{date}</time>{name}</li>)}
  </ol> : null;
}
