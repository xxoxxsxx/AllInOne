import { nextFire } from '@/lib/reminders/cron';
import type { ReminderCard, ScheduleCard } from './reminders-client';

/** 只计算每天的首个槽位，分钟级重复计划也只计一条提醒。 */
function occurs(s: ScheduleCard, start: number, end: number) {
  if (!s.enabled) return false;
  if (s.retryAt && Date.parse(s.retryAt) >= start && Date.parse(s.retryAt) < end) return true;
  if (s.kind === 'once') return !!s.at && Date.parse(s.at) >= start && Date.parse(s.at) < end;
  if (!s.nextAt || Date.parse(s.nextAt) >= end) return false;
  const next = Date.parse(s.nextAt);
  if (next >= start) return true;
  if (s.kind === 'cron' && s.cron) {
    const fire = nextFire(s.cron, new Date(start - 1));
    return !!fire && fire.getTime() < end;
  }
  if (!s.startAt || !s.intervalSeconds || !s.total) return false;
  const step = s.intervalSeconds * 1000;
  const first = next + Math.ceil((start - next) / step) * step;
  return first < end && first < Date.parse(s.startAt) + step * s.total;
}

export function onDay(card: ReminderCard, day: Date) {
  const start = day.getTime();
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  const within = (iso: string) => Date.parse(iso) >= start && Date.parse(iso) < end;
  return card.tasks.some(t => within(t.snoozeUntil ?? t.scheduledAt)) ||
    card.history.some(log => !log.detail.startsWith('手动测试') && within(log.scheduledAt)) ||
    (card.enabled && card.schedules.some(s => occurs(s, start, end)));
}

export function Calendar({ cards, date, select }: { cards: ReminderCard[]; date: Date; select: (day: Date) => void }) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  return <section className="rem-calendar" aria-label="提醒月历">
    <div className="rem-card-actions">
      <button className="rem-button rem-button-secondary" onClick={() => select(new Date(year, month - 1, 1))}>上月</button>
      <strong>{year} 年 {month + 1} 月</strong>
      <button className="rem-button rem-button-secondary" onClick={() => select(new Date(year, month + 1, 1))}>下月</button>
      <button className="rem-button rem-button-secondary" onClick={() => select(new Date(new Date().setHours(0,0,0,0)))}>今天</button>
    </div>
    <div className="rem-days">
      {Array.from('一二三四五六日', d => <span key={d}>{d}</span>)}
      {Array.from({ length: days }, (_, i) => {
        const day = new Date(year, month, i + 1);
        const count = cards.filter(c => onDay(c, day)).length;
        return <button key={i} style={i ? undefined : { gridColumnStart: (day.getDay() + 6) % 7 + 1 }}
          aria-pressed={day.getDate() === date.getDate()} onClick={() => select(day)}>
          {i + 1}<small>{count ? `${count} 条` : ''}</small>
        </button>;
      })}
    </div>
    <p className="rem-muted">{month + 1} 月 {date.getDate()} 日 · 含未来计划、待办和近期推送记录</p>
  </section>;
}
