# 设计：会话持久化换 SQLite 后的「模型面证据」降级路径（批 65）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-13 · **批次**：批 65（账本 `t-23`）· **状态**：**叶子模块已实施** + **接线已落（批 68 / FR-68-4）**（`lib/session-log-evidence.mjs` + `test/session-log-evidence.test.mjs`，8/8 绿；接法 = 「前接 + 分流」，见 [2026-12-13-batch68-design.md](./2026-12-13-batch68-design.md) FR-68-4 与本文 §九）
- **上位档**：[2026-12-12-dsh030-adapt-design.md](./2026-12-12-dsh030-adapt-design.md)（批 62；本档只处理它 §十-6 登记的那条残余）
- **上游事实**：`packages/session/session-persistence-sqlite/README.md` —— 会话可存 SQLite（`<root>/.segments/sessions.sqlite`），但**出厂 profile 仍用 JSONL**

## §一 背景

会诊的「只读」是**弱证**，而它唯一的一手证据面是**直读子会话落盘日志**：`lib/consult.mjs:1047（as-of 2026-12-13）` 的 `CHILD_LOG_FILENAME = "session.v4.jsonl.zstd"` 与随后的定位逻辑。这条通道读的是 **JSONL 文件**。

DSH 0.3.0 起部署可以显式切到 SQLite 持久化（出厂默认仍是 JSONL）。一旦切换，**那条文件不存在** ⇒ 证据面读不到。

## §二 问题（现象 + 根因）

| # | 现象 | 根因 |
|---|---|---|
| 1 | 切 SQLite 后，模型面读数**取不到** | `lib/consult.mjs:1047（as-of 2026-12-13）` 起的一段只认 `session.v4.jsonl.zstd`；SQLite 部署下该文件不存在 |
| 2 | 危险的不是「读不到」，是**读不到被当成正常** | 现行降级路径会把「无证据」与「无改动」压成同一种观感；若不显式标注，用户会读成「只读生效了」 |
| 3 | 会诊的免责声明依赖这条证据 | 设计档 FR-5 规定「只有取到 `request/header` 实测才允许改写声明」——证据面瞎了，声明就只能永远停在弱证（这本身**可接受**，但必须**说出来**） |

## §三 目标与非目标

**目标**：证据面在「读不到」时**必须**输出结构化的「未验」并带**为什么**（`jsonl` / `sqlite` / `unknown` 三态可分），且**绝不**把它折成「没写」或「已只读」。

**非目标**：① 不实现 SQLite 读取（那要走平台的 session-query 服务，跨批）；② 本批不改 `lib/consult.mjs` 的调用面（另一会话在飞，见 §七）；③ 不改 `CONSULT_READONLY_DISCLAIMER` 的现有文案（它是**当前事实**的正确登记）。

## §四 决策与理由

| # | 决策 | 理由 | 被否决的备选（否决理由） |
|---|---|---|---|
| **D65-1** | 先落**叶子模块** `lib/session-log-evidence.mjs`，接线延后 | 叶子模块零冲突、可独立单测；接线只需在调用处换一行，等对方文件空出再做 | ① 直接改 `consult.mjs`：与对方在飞撞车；② 等 SQLite 读取能力齐了再一起做：把「读不到要说清楚」这件小事拖成跨批 |
| **D65-2** | 三态检测（`jsonl` / `sqlite` / `unknown`），不猜 | 「文件不存在」有多种成因（真没写、路径漂移、换了后端）。压成一态就没法定位 | 只判「存在与否」两态：SQLite 部署会被误报成「会话根本没落盘」 |
| **D65-3** | 检测到 `sqlite` ⇒ 结果 = `{ ok: false, kind: 'sqlite', reason: 含「未验」}` | 与批 62 FR-5 同口径：无证据不得升级为断言 | 抛错：会诊会因取证失败整条失败，方向反了（取证不该阻断会诊） |

## §五 方案（FR-65-x）

```mermaid
flowchart TD
  A["取证：给 childId + DSH_HOME"] --> B{"会话目录下有什么？"}
  B -- "session.v4.jsonl.zstd" --> C["kind=jsonl ⇒ 解析 request/header ⇒ {ok:true}"]
  B -- ".segments/sessions.sqlite" --> D["kind=sqlite ⇒ {ok:false, reason: 本部署为 SQLite 持久化，证据面未接入 ⇒ 未验}"]
  B -- "都没有" --> E["kind=unknown ⇒ {ok:false, reason: 定位失败（路径漂移 / 尚未落盘）}"]
  C --> F["调用方：模型面读数"]
  D --> G["调用方：**不得**改写免责声明，只追加「证据面未验」"]
  E --> G
```

- **FR-65-1** 新叶子模块 `lib/session-log-evidence.mjs`，导出：`detectPersistenceKind(dir)` · `locateChildSessionLog(home, childId, cwdSlug)` · `readModelSurface(events)`。纯 `node:fs`，零依赖、零网络、零子进程。
- **FR-65-2** 三态检测口径：优先看会话目录下是否有 `session.v4.jsonl.zstd`（`jsonl`）；否则看 `<home>/sessions/.segments/sessions.sqlite` 是否存在（`sqlite`）；都不是 ⇒ `unknown`。**检测失败不抛**。
- **FR-65-3** 负向断言（本批的机验核心）：SQLite 夹具 ⇒ `ok===false && kind==='sqlite' && /未验/.test(reason)`；JSONL 夹具 ⇒ `ok===true`；空目录 ⇒ `kind==='unknown'`。三条各自能红。
- **FR-65-4** 接线点（**本批不落**）：`lib/consult.mjs` 里读 `CHILD_LOG_FILENAME` 的那一段换成该模块；等对方在飞文件空出、并在其 rebase 之上做。本档把接线点写成**明确的一句话**，避免下次重新定位。

