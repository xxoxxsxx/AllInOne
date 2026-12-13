import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { homeQueue } from '../src/lib/home-queue.ts';
import { FundingStore } from '../src/lib/funding/store.ts';
import { getRemindersDB, createReminder, logFire, getReminder } from '../src/lib/reminders/store.ts';
import { getTravelDB, createTrip } from '../src/lib/travel/db.ts';
import { getDocumentsDB, createDocument } from '../src/lib/documents/db.ts';
import { getDb, initLedgerSchemaIfNeeded } from '../src/lib/ledger/db.ts';
import { createIssueSelf } from '../src/lib/ledger/events.ts';

const now = Date.parse('2026-06-01T09:00:00+08:00');

test('首页待办隔离模块、按上海日期分组并直接定位记录', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'queue-'));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  try {
    const db = getRemindersDB();
    const reminder = (at: string) => createReminder(db, { text: '到点提醒', schedules: [{ kind: 'once', at }] }, now);
    const id = reminder('2026-06-01T23:59:59+08:00');
    reminder('2026-06-02T00:00:00+08:00');
    const scheduleId = getReminder(db,id)!.schedules[0].id;
    for (const detail of ['失败', '管理告警：失败', '手动测试：成功']) {
      logFire(db, { scheduleId, detail, status: detail.startsWith('手动') ? 'sent' : 'failed', attemptedAt: new Date(now).toISOString(), scheduledAt: new Date(now).toISOString() });
    }
    const funding = new FundingStore();
    const create = (type: 'accounts' | 'batches' | 'transfers', input: Record<string, unknown>) => funding.mutate('POST',type,undefined,undefined,input) as {id:string};
    const account = create('accounts', {kind:'bank',name:'示例银行'});
    const broker = create('accounts', {kind:'broker',name:'示例券商'});
    const batch = create('batches',{ accountId:account.id, currency:'HKD',amount:'100000' });
    const transfer = create('transfers',{kind:'broker',toAccountId:broker.id,fromAccountId:account.id,currency:'HKD',amount:'100000',allocations:[{batchId:batch.id,amount:'100000'}]});
    const trip = createTrip(getTravelDB(), {title:'旅行', startDate:'2026-06-30'});
    createTrip(getTravelDB(), {title:'下个月', startDate:'2026-07-01'});
    createDocument(getDocumentsDB(), { title:'护照', number:'privatePassport', expiryType:'date', expiryDate:'2026-06-20' });
    initLedgerSchemaIfNeeded();
    getDb().prepare("update packages set cost_price='6.00', sale_price='20.00' where code='plus'").run();
    await createIssueSelf({cdk:'SECRET-CDK-1234',occurredAt:'2026-05-05T08:00',redeemedAt:'2026-05-05T11:00',packageCode:'plus',platformCode:'taobao',note:''});
    const {groups, unavailable} = await homeQueue(['reminders','travel','documents','funding','cdk-ledger','filmlog','tickersentry'], now);
    assert.deepEqual(unavailable,[]);
    const group = (label: string) => groups.find(g => g.label.startsWith(label))!;
    assert.equal(group('今日待办').count,1);
    assert.equal(group('提醒推送异常').count,1);
    assert.equal(group('即将出发').count,1);
    assert.equal(group('即将出发').items[0].href,`/travel/${trip}`);
    assert.equal(group('待确认到账').items[0].href,`/funding?tab=transfers&focus=${transfer.id}`);
    assert.equal(group('资金来源').count,1);
    assert.equal(group('资金来源').items[0].href,`/funding?tab=funds&focus=${batch.id}`);
    assert.match(group('即将到期').items[0].href,/documents\?focus=/);
    assert.match(group('充值提醒').items[0].href,/^\/events\//);
    assert.doesNotMatch(JSON.stringify(groups), /SECRET|privatePassport/);
    assert.deepEqual(await homeQueue([],now), {groups:[],unavailable:[]});
  } finally {
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    rmSync(dir,{recursive:true,force:true});
  }
});
