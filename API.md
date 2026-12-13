# AllInOne HTTP API 调用说明

这份文档列出项目中可以用 `curl`、脚本或自动化直接调用的 HTTP 接口。网页内部的 Next.js Server Actions 不算公开调用接口，不建议脚本依赖它们。

## 先连上服务

- **部署实例**：使用打开 AllInOne 网页的同一个地址；默认 Compose 端口是 `36889`。
- **本地开发**：`http://localhost:3000`。
- **鉴权**：这些路由没有应用层登录或 API Key。只让可信内网、VPN 或配置了鉴权的反向代理访问整个站点；不要直接暴露到公网。能访问站点的调用方也可能读取备份、附件及其他私人数据，或执行写操作。
- **请求与响应**：JSON 写入请发送 `Content-Type: application/json`。业务 JSON 接口通常用 `{"error":"原因"}` 表示失败；文件和探针不一定返回 JSON。应先检查 HTTP 状态码，再解析响应。`curl -fsS` 可在 HTTP 失败时返回非零退出码，排查时可用 `curl -i` 查看错误正文及状态码。

```sh
BASE='http://localhost:3000' # 远程调用改为实际部署地址，不带末尾 /
curl -fsS "$BASE/api/health" # 200，正文为 ok
```

## 模块索引

| 模块 | 能调用什么 | 入口 |
| --- | --- | --- |
| 券商入金 | 账户、资金批次、转账、目标、到账和核实、汇总与审计 | [券商入金](#funding) |
| 提醒事项 | 查询、新建、更新、删除提醒；读取已有提醒图片 | [提醒事项](#reminders) |
| 股票提醒 | 查询、新建、更新股票及档位配置；下载配置备份 | [股票提醒](#stocks) |
| 旅行攻略 | 搜索地点、读取已有旅行照片；没有行程读写 API | [旅行攻略](#travel) |
| 证件夹 | 下载完整 ZIP、读取已有附件；没有证件读写 API | [证件夹](#documents) |
| CDK 台账 | 按条件导出事件 CSV；没有 HTTP JSON 记账接口 | [CDK 台账](#ledger) |
| 胶卷日志 | 读取已有附件；没有胶卷记录读写 API | [胶卷日志](#filmlog) |
| 门户 | 服务存活探针、工具状态 | [服务与工具状态](#health) |

Frame Lab、摄影拼图和二维码工具在浏览器里处理文件，没有相应的服务端 HTTP API。通知渠道管理、旅行和证件的新增与编辑等网页操作，也不能用下列下载接口代替。

<a id="funding"></a>
## 券商入金

以下路径都相对于 **`/api/funding/v1`**。机器可读规范：`GET /api/funding/v1/openapi.json`（也可用 `/api/funding/v1/openapi`）。成功返回 `200`；列表与审计响应是数组，单条详情及写入返回对象。

| 方法 | 相对路径 | 调用说明 |
| --- | --- | --- |
| GET | `/accounts`、`/batches`、`/transfers`、`/goals` | 列表；可按各资源已有字段筛选，不分页 |
| GET | `/accounts/{id}`、`/batches/{id}`、`/transfers/{id}`、`/goals/{id}` | 读取记录；后续写入可使用返回的 `updatedAt` |
| GET | `/summary` | 返回 `currencies`、`accounts` 和 `goals`；金额按币种分开 |
| GET | `/changes?after=0` | 审计变更按 `sequence` 升序，最多 1000 条；下一页把末条 `sequence` 作为 `after`，返回空数组表示读完。倒序使用 `?order=desc&limit=50`，后续用 `before` 传末条序号，`limit` 为 1 至 1000 |
| POST | `/accounts` | 必填 `name`、`kind`（`bank` / `broker`）；可选 `institution`、`note` |
| PATCH | `/accounts/{id}` | 可修改 `name`、`institution`、`note`、`archived`；账户类型不能修改 |
| POST | `/batches` | 必填银行 `accountId`、`currency`、`amount`；可选 `name`、`occurredAt`、`note`、`sourceStatus`、`sourceNote` |
| POST | `/batches/{id}/verify` | 核实批次来源：`sourceStatus`、`sourceNote` |
| POST | `/batches/{id}/void` | 作废资金批次；已有下游分配时须先处理，转账生成的批次应作废原转账 |
| POST | `/transfers` | 登记转账、入金、换汇或资金移出，所需字段见下文 |
| POST | `/transfers/{id}/confirm` | 确认待到账流水；可传 `confirmedAt`、`receivedAmount`、`note` |
| POST | `/transfers/{id}/void` | 作废并释放分配；到账资金已被下游占用时须先处理下游；可传 `note` |
| POST | `/transfers/{id}/correct` | 用完整的新转账参数替换旧流水；作废和新建在同一事务提交，返回新流水 |
| POST | `/transfers/{id}/verify` | 核实资金路径：`pathStatus`、`pathNote`，不改变到账状态 |
| POST | `/transfers/{id}/allocations` | 为尚未关联来源的历史券商入金补来源：`fromAccountId`、`allocations`，不重复计算入金 |
| POST | `/transfers/{id}/remittance` | 为现有银行转账或换汇标记内地到香港汇款；`crossBorder` 默认 `true`，普通流水可传 `false` 取消，不影响余额 |
| POST / PATCH | `/goals`（POST）、`/goals/{id}`（PATCH） | 新建需 `currency`、`amount`；可设 `name`、券商 `accountId`（`null` 不限券商）、`floorAmount`、`startDate`、`endDate`、`note` |

**金额、筛选和重试：**

- `currency` 使用三位大写代码，如 `HKD`。金额是**最小货币单位的整数字符串**，例如 HKD 20,000.00 写成 `"2000000"`，不能写成 JSON 数字或 `"20000.00"`。日期用 `YYYY-MM-DD` 或带时区的 ISO 时间戳。纯日期按上海时间解释，作为结束日期时包含当天全天。带时区的时间戳保留精确时刻。流水筛选和目标汇总遵循相同规则。
- 列表筛选支持 `currency`、`status`、`sourceStatus`、`pathStatus`、`kind`、`accountId`、`fromAccountId`、`toAccountId`、`startDate`、`endDate`。只组合该资源实际包含的字段；转账的 `currency` 也匹配到账币种。日期区间包含两端，按确认日期、发生日期、创建日期的顺序取第一个存在的值。
- 写入用 JSON 对象，没有业务参数时可传 `{}`。建议给每次逻辑写入一个独立的 `Idempotency-Key`（最长 200 字符）：原请求重试用相同键和相同请求；改请求要换键，否则 `409`。修改旧记录时建议把最近读到的 `updatedAt` 放到 `expectedUpdatedAt`；版本冲突时先重读。`X-Funding-Source` 可标记审计来源（例如 `assistant` 或 `script`），不是鉴权头。审计条目的 `before` / `data` 是变更前 / 后的记录。
- 常见错误：`400` 参数错误、`404` 记录或路由不存在、`409` 版本冲突／余额不足等、`413` 过大、`415` 媒体类型错误。浏览器跨站写入会被拒绝（`403`）。没有删除记录的接口；使用归档或作废保留历史。

**转账规则：**

- `kind` 可为 `bank`（银行间转账）、`broker`（券商入金）、`exchange`（换汇）、`withdrawal`（移出银行资金台账，不填 `toAccountId`）。普通流水需有银行来源 `fromAccountId`，除移出外需有 `toAccountId`；券商入金目标为券商，转账或换汇目标为银行。换汇必须设置与 `currency` 不同的 `receivedCurrency`，并应按实际金额填写 `receivedAmount`。
- `allocations` 是 `[{"batchId":"…","amount":"…"}]`。普通流水的分配金额须恰好等于 `amount` 加另付的 `feeAmount`（默认 `"0"`），且各批次须属于同一个来源账户、同币种并有足够余额。普通银行或换汇流水确认后生成到账批次；仅已确认的券商入金计入目标。
- `status` 默认 `pending`，已到账可在创建时传 `confirmed`。历史券商入金传 `historical: true`，可以不附来源和分配。仅补录历史内地到香港汇款时，使用 `bank` 或 `exchange`，同时传 `crossBorder: true`、`historical: true`、`status: "confirmed"` 及两端银行，不传分配；不会生成到账批次。香港银行之间转账不要标记为内地汇款。
- `sourceStatus` 和 `pathStatus` 可选 `unverified`、`partial`、`verified`；核实接口省略状态时默认 `verified`。入金目标使用到账日期及自身币种、券商范围，多个重叠目标在汇总中分别统计，不代表去重后的资金需求。

```sh
FUNDING="$BASE/api/funding/v1"
curl -fsS "$FUNDING/transfers?kind=broker&status=confirmed&currency=HKD"
curl -fsS "$FUNDING/summary"

# 写入示例：只在测试实例使用；每次独立操作填写新的幂等键。
curl -fsS "$FUNDING/accounts" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-bank-create-001' \
  -H 'X-Funding-Source: script' \
  -d '{"name":"示例银行","kind":"bank"}'
```

例如从已有银行批次划出 HKD 20,000.00 到券商，可把下面的 JSON 提交到 `POST /transfers`。先用实际账户和批次 ID 替换占位值；真实到账后，再用响应中的 `id` 调用 `POST /transfers/{id}/confirm`。

```json
{
  "kind": "broker",
  "fromAccountId": "BANK_ID",
  "toAccountId": "BROKER_ID",
  "currency": "HKD",
  "amount": "2000000",
  "allocations": [{"batchId":"BATCH_ID","amount":"2000000"}]
}
```

<a id="reminders"></a>
## 提醒事项

| 方法与路径 | 成功响应 |
| --- | --- |
| `GET /api/reminders` | `200`，`{items,total,limit,offset}`，按 ID 从新到旧；不含调度与图片 |
| `POST /api/reminders` | `201`，返回完整提醒，`Location` 为新资源路径 |
| `GET /api/reminders/{id}` | `200`，提醒详情，含 `schedules` 和 `images` |
| `PATCH /api/reminders/{id}` | `200`，合并更新后的完整提醒 |
| `DELETE /api/reminders/{id}` | `204`，无正文；删除记录并尝试清理附件文件 |
| `GET /reminders/attachments/{id}/{storedName}` | `200`，已有图片字节；使用详情 `images` 中的 `storedName`，不是原始文件名 |

- 列表支持 `limit`（1–100，默认 20）、`offset`（非负整数，默认 0）、`q`（文字子串，最多 2000 字符）和 `enabled`（`true` / `false`）。未知或重复参数返回 `400`。分页期间有新增或删除时，偏移分页的位置可能变化。
- 新建必填 `text`（去掉首尾空白后 1–2000 字符），可传 `enabled`（默认 `true`）、`schedules`（默认空，最多 100 条）。PATCH 至少传其中一项。**不传 `schedules` 会保留计划和发送进度；显式提交会替换所有计划并重新起算，`[]` 会清空。** 没有 `completed` 字段；用 `enabled` 暂停或启用。
- 计划可用 `{"kind":"once","at":"2030-01-01T09:00:00+08:00"}`、`{"kind":"interval","startAt":"2030-01-01T09:00:00+08:00","intervalSeconds":3600,"total":4}`、`{"kind":"cron","cron":"0 9 * * 1"}`；每条可单独设置 `enabled`。间隔秒数须为 60–316224000 的整数，`total` 为 1–99999。日期推荐显式带时区；无时区的本地日期时间和五字段 cron 按服务端时区解释（默认 Compose 为 `Asia/Shanghai`）。
- POST、PATCH 请求体最大 64 KiB；未知字段或无效计划返回 `400`，不存在的提醒或附件返回 `404`。接口不支持上传附件、查询发送日志或手动发送提醒；已有图片不受 PATCH 影响。外部写入后如网页已打开，刷新即可看到变化。

```sh
curl -fsS "$BASE/api/reminders?limit=20&enabled=true"

# 测试新增：先设为停用，避免实际发送通知。用响应中的 id 替换 123。
curl -fsS "$BASE/api/reminders" -H 'Content-Type: application/json' \
  -d '{"text":"示例：核对账单","enabled":false,"schedules":[{"kind":"cron","cron":"0 9 1 * *"}]}'
curl -fsS -X PATCH "$BASE/api/reminders/123" -H 'Content-Type: application/json' \
  -d '{"text":"示例：核对电费账单"}'
```

<a id="stocks"></a>
## 股票提醒

| 方法与路径 | 成功响应 |
| --- | --- |
| `GET /api/stocks` | `200`，`{stocks:[...]}`；每项含 `revision` 和 `level_count`，不展开档位 |
| `POST /api/stocks` | `200`，新建股票及可选档位，返回完整配置；代码重复返回 `409`，不会覆盖 |
| `GET /api/stocks/{symbol}` | `200`，完整配置，含 `levels`、`revision`；不存在返回 `404` |
| `PATCH /api/stocks/{symbol}` | `200`，合并修改，返回完整配置；未提交的字段和档位不变 |
| `POST /stocks/settings/backup` | `200`，下载 TickerSentry 配置 JSON，不用请求体；可能包含行情 Key、Webhook、通知令牌等私密配置，须妥善保存 |

- 新建必填 `symbol`（自动转大写）；可传 `note`、`enabled`、`reference_buy`、`levels`。`reference_buy` 为价格字符串，`""` 清空。配置接口不是行情查询接口，不返回报价或通知密钥，也不会触发即时行情查询。
- PATCH 建议携带最近读到的 `revision`，版本冲突返回 `409`。`levels` 里有 `id` 则修改已有档位，不带 `id` 则新增；要删档位用 `delete_level_ids: [数字 ID]`。新增档位须有稳定的 `uid` 或请求的 `revision`，否则 `428`。用相同 `uid` 和配置重试不会重复添加；配置不同会冲突。配置修改不自动重置提醒额度。没有删除整只股票的 HTTP API。
- 新档位必填 `side` 和 `target`。`side` 可为 `buy`（小于等于时触发）、`sell`（大于等于时触发）、`review`（小于等于时触发；命中时抑制同只股票的买入提醒，不影响卖出）。`target` 是最多 4 位小数的正数价格字符串，或 `{"min":"52","max":"55"}`；区间取精确中点，并将原区间写入档位备注。不能精确表示到 4 位小数时返回 `400`。
- 档位可选 `note`（含区间注记最多 200 字符）、`enabled`、`mode`（`once` / `repeat`，默认 `once`）、`cooldown`（整数分钟，1–10080，默认 60）、`max_alerts`（整数，0–1000，默认 0；0 表示继承时段默认额度）。推送仍遵守应用的行情与通知配置。

```sh
curl -fsS "$BASE/api/stocks"

# 测试实例新建：保持停用，不触发提醒。
curl -fsS "$BASE/api/stocks" -H 'Content-Type: application/json' \
  -d '{"symbol":"DEMO","enabled":false,"levels":[{"uid":"demo-buy-52-55","side":"buy","target":{"min":"52","max":"55"}}]}'
curl -fsS "$BASE/api/stocks/DEMO"
```

<a id="travel"></a>
## 旅行攻略

- `GET /api/travel/search?q=关键词&city=城市&source=amap|global`（`|` 表示二选一）：`q` 去掉首尾空白后需 2–80 字符，`city` 可省略、最多 40 字符；默认 `amap`，需在旅行设置中配置高德 Web 服务 Key，调用方不传 Key。`global` 使用 Photon，无需 Key；未命中缓存时同一应用进程的全球搜索请求至少间隔 1 秒，请用于主动搜索，不要用作自动补全或批量抓取。
- 成功返回 `{places:[{id,name,address,lat,lng}],attribution}`，最多 10 条。中国大陆范围内的坐标按项目使用的 GCJ-02 返回，全球搜索的境外坐标保持 WGS-84。常见错误为 `400` 参数或 Key 无效、`429` 限流、`502` 上游异常、`504` 超时。
- `GET /api/travel/photos/{file}`：用行程网页中已有的原始照片 URL/存储文件名读取图片字节；不存在返回 `404`，成功响应为长缓存的图片。上传照片和编辑行程走网页。

```sh
curl -fsS -G "$BASE/api/travel/search" \
  --data-urlencode 'q=Eiffel Tower' --data-urlencode 'city=Paris' --data-urlencode 'source=global'
```

<a id="documents"></a>
## 证件夹

- `GET /api/documents/backup`：`200 application/zip`，ZIP 包含 `backup/manifest.json`（证件、持有人、分类、标签、附件清单）和 `files/` 下的原始附件。有附件缺失时返回 `500` 与 `{error,missing}`，不会给出不完整 ZIP。备份包含原始证件及隐私信息；没有配套的 HTTP 恢复接口。
- `GET /api/documents/files/{file}`：根据已有的附件路径（也可用备份清单中 `documents[].files[].file`）读取仍关联证件的文件；默认供浏览器预览，`?download=1` 作为附件下载。文件不存在或已解除关联返回 `404`。

```sh
curl -fsS "$BASE/api/documents/backup" -o documents-backup.zip
# 如需下载单个附件，把 STORED_FILE 替换成实际存储文件名。
curl -fsS "$BASE/api/documents/files/STORED_FILE?download=1" -o document-attachment
```

<a id="ledger"></a>
## CDK 台账

`GET /events/export` 导出筛选后的事件明细。成功为 `200 text/csv; charset=utf-8`，包含事件时间、类型、CDK、相关金额、毛利和备注等列。无匹配记录或超过 5000 条时返回 `400` 文本，请调整筛选条件。

| 查询参数 | 说明 |
| --- | --- |
| `dateFrom`、`dateTo` | `YYYY-MM-DD`；按上海时区筛选，包含起止日期。不传则不限制对应边界 |
| `eventType` | `issue_self`、`issue_reseller`、`void`、`replace` 或 `refund` |
| `cdk`、`note` | 匹配 CDK 或关联 CDK；备注支持模糊匹配 |
| `packageCode`、`platformCode`、`counterpartyCode` | 分别按套餐、平台、下游对象代码筛选 |

```sh
curl -fsS -G "$BASE/events/export" \
  --data-urlencode 'dateFrom=2026-01-01' --data-urlencode 'dateTo=2026-01-31' \
  --data-urlencode 'eventType=issue_self' -o events.csv
```

<a id="filmlog"></a>
## 胶卷日志

`GET /filmlog/attachments/{rollId}/{file}` 读取指定胶卷已有的图片，参数使用网页给出的附件 URL（数字胶卷 ID 和存储文件名）。成功返回图片字节，不存在返回 `404`。新增胶卷、修改状态和上传图片走网页。

<a id="health"></a>
## 服务与工具状态

| 方法与路径 | 返回与用途 |
| --- | --- |
| `GET /api/health` | `200`，纯文本 `ok`；表示应用能响应，不代表各模块或数据库都已就绪 |
| `GET /api/tools/status` | `200`，`{checkedAt,tools:[{id,state,checkedAt,reason?}]}`；`state` 可能为 `ok`、`unknown` 或 `unmonitored`。未监测工具的 `checkedAt` 为 `null`，列表读取失败也可能返回 `tools: []`，不要只用 HTTP 200 判定所有工具正常 |

```sh
curl -fsS "$BASE/api/health"
curl -fsS "$BASE/api/tools/status"
```
