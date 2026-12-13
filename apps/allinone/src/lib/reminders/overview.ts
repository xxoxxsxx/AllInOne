import type Database from "better-sqlite3";

/** 取每条计划最近一次自动投递的结果，排除手动测试和同一次失败的管理告警。 */
export function latestDeliveryIssues(db: Database.Database) {
  const rows = db.prepare(`SELECT s.id, s.reminder_id, l.status, l.attempted_at
    FROM reminder_schedules s JOIN reminder_fire_log l ON l.id=(
      SELECT f.id FROM reminder_fire_log f WHERE f.schedule_id=s.id
        AND f.detail NOT LIKE '手动测试%' AND f.detail NOT LIKE '管理告警%'
        AND f.status <> 'missed' ORDER BY f.id DESC LIMIT 1
    ) WHERE l.status IN ('failed','partial') ORDER BY l.id DESC`).all() as {
    id: number; reminder_id: number; status: "failed" | "partial"; attempted_at: string;
  }[];
  return new Map(rows.map(row => [row.id, row]));
}
