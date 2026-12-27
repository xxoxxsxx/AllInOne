import type Database from 'better-sqlite3';
import type { FireLogView } from './store';

export type Attempt = FireLogView & { retry: string[]; recentIssue: boolean };

const select = `SELECT l.id,l.schedule_id AS scheduleId,l.scheduled_at AS scheduledAt,
  l.attempted_at AS attemptedAt,l.status,l.detail,l.channel_results AS results,
  EXISTS(SELECT 1 FROM reminder_fire_log child WHERE child.resend_of=l.id) AS replaced
  FROM reminder_fire_log l WHERE l.reminder_id=?`;

type Row = Omit<FireLogView,'channelResults'> & { results: string; replaced: number };

function attempt(row: Row, cutoff: string): Attempt {
  const { results, replaced, ...log } = row;
  let channelResults: FireLogView['channelResults'] = [];
  try {
    const parsed = JSON.parse(results);
    if (Array.isArray(parsed)) channelResults = parsed;
  } catch { /* 旧日志无可验证的渠道结果时禁止补发 */ }
  const issue = !replaced && ['failed','partial'].includes(log.status) && !/^(手动测试|管理告警)/.test(log.detail);
  const retry = issue ? channelResults.filter(c => c.status === '失败' &&
    !channelResults.some(other => other.name === c.name && other.status !== '失败')).map(c => c.name) : [];
  return { ...log, channelResults, retry, recentIssue: issue && log.attemptedAt >= cutoff };
}

export function history(db: Database.Database, reminderId: number, now = Date.now()) {
  const cutoff = new Date(now - 7 * 86400000).toISOString();
  const rows = db.prepare(`${select} AND (l.id IN (SELECT id FROM reminder_fire_log WHERE reminder_id=? ORDER BY id DESC LIMIT 30)
    OR (l.attempted_at>=? AND l.status IN ('failed','partial'))) ORDER BY l.id DESC`)
    .all(reminderId, reminderId, cutoff) as Row[];
  return rows.map(row => attempt(row, cutoff));
}

// 在 IMMEDIATE 事务中先占用原记录。即使发送时进程中断，未知结果也不能再补发。
export function claimResend(db: Database.Database, reminderId: number, logId: number, enabled: string[], now: number) {
  const row = db.prepare(`${select} AND l.id=?`).get(reminderId, logId) as Row | undefined;
  if (!row) throw new Error('找不到推送记录');
  const log = attempt(row, '');
  const names = enabled.filter(name => log.retry.includes(name));
  if (!names.length) throw new Error('没有可补发的失败渠道，请刷新或检查渠道设置');
  const result = db.prepare(`INSERT INTO reminder_fire_log(reminder_id,schedule_id,scheduled_at,attempted_at,status,detail,channel_results,resend_of)
    VALUES(?,?,?,?,'partial','手动补发中或结果未知',?,?)`).run(reminderId, log.scheduleId, log.scheduledAt,
      new Date(now).toISOString(), JSON.stringify(names.map(name => ({ name, status: '不确定', error: '' }))), logId);
  return { id: Number(result.lastInsertRowid), log, names };
}