## §六 机制伪代码

```js
// @pre  dir 是子会话目录（可能不存在）；home 是 DSH_HOME
// @post 返回 { kind: 'jsonl'|'sqlite'|'unknown', path: string|null }；永不抛
export function detectPersistenceKind(dir) {
  if (!dir) return { kind: 'unknown', path: null }
  const jsonl = join(dir, 'session.v4.jsonl.zstd')
  if (existsSync(jsonl)) return { kind: 'jsonl', path: jsonl }
  const db = join(dirname(dirname(dir)), '.segments', 'sessions.sqlite')
  if (existsSync(db)) return { kind: 'sqlite', path: db }
  return { kind: 'unknown', path: null }
}

// @post 永不抛；sqlite ⇒ ok:false 且 reason 含「未验」
export function evidenceOf(dir) {
  const d = detectPersistenceKind(dir)
  if (d.kind === 'jsonl') return { ok: true, kind: 'jsonl', reason: null, path: d.path }
  if (d.kind === 'sqlite') return { ok: false, kind: 'sqlite',
    reason: '本部署为 SQLite 持久化，模型面证据面未接入 ⇒ 未验（不得据此宣称只读生效）', path: d.path }
  return { ok: false, kind: 'unknown', reason: '会话落盘定位失败（路径漂移或尚未落盘）⇒ 未验', path: null }
}
```

## §七 状态与 schema、边界

- **schema**：不新增任何持久化字段；返回对象是**加性**的 `{ ok, kind, reason, path }`，只进会诊 digest 的如实声明段。
- **与批 61 的边界**：`lib/consult.mjs` 归对方在飞；本批**只落新文件 + 新测试**，一行不改对方文件。
- **边界**：目录不存在 / 权限拒绝 / 符号链接 —— 一律落 `unknown`，不抛、不猜；`sqlite` 与 `unknown` 的文案必须可分。
- **失败方向**：取证失败 ⇒ 会诊**继续**（不阻断），但声明里必须出现「证据面未验」。

## §八 防偏离（验收）

| # | 验收项 | 层 | 判据 |
|---|---|---|---|
| 1 | AC-65-1 JSONL 正控 | T1 | 夹具目录含 `session.v4.jsonl.zstd` ⇒ `ok===true && kind==='jsonl'` |
| 2 | AC-65-2 SQLite 负控 | T1 | 夹具含 `.segments/sessions.sqlite` ⇒ `ok===false && kind==='sqlite'` 且 `reason` 含「未验」 |
| 3 | AC-65-3 未知态 | T1 | 空目录 ⇒ `kind==='unknown'`，且**不等于**前两态（三态可分） |
| 4 | AC-65-4 不抛 | T1 | 目录不存在 ⇒ 返回 `unknown`，不抛 |
| 5 | AC-65-5 零依赖 | T1 | 仅 `node:fs` / `node:path`；`dependencies/devDependencies` 仍两空 |

**负向断言**：把 FR-65-2 的 sqlite 分支删掉 ⇒ AC-65-2 必红；把三态压成两态 ⇒ AC-65-3 必红。

## §九 接线点（批 65 不落；**批 68 已落**，见本节末）

`lib/consult.mjs` 的证据段：从 `CHILD_LOG_FILENAME` 常量（`:1011`）到「读日志取 `request/header`」的那一小段。接法：把「按文件名硬读」换成 `evidenceOf(childDir)`；`sqlite` / `unknown` 时把 `reason` 并入 digest 的如实声明段，并**跳过**免责声明改写。

**批 68 落点（2026-12-13 · FR-68-4）**：接线已落，形状 =「前接 + 分流」——

- `lib/consult.mjs` 顶部**别名导入** `locateChildSessionLog as locateChildEvidenceDir` / `evidenceOf` / `SQLITE_EVIDENCE_REASON` / `UNKNOWN_EVIDENCE_REASON`（别名是硬要求：本文件自己有一个同名私有 `locateChildSessionLog`）；
- 新增私有 `readChildEvidence(deps, childId, cwd)`（[2026-12-13-batch68-design.md](./2026-12-13-batch68-design.md) §六 伪代码逐形）：整段 `try/catch` ⇒ 任何异常按 `unknown` 处理并给 `UNKNOWN_EVIDENCE_REASON`；
- 消费点 = `readChildTurnEndReason` 与 `childFailureEvidence`：后者把非 `jsonl` 的模块 `reason` 写进 digest 的失败证据行，措辞为「子代理面未验（…）」——**不**借用 `child session turn/end` 标签（那是真读到 turn/end 时才成立的措辞）；
- `readChildSessionLogText` 的既有导出与 `lib/eng.mjs` 的调用**未动**（本文 §三 非目标 ② 的口径不变）；
- 测试腿并入既有 `test/consult.test.mjs` 块（零新增顶层 `test(`）：三态各一条 + jsonl 逐字回归 + 异常不抛。
