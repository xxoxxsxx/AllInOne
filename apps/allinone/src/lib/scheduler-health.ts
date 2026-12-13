// instrumentation 和 RSC 分别打包，调度记录通过同一 Node 进程共享。
const definitions = {
  stocks: ["行情轮询", 60], documents: ["证件到期提醒", 600],
  reminders: ["提醒事项", 30], backup: ["自动备份检查", 900],
} as const;
type Job = keyof typeof definitions;
type Result = "已启动" | "正常" | "执行失败" | "未开启推送" | "渠道不可用" | "投递异常" | "恢复校验通过" | "未到备份时间";
type Entry = { at: number; result: Result };
declare global { var __allinoneJobs: Partial<Record<Job, Entry>> | undefined; }

export function recordJob(job: Job, result: Result, at = Date.now()) {
  (globalThis.__allinoneJobs ??= {})[job] = { at, result };
}

export function schedulerHealth(now = Date.now()) {
  return (Object.keys(definitions) as Job[]).map(job => {
    const [label, seconds] = definitions[job];
    const entry = globalThis.__allinoneJobs?.[job];
    const disabled = process.env.DISABLE_SCHEDULER === '1' || (job === 'backup' && !process.env.BACKUP_DIR?.trim());
    const result = disabled ? '未启用' : !entry ? '未启动' : now - entry.at > 3 * seconds * 1000 ? '检查超时' : entry.result;
    const failed = ['未启动', '执行失败', '检查超时', '渠道不可用', '投递异常'].includes(result);
    return { job, label, result, failed, checkedAt: entry && !disabled ? new Date(entry.at).toISOString() : null };
  });
}
