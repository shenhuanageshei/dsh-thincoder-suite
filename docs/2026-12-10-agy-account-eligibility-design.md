# 设计：agy 失败面区分（账号验证 / 代理 / 其他）

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-10
- **状态**：待评审
- **批次**：批 59
- **需求档**：[2026-12-10-agy-account-eligibility-requirements.md](./2026-12-10-agy-account-eligibility-requirements.md)

## §一 背景

2026-12-10 真机：账号被 Google 判定需要验证（Cloud Code API 403 `VALIDATION_REQUIRED`），但插件与 agy 都只给笼统文案 —— 用户被误导去查代理，实际是账号侧。

## §二 问题（现象 + 根因）

**2.1 错误面被压平**

- `lib/antigravity-adapter.mjs:95-109` 的 `ANTIGRAVITY_ERROR_CODES` 无「账号需验证」项；
- CLI 失败统一落 `PROCESS_ERROR`，其用户文案（`lib/antigravity-adapter.mjs:344`）写「常见：模型、鉴权、网络」——把四类原因混成一句。

**2.2 修复入口丢失**

- agy 只在**日志文件**里写完整 `validation_url`（`"reason": "VALIDATION_REQUIRED"` + `"validation_url": …`）；
- 插件未传 `--log-file`，因此拿不到 URL，只能把 `Verify your account to continue.` 这句原始文本塞进诊断。

**2.3 代理与账号被混淆（实测三态对照）**

| 场景 | 结果 |
|---|---|
| 死端口代理 | 同一句 `not eligible`（**不是**连接错误） |
| 不设代理 | 同一句 |
| 正常代理 | 同一句 + 验证链接 |

⇒ 该失败**发生在鉴权之后**，与代理无关；把两者混为一谈会让用户查错方向。

## §三 目标与非目标

**目标**：失败面可分（账号 / 代理 / 其他）；账号类失败把验证链接抄进诊断。

**本批明确不做**：`AGY_LLM_GATEWAY_PROXY_URL` 注入（二进制里确有该变量，但语义无官方说明；需求档未提 ⇒ 移出范围，留后续批单独评估）。
**非目标**：自动打开浏览器；预检账号资格；改既有代理错误码语义。

## §四 决策与理由

**D1 — 新增错误码 `ACCOUNT_VALIDATION_REQUIRED`（而非复用 PROCESS_ERROR）**

- 为什么：下游（advisor / 会诊 / eng_coder）需要据此给出**不同处置建议**；复用会让「看 code 就能分流」失效。
- 否决：**B1 只在 userMessage 里加一句**（code 不变 ⇒ 机器不可判别，做不到 US-1 的可测性）。

**D2 — 判定用「本地文本分类」纯函数，不新增网络/子进程**

- 签名：`classifyAntigravityFailure(text) -> { code, matched }`；
- 规则（**单一清单**，按序、命中即返回；AG-38 与本节逐字一致）：
  1. 文本匹配 `/VALIDATION_REQUIRED|Verify your account|Eligibility|not eligible|validation_url/i` ⇒ `ACCOUNT_VALIDATION_REQUIRED`
  2. 否则 ⇒ `PROCESS_ERROR`（**含无日志的 `agy models` 路径** —— 该路径只有短句 `not eligible`，故规则 1 必须覆盖它）
- 说明：`validation_url` 与前三者是**同一份证据**（403 响应里同时出现），故并入规则 1；这样即使 agy 只打了 URL 没打短句也能分类。
- 为什么纯函数：可夹具测试（N-2）、零副作用（N-1）。

**D3 — 任务运行期传 `--log-file`，只在失败时读取并提取 URL**

- 位置：`lib/antigravity-adapter.mjs` 的任务 spawn 处（与 `--print` 同一参数组）；
- **生命周期（评审 🟡#4 要求定死）**：
  1. 每次运行 `await mkdtemp(join(tmpdir(), "agy-log-"))` 建**独占目录**（并发不撞名）；
  2. 日志路径 = `<该目录>/run.log`，以 `--log-file` 传入；
  3. 结果结算后 `try { 读日志 } finally { rm -rf 该目录 }` —— **成功/失败/异常三态都删**；
  4. 读取**有界**：只读文件末尾 256 KiB（`stat` 后 `read(..., { start: max(0, size-262144) })`），避免大日志吃内存；
  5. `mkdtemp` 失败 ⇒ 不传 `--log-file`，判定退回纯文本分类（AG-47 覆盖）。
