import type Database from "better-sqlite3";
import { setScheduleRetry } from "./store";

export type Task = {
  id: number;
  reminderId: number;
  scheduleId: number;
  scheduledAt: string;
  snoozeUntil: string | null;
  text: string;
  enabled: boolean;
};

export type TaskAction = "done" | "skipped" | "10m" | "1h" | "tomorrow";

export function listPendingTasks(db: Database.Database, dueBy?: number): Task[] {
  const rows = db.prepare(`SELECT t.id, t.reminder_id AS reminderId, t.schedule_id AS scheduleId,
    t.scheduled_at AS scheduledAt, t.snooze_until AS snoozeUntil, r.text, r.enabled
    FROM reminder_tasks t JOIN reminders r ON r.id=t.reminder_id WHERE t.state='pending'
    AND (? IS NULL OR (r.enabled=1 AND COALESCE(t.snooze_until,t.scheduled_at)<=?))
    ORDER BY COALESCE(t.snooze_until,t.scheduled_at),t.id`);
  const until = dueBy === undefined ? null : new Date(dueBy).toISOString();
  return (rows.all(until, until) as (Omit<Task, 'enabled'> & { enabled: number })[])
    .map(row => ({ ...row, enabled: !!row.enabled }));
}

export function addTask(db: Database.Database, scheduleId: number, at: number) {
  db.prepare(`INSERT OR IGNORE INTO reminder_tasks(reminder_id,schedule_id,scheduled_at)
    SELECT r.id,s.id,? FROM reminder_schedules s JOIN reminders r ON r.id=s.reminder_id
    WHERE s.id=? AND r.todo=1`).run(new Date(at).toISOString(), scheduleId);
}

export function changeTask(db: Database.Database, id: number, action: TaskAction, now = Date.now()) {
  let until: Date | null = null;
  if (action === 'tomorrow') {
    until = new Date(now);
    until.setDate(until.getDate() + 1);
  } else if (action === '10m' || action === '1h') {
    until = new Date(now + (action === '10m' ? 10 : 60) * 60_000);
  } else if (action !== 'done' && action !== 'skipped') throw new Error('无效的待办操作');
  db.transaction(() => {
    const task = db.prepare(`UPDATE reminder_tasks SET state=?,snooze_until=?
      WHERE id=? AND state='pending' RETURNING schedule_id,scheduled_at`)
      .get(until ? 'pending' : action, until?.toISOString() ?? null, id) as { schedule_id: number; scheduled_at: string } | undefined;
    if (!task) throw new Error('本次待办已处理或已删除');
    if (db.prepare('SELECT 1 FROM reminder_schedules WHERE id=? AND retry_scheduled_at=?').get(task.schedule_id, task.scheduled_at)) {
      setScheduleRetry(db, task.schedule_id, null);
    }
  }).immediate();
}

export function claimSnoozed(db: Database.Database, now: number) {
  const tasks = db.prepare(`SELECT t.id,t.schedule_id AS scheduleId,t.reminder_id AS reminderId,t.snooze_until AS at,r.text
    FROM reminder_tasks t JOIN reminders r ON r.id=t.reminder_id
    WHERE t.state='pending' AND r.enabled=1 AND t.snooze_until<=?`).all(new Date(now).toISOString()) as
    { id: number; scheduleId: number; reminderId: number; at: string; text: string }[];
  for (const task of tasks) db.prepare('UPDATE reminder_tasks SET snooze_until=NULL WHERE id=?').run(task.id);
  return tasks;
}
