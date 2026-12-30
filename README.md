<div align="center">

# 🧰 AllInOne

**一个镜像，装下你的整个工具间。**

个人自托管工具箱 · Next.js 16 单应用 · 分模块 SQLite · 数据始终在你手里

[![CI](https://github.com/xxoxxsxx/AllInOne/actions/workflows/ci.yml/badge.svg)](https://github.com/xxoxxsxx/AllInOne/actions/workflows/ci.yml)
[![Release](https://github.com/xxoxxsxx/AllInOne/actions/workflows/release.yml/badge.svg)](https://github.com/xxoxxsxx/AllInOne/actions/workflows/release.yml)
![Image](https://img.shields.io/badge/image-ghcr.io%2Fxxoxxsxx%2Fallinone-2496ed)
![Next.js](https://img.shields.io/badge/Next.js-16-black)
![React](https://img.shields.io/badge/React-19-61dafb)
![Node](https://img.shields.io/badge/Node-22 LTS-339933)

[快速开始](#-快速开始) · [工具一览](#-工具一览) · [亮点](#-为什么值得用) · [API 调用说明](API.md) · [开发](#-开发)

</div>

---

## 📖 这是什么

AllInOne 是一套**跑在自己 NAS 上的个人工具网站**：门户、业务台账、行情提醒、旅行规划、证件管理，以及一批纯本地运行的影像小工具，全部住进**同一个 Next.js 应用、同一个 Docker 容器、同一个数据卷**。

它前身是三个独立服务、三份镜像、一套网关路由——子路径转发曾是所有诡异 bug 的来源。v2 推倒重来：**一个镜像发布，以后加工具只用一种技术栈**，网关、basePath、外部数据库全部消失。

> 拉镜像、起容器、打开浏览器，你的工具间就开张了。

## 🧭 工具一览

| 工具 | 入口 | 一句话介绍 |
|---|---|---|
| 🧭 **门户** | `/` | 分类侧边栏、跨模块待办、直达记录、搜索、收藏与后台任务状态 |
| ⏰ **提醒事项** | `/reminders` | 单次、间隔和 cron 提醒，按今天、未来 7 天或推送异常筛选 |
| 📓 **笔记** | `/notes` | 浏览 NAS 上的 Markdown 仓库，搜索标题和正文、查看双链与图片、新建和编辑笔记 |
| 🎞 **胶卷日志** | `/filmlog` | 追踪库存、拍摄、送洗及冲扫记录 |
| 🗂 **CDK 台账** | `/ledger` | 发货、代发、作废与换新，按未来 7 天或 30 天查看兑换提醒 |
| 💰 **券商入金** | `/funding` | 银行资金路径、分批入金、来源核实、分币种目标与内网 API |
| 📈 **股票提醒** | `/stocks` | 档位触价监控，Bark / 飞书 / Telegram 多渠道推送，支持 HTTP 与 SOCKS5 代理 |
| 🗺 **旅行攻略** | `/travel` | 按天安排地点、地图标注、照片与各平台攻略链接一页收齐 |
| 🪪 **证件夹** | `/documents` | 证件与签证有效期、分类标签、扫描件附件、到期自动提醒、一键备份 |
| 📷 **Frame Lab** | `/framelab` | 给照片套上相机边框，屏幕与取景双视角，多条水印自由排版 |
| 🖼 **摄影拼图** | `/collage` | 多图构图、独立裁切、留白排版，浏览器本地导出高清拼图 |
| 🔳 **二维码** | `/qrlab` | 文字生成二维码；拖入 / 粘贴图片即可识别，全程不联网 |

## ✨ 为什么值得用

- **📦 一个镜像交付** — `docker compose pull` 即完成升级；`linux/amd64` + `arm64` 双架构，x86 主机与 Apple Silicon / ARM 盒子通吃。
- **🎨 媒体工具纯本地** — Frame Lab、摄影拼图、二维码的照片处理全部发生在你的浏览器里，**没有上传请求**，隐私不是承诺而是架构。
- **💾 NAS 自动备份** — 在线快照包含 SQLite 已提交的 WAL 数据和附件，每次在隔离目录恢复并校验后才发布。详见[备份与恢复](#nas-备份与恢复)。
- **⏰ 应用内调度** — 行情轮询与到期提醒随进程启动注册，重启后行为可预期：断线期间不补跑、不轰炸。
- **💰 金额绝不用浮点** — 台账金额全程十进制字符串 + 整数分计算，账目分毫不差。
- **🧪 测试护城** — 230+ 纯 Node 单元测试覆盖台账、行情调度、证件备份与工具模块，`pnpm test` 秒级跑完。
- **🔌 按类别加工具** — 新建 `src/app/<id>/`（或纯静态 `public/<id>/`），在 `config/tools.json` 登记一行，侧边栏自动收录。

## 🚀 快速开始

服务默认监听主机所有网络接口，适合可信内网。请勿直接映射到公网。远程访问建议通过 VPN 并用防火墙限制来源，或使用带身份验证的反向代理。使用同机反向代理时，可在 `deploy/.env` 设置 `ALLINONE_BIND_IP=127.0.0.1`，由代理转发至 `http://127.0.0.1:36889`，保留原始 Host。首次部署前按下方说明创建并授权数据和备份目录。

```bash
git clone https://github.com/xxoxxsxx/AllInOne.git
cd AllInOne/deploy
cp .env.example .env    # 按注释填写
docker compose pull && docker compose up -d
```

打开 `http://<你的主机IP>:36889` 即可使用。镜像也可以直接拉取：

```bash
docker pull ghcr.io/xxoxxsxx/allinone:main
```

数据保存在 `/data` 卷（SQLite），存活探针为 `GET /api/health`。打开 `/status` 或读取 `/api/tools/status` 可查看数据库读写检查和后台任务最近一次检查结果。如需用脚本调用券商入金、提醒事项、股票配置或下载模块备份，见 [HTTP API 调用说明](API.md)。推送应用代码到 `main` 后，Actions 会自动构建并发布新镜像，NAS 上 `compose pull` 一下就完成更新。

## 接入 Obsidian 笔记（可选）

AllInOne 直接读写 NAS 上的文件。绿联 WebDAV 可以继续供 Obsidian 同步使用，NAS 文件管理器无需支持 Markdown 预览。先确认同步目录里有可读的 UTF-8 `.md` 文件和原始图片。加密仓库、同步插件的专有数据格式及仅有 WebDAV 地址的远程仓库无法直接挂载。

1. 在 NAS 上为笔记目录启用独立快照或备份。只挂载需要在站内访问的笔记仓库，避免与 `/data` 和 `/backups` 重叠。站点访问者可以读取挂载范围内的笔记与图片，开放写入后也能修改笔记，请限制为可信用户访问。
2. 在 `deploy/.env` 设置 `ALLINONE_NOTES_DIR=/path/to/Obsidian`，将示例替换为 NAS 上真实的绝对路径。容器用户 `1000:1000` 需要目录遍历及文件读取权限。首次默认只读。
3. 在 `deploy` 下执行 `docker compose -f compose.yaml -f compose.notes.yaml up -d`，打开 `/notes` 检查目录、正文和图片。以后升级时也要带上两个 `-f` 参数。使用绿联 Docker 界面时，可直接把同一目录挂载到 `/notes`，设置容器环境变量 `NOTES_DIR=/notes` 并重新创建容器。
4. 确认内容正常后，授予容器用户所需的目录和文件写权限，在 `.env` 设置 `ALLINONE_NOTES_READ_ONLY=false` 再执行上述命令。使用图形界面时将挂载改为读写。本地开发可直接把 `NOTES_DIR` 指向笔记目录的绝对路径。

### 多个同级笔记库

默认 `single` 模式把整个挂载目录当作一个库。若多个笔记库共用一个专用父目录，将 `ALLINONE_NOTES_DIR` 指向该父目录，在 `deploy/.env` 设置 `ALLINONE_NOTES_MODE=multi`，按上述命令重新创建容器。自定义 Compose 或绿联界面直接设置 `NOTES_DIR=/notes` 和 `NOTES_MODE=multi`。

每个可读的普通一级目录都会作为一个库，包括没有 `.obsidian` 的目录。根目录中的文件不展示。如果父目录还有其他资料，或需要分别设置读写权限，可在现有服务中逐库挂载，保留原有环境变量和数据卷。以下路径均为占位示例。

```yaml
environment:
  NOTES_DIR: /notes
  NOTES_MODE: multi
volumes:
  - /path/to/vaults/示例甲:/notes/示例甲:rw
  - /path/to/vaults/示例乙:/notes/示例乙:ro
```

在笔记页下拉切换库，默认只搜索当前库，勾选「搜索全部库」可查看带库名的搜索结果。新建时先选择可写的库和已有目录。双链、图片和本地草稿按库区分。读写权限取决于各库的挂载方式和文件系统权限。所有能访问站点的人都能访问已挂载的可读库。AI 或脚本调用见 [笔记 API](API.md#notes)。

新建笔记会显式设置权限，默认 `0644`，不依赖容器进程的 `umask`；已有笔记保存时保留其原有权限（原权限为 `000` 时恢复为配置的默认值）。如 WebDAV 同步账号与容器不在同一所有者身份下，可将 Compose 的 `NOTES_FILE_MODE` 设为 `0664` 或 `0660`，让同组账号可读写（组写权限也需要 WebDAV 账号属于文件所属组）。不要把整个仓库递归设为 `777`；已有受限文件可单独修正权限后重新同步。

### 阅读、编辑与备份

支持按文件名和正文搜索、`[[笔记|别名]]`、`![[图片.png]]` 和相对路径图片。按 Ctrl / ⌘ + S 保存。草稿仅暂存在当前浏览器标签页，冲突时可另存副本。应用不会主动拉取 WebDAV 更新，外部同步完成后点击刷新。避免两个客户端同时写同一文件，网页端的版本检查无法控制同步插件之后的覆盖行为。

[笔记 API](API.md#回收站) 可将单篇 Markdown 移到库内的 `.allinone-trash`，并恢复到原路径。删除前需读取当前版本，恢复遇到同名文件时返回冲突。回收站不会出现在笔记目录和搜索中。

单篇笔记上限 2 MiB，单张本地图片上限 32 MiB。搜索按需扫描目录，大仓库可能较慢。点开头的文件和目录、符号链接、常见 NAS 回收站会被跳过。不会执行笔记中的 HTML、脚本或 Obsidian 插件，也不会自动载入远程图片。独立挂载的笔记不在 AllInOne 的 `/data` 自动备份范围内。

## NAS 备份与恢复

Compose 将 `/volume3/docker/allinone/data` 和 `/volume3/docker/allinone/backups` 分别挂载为 `/data` 和 `/backups`。首次部署或升级前，请在 NAS 建好两个目录并授权容器用户 `1000:1000` 读写。可在 `deploy/.env` 中用 `ALLINONE_BACKUP_DIR` 改宿主机备份路径。两个目录必须相互独立，不能嵌套、使用链接或重复挂载同一目录。建议备份放在另一块磁盘，限制访问并另存异地副本。备份含证件、推送凭据等明文数据，运行时除保留的历史备份外需预留约两份全量数据的空间。

| 环境变量 | 默认值与行为 |
|---|---|
| `BACKUP_DIR` | 容器内为 `/backups`。直接运行应用时未设置或留空即关闭自动备份 |
| `BACKUP_INTERVAL_HOURS` | `24`，允许 1 至 8760 的整数。启动和每隔 15 分钟检查一次，无成功记录或已到期时执行 |
| `BACKUP_KEEP` | `7`，允许 1 至 365 的整数。新备份成功后才清理带有本应用成功标记的旧备份 |
| `DISABLE_SCHEDULER` | `0`，设为 `1` 会连同其他应用内调度器一起关闭 |

单容器运行。所有模块的 `.db`、`.sqlite`、`.sqlite3` 逐库在线快照，包含已提交事务，跳过对应的 WAL、SHM 和回滚日志。其余普通文件按原路径流式复制，包括证件、行程照片、提醒、胶卷附件和配置。各库快照时间可能略有差异。恢复演练逐文件核对 SHA-256，执行 SQLite `integrity_check` 并检查四个模块的附件引用。遇到链接、缺失附件或校验失败时取消发布，下一轮检查重试。用 `docker compose logs allinone | grep -F '[backup]'` 查看结果。断电遗留的 `.pending-*` 目录不可恢复，停服确认后再手动清理。

单独下载证件 ZIP 时，服务先把附件快照暂存到系统临时目录，再逐件输出。请为临时目录预留相当于附件总量的可用空间（最多 2 GiB）。

### 从成功备份恢复

在 NAS 的 `deploy` 目录执行。只选可信的 `allinone-时间戳-UUID` 成功目录，按实际路径修改下面两个变量。先停止服务，复制到全新目录并校验，再切换目录。保留原目录便于回滚，避免旧 WAL 与新快照混用。

```bash
set -eu
base=/volume3/docker/allinone
snapshot="$base/backups/替换为成功目录名"
test "$(cat "$snapshot/SUCCESS")" = "$(basename "$snapshot")"
docker compose stop allinone
restore=$(mktemp -d "$base/restore.XXXXXXXX")
cp -a "$snapshot/data" "$restore/data"
(cd "$restore" && sha256sum -c "$snapshot/SHA256SUMS")
chown -R 1000:1000 "$restore/data"
if [ -d "$base/data" ]; then mv "$base/data" "$restore/original"; fi
mv "$restore/data" "$base/data"
echo "恢复工作目录 $restore"
docker compose up -d allinone
docker compose ps
```

确认容器健康，抽查各模块最新记录和附件。若需回滚，停服，将当前 `data` 移至另一空闲路径，再把上面工作目录里的 `original` 移回 `$base/data` 后启动。校验失败时保持原数据目录不动，换另一份成功备份重试。

## 🏗 架构一览

```text
ghcr.io/xxoxxsxx/allinone        ← 唯一镜像
└── Next.js 16 单应用（长驻 Node 22 进程）
    ├── /            门户
    ├── /ledger      CDK 台账
    ├── /stocks      TickerSentry（应用内调度器）
    ├── /travel      旅行攻略
    ├── /documents   证件夹
    └── /framelab /collage /qrlab   纯本地静态工具
         │
/data   ┴── SQLite × N + 附件 → /backups 独立备份卷
```

技术栈：TypeScript · Next.js 16 (App Router) · React 19 · Tailwind · better-sqlite3 · pnpm

## 💰 券商入金与内网 API

打开 `/funding`，先添加银行和券商，再登记银行资金或补录历史入金。资金支持分批、合并、银行转账、换汇与移出台账；只有券商已到账的金额计入进度，HKD/CNY 等币种独立统计。目标可配置底线、券商范围与日期区间。

总览分别显示「券商实际入金」与「内地转账到香港」的笔数及明细。两类按独立序号编号，排序、筛选或作废不会重排。只计已到账记录；旧入金会按到账日期自动编号。已有内地汇款可在「全部流水」标记，备注中的汇款可补录为历史流水，不会再次影响银行余额。香港银行间转账不应标记为内地汇款。

接口基础路径为 `/api/funding/v1`，机器可读说明见 `/api/funding/v1/openapi.json`。网页和助手共用业务接口。按内网部署场景不配置登录或 API Key，调用设备需能访问部署地址。数据保存在数据目录的 `funding` 子目录中，随数据目录一起备份。

- 查询：`GET /accounts`、`/batches`、`/transfers`、`/goals`、`/summary`、`/changes`。
- 写入：`POST /accounts`、`/batches`、`/transfers`、`/goals`；确认到账、核实、补来源和作废使用对应记录的操作接口。
- **金额为最小货币单位的整数字符串**：HKD 20,000.00 写作 `"2000000"`；网页按元展示，避免浮点误差。
- 写操作建议携带 `Idempotency-Key`，同一次操作重试沿用原键，改变内容时使用新键，防止重复入账。
- 修改已有记录时，在 JSON 中传入最近读取的 `expectedUpdatedAt`，版本已变化会返回 409；`X-Funding-Source: assistant` 可标记助手操作，修改记录保留前后数据。
- 转账资金分配总额需等于转出本金加另付手续费；确认到账后，银行收款自动生成可继续使用的资金记录。
- 历史券商入金可先不关联来源；随后补关联不会重复增加入金进度。作废保留记录，已使用的下游资金需要先处理。
- 内地到香港的银行转账或换汇用 `crossBorder: true` 标记；已有流水可调用 `POST /transfers/:id/remittance`。仅补录历史汇款时同时设置 `historical: true` 和 `status: "confirmed"`，不传资金分配，不生成到账批次。

## 🛠 开发

```bash
cd apps/allinone
pnpm install
pnpm dev        # http://localhost:3000
pnpm test       # node --test 单元测试
pnpm build      # 类型检查 + 构建
```

### 添加新工具

1. 服务型：新建 `src/app/<id>/`；纯前端型：新建 `public/<id>/`（保持相对路径，可独立部署）。
2. 在 `apps/allinone/config/tools.json` 登记名称、入口、分类与图标。
3. 工具自动进入侧边栏对应分类、搜索和状态页。站内的同标签页静态工具在右侧工作区展示，也保留原始独立入口；服务型工具直接使用原有路由。

---

<div align="center">

**把工具间搬回自己家里，从一条 `compose pull` 开始。**

</div>