- 成功后**立即删除**；失败时只提取最后一个 `"validation_url": "..."`（反转义 `\u0026`），随后删除；
- 提取失败 ⇒ **仅账号码**路径会带 `validation_url=(unavailable)`；`PROCESS_ERROR` 路径**不写** URL 段（与 §六 契约表一致）。
- 否决：**B2 解析 stdout**（agy 只打印短句，无 URL）；**B3 常驻保存日志**（违反 N-3 与既有「不留全量日志」口径）。

**D4 — 本批不做（评审 🔴#1 后移出）**

`AGY_LLM_GATEWAY_PROXY_URL` 在 agy 二进制里存在，但语义无官方说明、需求档也未提 ⇒ **移出本批**，留后续批单独评估（不在本批新增任何配置键）。

## §五 方案（FR-x）

| FR | 内容 | 验收 |
|---|---|---|
| **FR-1** | 新增 `ACCOUNT_VALIDATION_REQUIRED` 错误码 + 用户文案（明确「账号」且不指向代理） | AG-38 / AG-39 |
| **FR-2** | `classifyAntigravityFailure` 纯函数接入 CLI 失败路径（含 `agy models` 探测） | AG-40 / AG-41 |
| **FR-3** | 运行期 `--log-file` + 失败时提取 `validation_url` 写入诊断 | AG-42 / AG-43 |
| ~~FR-4~~ | ~~`gatewayProxyUrl` opt-in 注入~~ **移出本批**（评审 🔴#1：需求档无此条，且变量语义未验证）—— 记入 §三 非目标与后续批 |  — |

## §六 机制伪代码

```js
/** D2 @pre text 可为空 @post 纯函数，无副作用 */
function classifyAntigravityFailure(text) {
  const s = String(text ?? "")
  if (/VALIDATION_REQUIRED|Verify your account|Eligibility|not eligible|validation_url/i.test(s)) return { code: "ACCOUNT_VALIDATION_REQUIRED", matched: "eligibility" }
  return { code: "PROCESS_ERROR", matched: null }
}

/** D3 @pre logPath 存在且已写 @post 返回 URL 或 null，调用方负责删文件 */
function extractValidationUrl(logText) {
  const all = [...String(logText).matchAll(/"validation_url"\s*:\s*"([^"]+)"/g)].map((m) => m[1].replace(/\\u0026/g, "&"))
  return all.length > 0 ? all[all.length - 1] : null
}
```

**诊断与文案契约（评审 🔴#3 要求定死）**

| 输出面 | 精确内容 |
|---|---|
| 信封 `code` | `ACCOUNT_VALIDATION_REQUIRED` |
| `diagnostics` 末尾追加 | `phase=eligibility` · **`validation_url=<URL>`**（与需求 US-2 逐字一致）；提取不到 ⇒ `validation_url=(unavailable)` |
| `userMessage` | `agy 账号需要验证（不是代理问题）：请在浏览器打开 <URL> 完成验证后重试`；URL 缺失时改为 `agy 账号需要验证（不是代理问题）：请在浏览器完成 Google 账号验证后重试（可用 agy usage --log-file <路径> 自查验证链接）` |
| `agy models` 探测失败 | 同样走 `classifyAntigravityFailure(stdout+stderr)`；命中账号特征 ⇒ 同一码（**不带 URL**，该探测不传 `--log-file`）⇒ diagnostics 写 `validation_url=(unavailable)` |

| 函数 | 前置 | 后置 |
|---|---|---|
| `classifyAntigravityFailure` | 无 | 恒返回合法 code；不抛 |
| `extractValidationUrl` | 日志文本 | 无 URL ⇒ `null`；多个 ⇒ 最后一个 |

## §七 状态与 schema

| 键 | 类型 / 校验 | 默认 | 谁写 | 谁读 |
|---|---|---|---|---|
| *（本批无新增配置键）* | — | — | — | — |

## §八 防偏离

| 锚 | 断言 | 变异（必须变红） |
|---|---|---|
| **AG-38** | 四类实测文本各自 ⇒ `ACCOUNT_VALIDATION_REQUIRED`：① `VALIDATION_REQUIRED` ② `Verify your account` ③ **`not eligible`**（agy 短句实态）④ `validation_url` | 回到 PROCESS_ERROR ⇒ 红 |
| **AG-39** | 账号类 userMessage 含「账号」且**不含**「代理不通」字样 | 文案混入代理 ⇒ 红 |
| **AG-40** | 死端口代理 ⇒ 仍 `PROXY_UNREACHABLE` 且零子进程（账号分类不得吞它） | 先分类后探活 ⇒ 红 |
| **AG-41** | 任意乱码 stderr ⇒ `PROCESS_ERROR` | 全判账号 ⇒ 红 |
| **AG-42** | 假日志含 2 个 `validation_url` ⇒ 诊断取**最后一个**且已反转义 `\u0026` | 取第一个/不反转义 ⇒ 红 |
| **AG-43** | 运行后日志文件**被删除**（成功与失败两态） | 留档 ⇒ 红 |
| **AG-44** | *(已移出本批，见 §三 非目标)* | — |
| **AG-45** | `agy models` 探测的账号类失败 ⇒ 同一 `ACCOUNT_VALIDATION_REQUIRED` 且 diagnostics 含 `validation_url=(unavailable)` | models 路径不分类 ⇒ 红 |
| **AG-46** | 命中账号码但提取不到 URL ⇒ userMessage 走**兜底文案**（含 `agy usage --log-file`）且不含空 URL 片段 | 拼接出 `undefined` ⇒ 红 |
| **AG-47** | 日志写盘失败（假 fs 抛错）⇒ 判定仍成立（code 正确），仅 `validation_url=(unavailable)` | 因写盘失败而放弃分类 ⇒ 红 |

## §九 边界与失败方向

| 边界 | 行为 |
|---|---|
| 日志提取失败 | 仍报账号码，URL 段写「未能提取」 |
| 日志写盘失败 | 判定退回纯文本分类（不影响 code） |
| 文本同时含代理与账号特征 | 代理探活**先行**：探活失败已返回 `PROXY_UNREACHABLE`，不会走到分类 |
| 历史信封兼容 | 新码加入 `ANTIGRAVITY_ERROR_CODES`；下游按 code 分流，未知码一律按失败处理（既有行为） |

## §十 图示

```mermaid
flowchart TD
  A["代理探活"] --> B{"探活结果"}
  B -- 失败 --> C["PROXY_UNREACHABLE（零子进程）"]
  B -- 通过 --> A2["任务 spawn（带 --log-file）"]
  A2 --> D["agy 运行"]
  D --> E{"退出/输出判定"}
  E -- 成功 --> F["OK + 删除日志"]
  E -- 失败 --> G["classifyAntigravityFailure(stderr + stdout + 日志尾部文本)"]
  G -- 账号特征 --> H["ACCOUNT_VALIDATION_REQUIRED + extractValidationUrl(日志)"]
  G -- 其他 --> I["PROCESS_ERROR"]
  H --> J["删除日志"]
  I --> J
```

## §十一 受影响文件

| 文件 | 改什么 |
|---|---|
| `lib/antigravity-adapter.mjs` | 新错误码；`classifyAntigravityFailure` / `extractValidationUrl`；任务与 models 探测接入；`--log-file` 生命周期（本批**不新增配置键**） |
| *（本批不新增配置键 ⇒ 不碰 `lib/index.mjs` 白名单 / `lib/config-store.mjs` / `lib/client.js`）* | — |
| `README.md` / `CHANGELOG.md` | 说明账号类失败与验证链接的处置路径 |
| `test/agy-failure-classify.test.mjs`（新） | AG-38…AG-43 · AG-45…AG-47 |
| `test/antigravity-agy.test.mjs` | 既有夹具适配新码（若有断言 PROCESS_ERROR 的账号文本夹具） |

## §十二 实施顺序与验收

1. FR-1 + FR-2（纯函数 + 码表 + 文案）→ AG-38…AG-41。
2. FR-3（日志提取 + 生命周期）→ AG-42 / AG-43。
3. ~~FR-4~~（移出本批）。
4. 定向验收（**不跑全量**）：

```bash
node --test test/agy-failure-classify.test.mjs test/antigravity-agy.test.mjs test/agy-cleanup.test.mjs
node --test test/config-api.test.mjs test/path-kind.test.mjs test/doc-hygiene.test.mjs
```