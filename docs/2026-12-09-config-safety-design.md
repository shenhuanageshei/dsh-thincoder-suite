# 设计：配置保全（合并写）+ 隔离副本体量上限

<!-- doc-shape
count-marks: 项|处|条|档
-->

- **日期**：2026-12-09
- **状态**：会诊 #235 后修订，待复审
- **批次**：批 58
- **需求档**：[2026-12-09-config-safety-requirements.md](./2026-12-09-config-safety-requirements.md)

## §一 背景

两个「用户已经踩到」的缺陷：
1. **保存设置页会删配置**：前端只发 dirty 的节，后端整份替换，未发送的 `antigravityCli` 等节被静默删掉。
2. **大工作区跑不了只读评审**：隔离副本整树拷贝，目标工作区的大量 ignored 文件让拷贝超过调用时限。

会诊 #235 的三份有效意见共同指出：「超限就自动在真实工作区以写模式运行」不是结构性只读，而且事后快照 partial 时仍会失败。父侧复算目标仓为 **8,242 tracked + 2 个非忽略未跟踪文件 / 122,162,009 B**，因此首选**清单驱动真拷贝**，而不是把安全默认改成自动降级。

## §二 问题（现象 + 根因）

**2.1 配置丢失**

- `lib/client.js:527`（as-of `v0.43.33`）：只有 `antigravityDirty` 才把该节放进载荷。
- `lib/index.mjs:1404`（as-of `v0.43.33`）：`saveUserConfig(v.sanitized ?? {})` 整份替换。
- `lib/config-store.mjs` 的 `loadUserConfig` 把缺失、损坏与 I/O 读失败都归一成 `null`，不能直接支撑「损坏备份、不可读零写入」两种相反处置。
- 原子 rename 只保证不写坏文件，不保证 read-modify-write 不覆盖另一客户端刚写入的字段。

**2.2 大工作区隔离失败**

- `lib/antigravity-adapter.mjs` 的 `openIsolatedWorkspace` 用 `fsApi.cp(projectCwd, root, …)` 整树复制；排除表只按 basename，既可能漏掉真正的大目录，也可能误删同名源码。
- `lib/workspace-fingerprint.mjs` 的 Git 脏项上限 2000、非 Git 文件上限 5000；`strictReadOnly` 遇 partial 会失败。因此「自动 none + strict」不能保证大树最终可用。
- 只按普通文件数做预检会被空目录、慢 I/O 绕过；`readdir` 一次返回整个目录也不是内存有界。

## §三 目标与非目标

**目标**：保存不再误删或旧值复活；大 Git 工作区继续做真副本；非 Git 准入在工作量/字节/时间上有界；超限默认安全；所有排除与降级可见。

**非目标**：按顾问 paths 裁剪评审范围；放宽 none 的 strict 语义；新增跨进程锁；承诺源树并发增长时的事务快照或瞬态绝对磁盘上限；改未知键 400 的写入面。

## §四 决策与理由

### D1 — PUT 改为 user 层深合并，`null` 显式删除

**契约**

| 输入 | 结果 |
|---|---|
| 白名单键缺席 | 保留现网 user 值 |
| 白名单键为 `null`（**仅限 §四 UI 契约表所列层级**：顶层节 / `advisor.<组>.<字段>` / `advisor.<组>.runner.<子键>` / `codexCli.<键>` / `antigravityCli.<键>`；`ledger` 不在本批面） | 删除对应 **user 层覆盖键** |
| 白名单键为 `{}` | 零改动，不删节、不物化空节 |
| 数组 / 标量 | 整体替换；数组不逐索引合并 |
| 非白名单键（含 `null` / 原型键） | 400，盘字节不变 |
| 删除不存在的键 | 幂等零改动 |
| base 有同名键 | 删除 user 覆盖后，effective 回落 base，不是把 effective 设为 null |

- `validateGlobalUserConfig` 对补丁逐层校验，并把合法 `null` 哨兵透传进 `sanitized`；不得用 raw body 绕过校验。
- **撤回整个 merged 再跑现校验器的设计**：legacy/未知键或 provider 注册表变化会永久锁死保存。只校验本次补丁；未触碰的 legacy 键原样保留，运行时沿用既有非法值回落 + 告警。
- 只剪「本次实际删除导致从非空变空」的父对象；既存空对象与删除不存在键不得被顺手清理。
- 项目文档三键的 `""` 不再兼任删除：返回 400 并提示改用 `null`。设置页清空时发 `null`。
- `isPlainObject` 排除 null、数组与非普通原型；`__proto__` / `constructor` / `prototype` 任一层拒绝，merge 再做同一条防御。

**否决备选**：B1 前端总发全量（页面不认识的新键仍会丢）；B2 只补 `antigravityCli`（其他节照样丢）；B3 merged 全量二次校验（legacy 键会锁死）；B4 允许 `""` 与 `null` 都能删（删除哨兵重新分叉）。

**损坏与不可读**

新增 `probeUserConfig()`，既有 `loadUserConfig()` 行为不变：

| state | 触发 | PUT 处置 |
|---|---|---|
| `missing` | 文件 ENOENT | 按 `{}` 合并，不备份 |
| `ok` | 原始字节可读，JSON 与外层形状合法 | 以 `cfg` 合并 |
| `corrupt` | 可读但 JSON 损坏 / 外层或 `.config` 非普通对象 | 先备份原始字节，成功后按 `{}` 合并并 notes 告警 |
| `unreadable` | EACCES/EPERM/EBUSY/其他 I/O、路径不可解析 | 500，零写入、零备份、零覆盖 |

备份与写盘顺序：同目录 `config.json.bak-<时间戳>-<pid>-<序号>` → `COPYFILE_EXCL` 排他创建 → 权限不比原档宽 → 回读字节与原件完全一致 → 才允许原子保存。任一步失败 = 500，原配置不动。响应只给 `backupPath`，不回显内容；本批不自动删除旧备份。

**乐观并发**

- GET 返回 `revision`（原始文件字节 sha256；missing 用固定 `"missing"`）。
- 设置页 PUT 带 `expectedRevision`；当前 revision 不同 ⇒ **409 + 盘字节不变**，页面刷新后重试。
- PUT 成功返回**合并后的完整 user**与新 revision，不再把补丁冒充全量。
- 旧调用方可省略 expectedRevision，保持兼容但没有冲突保护。probe → revision 复检 → merge → 备份 → save 在同进程同步临界区内完成。
- 跨进程复检与 rename 之间仍有小窗口，本批不做锁级线性一致。
**设置页清空交互（UI 契约）**

保存按钮与 dirty 交互不变，只改 `draftToPayload` 的空值映射；不新增整节清空按钮。

| 表单区域 | 清空时发送 |
|---|---|
| 顶层 `engCoderMaxTokens` / `engCoderEffort` / `dshBackgroundTimeoutMs` / `consultTimeoutMs` / `engTokenTtlMs` | 对应键 `null` |
| `advisor` 的 `maxOutputTokens` / `contextTokens` / 三个项目文档键 | 对应键 `null` |
| `advisor.round1` / `convergence` | `provider` / `model` / `effort` / `timeoutMs` / `runner`；CLI 行内 `runner.model` / `runner.effort` 同样发嵌套 `null` |
| `codexCli` | `executable` / `proxyMode` / `proxyUrl` / `agentsMdPolicy` / `model` / `defaultTimeoutMs` / `idleTimeoutMs` / `engCoderRunner` / `budgetCapMs` / `maxConcurrent` |
| `antigravityCli` | `executable` / `proxyUrl` / `model` / `effort` / `agentsMdPolicy` / `isolation` / `proxyProbeTimeoutMs` / `defaultTimeoutMs` / `idleTimeoutMs` / `maxConcurrent` |
| `ledger.copyTemplate` | **本批不改**：空/纯空白仍按现行为 400（C-L3/C-L4 镜像锁原样）；要清空请删该键的 user 覆盖（手编）。`ledger` 的 null 清空留后续批，`lib/ledger-config-text.mjs` 不在本批改动面 |

布尔键永不清空；`idleTimeoutMs: 0` 是合法关闭而非空值。

**runner 切换契约（评审第 2 轮 🔴#3 的补丁）**

| 场景 | 契约 |
|---|---|
| 从 CLI runner 切回 `dsh` | UI 发 `{ "runner": "dsh" }`；**`sanitizeGroup` 必须把 `"dsh"` 写进 `sanitized`**（当前 `lib/index.mjs:962-966` 会丢弃它 ⇒ 深合并下永远切不回）。同时 UI 发新 `provider`/`model` |
| 跨 kind 切换（`codex-cli` ↔ `antigravity-cli`） | **整体替换 runner 对象**（旧 kind 的专属字段 `sandbox`/`executable`/`proxy` 必须丢弃） |
| **同 kind** 且含嵌套 `null`（如 `{kind:"antigravity-cli", model:null}`） | 先取旧 runner，**删掉 `null` 键**，其余字段合并；结果必须仍含 `kind` |
| 实现口径（消除 AG-35 与「同 kind 嵌套 null」的冲突） | `mergeForSave` 对 `runner` 键一律走 `mergeNode`：`incoming.kind !== existing.kind`（含未设→CLI）⇒ `mergeNode({}, v)`（**整替且剥 null**）；相同 ⇒ `mergeNode(prev, v)`（递归合并 + null 删除）。两者互斥且覆盖全部输入 |
| `null` 透传层级（实现必须逐层放行） | ① 顶层节：`antigravityCli`/`codexCli`/`advisor`…；② `advisor.<组>.<字段>`；③ `advisor.<组>.runner.<子键>`；④ `antigravityCli.<键>`/`codexCli.<键>`；⑤ `ledger` **不在本批面**（见 UI 契约表）。以上白名单外的 `null` ⇒ 400 |
| 嵌套 `null`（如 `runner.model: null`） | `validateAdvisorGroup` 必须先有 `kind` 再校验；带 `kind` 时允许 `null` 删除该字段；`{ model: null }` 无 `kind` ⇒ 400（`lib/codex-adapter.mjs:228` 现状，保持） |
| `runner` 未知子键 | 400（与顶层未知键同口径） |

> 受影响文件补：`lib/index.mjs`（`sanitizeGroup` 放行 `"dsh"`）· `lib/codex-adapter.mjs`（`validateAdvisorGroup` 的 null/未知键口径需与本节一致）· `lib/config-store.mjs`（`mergeForSave` 的 runner 整替特例）。dirty 节所有字段被清空时也必须发送含 null 的节对象。

### D2 — Git 仓优先清单驱动真拷贝

`isolation:"copy"` 先构造 `WorkspaceCopyPlan`，再决定复制或拒绝：

1. **Git 清单**：在共享 5s deadline 内取 repo root / cwd prefix，再取 `git ls-files --full-name -z --cached --others --exclude-standard -- .`。
   - 清单 = 当前 cwd 下的 tracked ∪ 非忽略未跟踪文件；ignored 文件不进入副本。
   - 将 repo-root 相对路径归一成 cwd 相对；拒绝绝对路径、`..` 逃逸与畸形记录。
   - tracked 的 `build/dist` **按内容保留**，不按名字删；显式 `isolationExcludes`、基础设施排除与顶层规则档过滤仍生效。
   - 以有界并发逐文件 mkdir + copyFile，不整树 `fs.cp`。复制前后用 lstat 累计实际字节；超限即停止新任务、等待已启动的有界任务收尾、清掉半成品。
   - 链接不跟随。内部相对链接只有目标也在清单时才保留；外部、绝对或目标缺失链接跳过并列 `skippedLinks`。
   - **清单里有、磁盘上却没有**（Git 已删未暂存 `ENOENT`）⇒ 跳过该条并计入 `missing` 计数（**不是**失败）；
   - **子模块 gitlink**（复制时 `EISDIR`）⇒ 按目录跳过并计入 `skippedGitlinks`（不递归进子模块）。
   - 上述两类计数进诊断与任务正文（AG-33 同口径：不许静默缩小评审面）。
2. **明确非 Git**：走 D3 的流式测量 + 同源整树拷贝。
3. **Git 命令失败/超时/输出超限**：返回 `unknown`，执行 D4 策略；不再对一个已知 Git 大树另做昂贵全遍历。

阈值恰好相等仍复制，任一 +1 为 over。清单档的 ignored 排除、实际文件数/字节与自定义排除必须进诊断；任务正文也明确「ignored/自定义排除不在副本，不得声称已评审这些路径」。

**否决备选**：B5 所有仓继续整树 cp（目标仓实测不可用）；B6 一律自动 none（无同意削弱安全且 partial 仍失败）；B7 只用 `git worktree`（看不到未提交/未跟踪改动）；B8 解析 .gitignore 自己实现 glob（交给 git，避免跨平台语义重写）。

### D3 — 非 Git 兜底：流式有界测量 + 同源排除

`measureWorkspace` 用 `opendir/read` 逐条读，不把整目录条目一次性装入内存：

- `work`：每返回一个 Dirent 就 +1（含目录、排除项、空目录），`work > maxWork`（`maxWork = maxFiles * 4`，独立于 `files` 的常数倍上界） 即 over，防空目录绕过。
- `files`：只数非排除普通文件；`files > maxFiles` 即 over。
- `bytes`：普通文件 lstat 求和；`bytes > maxBytes` 即 over；stat 失败记 partial，不按 0 静默通过。
- **固定 5000ms 测量预算 + signal**：每次 opendir/read/lstat 都受剩余 deadline 约束；超时 over，abort 返回 ABORTED，二者都不得启动 cp/任务子进程。
- 根不可读 = unknown；子目录/read/lstat 失败 = partial。两者都执行 D4，不再假装「保守 = 继续拷贝」。
- 未超阈值后用同一 `shouldCopySource` 谓词与阈值执行 cp；filter 内继续计数，源树增长导致 over 时中止并清理。

**排除表**

| 类别 | 默认 |
|---|---|
| 基础设施（任意深度，不可覆盖） | `node_modules` / `.git` / `.thincoder` |
| 通用产物（仅工作区根） | `build` / `dist` |
| 高置信产物（任意深度） | `ci-out` / `coverage` / `.next` / `.nuxt` / `.turbo` |
| `out` | **不再默认排除** |
| 顶层规则档 | 既有 `AGENTS.md` / `CLAUDE.md` 行为不变 |

`antigravityCli.isolationExcludes` 是**自定义任意深度排除**，整体替代默认产物表；`[]` = 无默认/额外产物排除，基础设施仍排除。Windows 名字比较 case-fold，POSIX 精确比较。测量与 cp 消费同一 Set/谓词，不各写一套。

### D4 — 超限默认 fail-closed，显式授权才可降级

新增 `antigravityCli.isolationOverLimit: "fail" | "allow-none"`，默认 `fail`：

- `fail`：over / unknown / partial ⇒ `WORKSPACE_ISOLATION_UNAVAILABLE`，诊断含原因、实测读数与开启办法；零任务子进程，绝不改跑真实工作区。
- `allow-none`：才允许 `{requested:copy, effective:none}`，强制 strictReadOnly；`userMessage` 明确「未隔离、写模式、仅事后检测」，诊断固定前段 `isolation=auto-degraded`。
- 显式 `isolation:"none"` 完全跳过清单/测量，沿用既有 `isolation=degraded`。
- **不放宽事后判定**：allow-none 后快照 partial/失败仍返回 `STRICT_READ_ONLY`。验收同时覆盖 clean 成功与 partial 失败，不能只查标记。

**409 响应体与客户端契约（评审第 4 轮 🟡#4）**

| 项 | 契约 |
|---|---|
| 响应体 | `{ ok: false, code: "CONFIG_STALE", expectedRevision, currentRevision }` —— **机器判别用 `code`**，不靠 HTTP status 文案 |
| `lib/client.js` | `fetchJson` 现在**丢弃 HTTP status**（`:107`）⇒ 改为返回 `{ status, body }`；`status === 409 && body.code === "CONFIG_STALE"` ⇒ 刷新草稿 + 提示「配置已被其他会话修改，已刷新，请重试」 |
| 旧 C-L4 字面断言 | `test/config-api.test.mjs:560` 断言响应文案/形状 ⇒ §十一 已注明同步 |

## §五 方案（FR-x）

| FR | 内容 | 验收 |
|---|---|---|
| **FR-1** | user 层深合并 + null 删除 + 设置页清空 + revision + 损坏恢复（D1） | AG-17…AG-19 / AG-24…AG-26 / AG-30…AG-32 |
| **FR-2** | Git 清单副本 + 非 Git 流式有界准入 + 显式超限策略（D2/D4） | AG-20 / AG-21 / AG-23 / AG-28 / AG-29 |
| **FR-3** | 同源排除、tracked 源码保留、排除面可见（D3） | AG-21b / AG-21e / AG-22 / AG-27 / AG-33 |
## §六 机制伪代码

```js
/** @pre incoming 已过白名单校验；普通对象不含原型键
 *  @post 未触碰分支不改；onlyDeletes 对不存在目标为零改动；只剪本次实际删空的父对象 */
function mergeNode(existing, incoming) {
  const out = isPlainObject(existing) ? { ...existing } : {}
  let deleted = false
  for (const [k, v] of Object.entries(incoming)) {
    if (v === null) {
      if (hasOwn(out, k)) { delete out[k]; deleted = true }
      continue
    }
    // ★ 评审第 4 轮 🔴#1：`runner` 键特例——跨 kind 整替，同 kind 才递归合并 + null 删除。
    //   缺此分支 ⇒ `codex-cli`→`antigravity-cli` 会残留旧 kind 专属字段（AG-35 红）。
    if (k === "runner" && isPlainObject(v)) {
      const prev = isPlainObject(out[k]) ? out[k] : null
      const sameKind = prev && typeof prev.kind === "string" && prev.kind === v.kind
      // ★ 评审第 5 轮 🔴：整替分支也必须走 mergeNode —— `{ ...v }` 会把 `null` 键原样落盘
      //   （如 `{kind:"antigravity-cli", model:null}` ⇒ 写成 `model:null`），且浅拷贝共享子对象。
      out[k] = mergeNode(sameKind ? prev : {}, v).value
      continue
    }
    if (isPlainObject(v)) {
      const before = isPlainObject(out[k]) ? out[k] : null
      if (before === null && onlyDeletes(v)) continue
      const r = mergeNode(before ?? {}, v)
      if (r.deleted) {
        if (before && Object.keys(before).length > 0 && Object.keys(r.value).length === 0) delete out[k]
        else out[k] = r.value
        deleted = true
      } else if (!onlyDeletes(v)) out[k] = r.value
      continue
    }
    out[k] = v // 数组与标量整体替换
  }
  return { value: out, deleted }
}

/** Git 可用且清单在门内 ⇒ 逐文件复制；明确非 Git ⇒ 流式兜底；Git 异常 ⇒ unknown */
async function buildWorkspaceCopyPlan(cwd, limits, deps) {
  const git = await tryGitManifest(cwd, limits, deps) // tracked + others --exclude-standard
  if (git.ok) return boundedManifestPlan(git.paths, limits, deps)
  if (git.notRepo) return measureStreamingTree(cwd, limits, deps)
  return { kind: "unknown", reason: git.error }
}

/** @post 每轮最多发起一个受 deadline 约束的 fs 操作；return/throw 前 best-effort close */
async function measureStreamingTree(root, { maxFiles, maxBytes, excludes }, deps) {
  // ★ 评审第 3 轮 🔴#2：`work`（遍历条目数）与 `files`（计入副本的文件数）**必须各用各的上界** ——
  //   目录、排除项、符号链接都计入 work，若共用 maxFiles，任何带子目录/排除目录的树都会误判超限。
  const maxWork = maxFiles * 4
  let work = 0, files = 0, bytes = 0, skippedDirs = 0
  const deadline = now() + 5000
  const stack = [{ path: root, root: true }]
  while (stack.length) {
    if (signal.aborted) throw aborted()
    const item = stack.pop()
    const dir = await opendirWithDeadline(item, deadline)
    try {
      while (true) {
        const e = await readWithDeadline(dir, deadline)
        if (!e) break
        if (++work > maxWork) return over("work", { work, files, bytes, maxWork })
        const p = join(item.path, e.name)
        if (!shouldCopySource(root, p, excludes)) continue
        if (e.isSymbolicLink()) continue
        if (e.isDirectory()) { stack.push({ path: p, root: false }); continue }
        if (++files > maxFiles) return over("files", { work, files, bytes })
        const st = await lstatWithDeadline(p, deadline) // 失败 ⇒ partial，不按 0
        bytes += st.size
        if (bytes > maxBytes) return over("bytes", { work, files, bytes })
      }
    } finally { await bestEffortClose(dir) }
  }
  return { kind: "tree", work, files, bytes, skippedDirs }
}
```

| 函数 | 前置 | 后置 |
|---|---|---|
| `mergeForSave` | incoming 已过补丁校验 | 未发送键保留；null 删除；空对象零改动；不剪既存空对象；不污染原型 |
| `probeUserConfig` | 路径可解析则读原始字节 | missing/ok/corrupt/unreadable 四态可分；ok 才给 cfg |
| `buildWorkspaceCopyPlan` | copy 模式、代理预检已过 | Git 清单/非 Git tree/unknown 三态可分；同一路径口径与阈值 |
| `measureStreamingTree` | 明确非 Git | 条目、文件、字节、时间、abort 有界；失败不静默按 0；不启动任务子进程 |

## §七 状态与 schema

四个新键都在 `antigravityCli` 节内，进 `ANTIGRAVITY_CLI_FIELDS` / config-store 白名单，**不进 topAllowed**；本批不把它们加进设置页。

| 键 | 类型 / 校验 | 默认 | 谁读 |
|---|---|---|---|
| `isolationMaxFiles` | 整数 1..1,000,000；PUT 非法 400，手编非法回落 + warn | 50000（仅限 `files`；`work` 用派生上界 `maxWork = maxFiles * 4`，见 §四 D3） | adapter plan / measure / copy |
| `isolationMaxBytes` | 整数 1MB..10GB；同上 | 536870912 | 同上 |
| `isolationExcludes` | 最多 32 项，每项 1..64 字符单段目录名；拒空白、`.`、`..`、分隔符、NUL；去重按平台大小写规则 | undefined = 内置产物表；`[]` = 无产物排除 | shouldCopySource 单一谓词 |
| `isolationOverLimit` | 闭集 `fail` / `allow-none` | `fail` | over/unknown/partial 决策 |

内部状态：

| 状态 | 字段 | 谁写谁读 |
|---|---|---|
| `probeUserConfig` | state / cfg / raw / path / error | config-store 写，PUT handler 读 |
| API revision | GET `revision`；PUT `expectedRevision`；成功响应新 revision | config-store 计算，client 保存/回读 |
| `WorkspaceCopyPlan` | kind / files / bytes / work / excludes / ignored / reason | adapter 构造，openIsolatedWorkspace 与诊断读 |
| 隔离结果 | planKind / autoDegraded / measurement / excluded / skippedLinks | open 写，runReadOnly 拼任务正文与信封 |
## §八 防偏离

| 锚 | 行为断言 | 变异必须红 |
|---|---|---|
| **AG-17** | 只发 advisor 补丁，antigravityCli 与其他未触碰键深相等；PUT.user 是完整 user，GET user/effective 一致 | 整份替换或响应只回补丁 |
| **AG-17b** | 两个同 expectedRevision 的不同节 PUT 不得静默双成功；一成一 409，刷新重试后两节都在 | 不做 revision 复检 |
| **AG-18** | `antigravityCli:null` 删除该 user 节，其余保留；删除不存在键幂等 | 忽略 null |
| **AG-18b** | base/user 同键不同值，删 user 后 effective 精确回落 base | 把 effective 写成 null |
| **AG-19** | 只发改 advisor.round1.effort，runner 与其他组内键保留 | 组级整替换 |
| **AG-20** | Git 清单在门内 ⇒ 真副本、无 auto-degraded、无真实工作区运行 | 一律 none |
| **AG-20b** | over/unknown/partial：默认 fail + 零任务子进程；allow-none 才有 auto 标记与正文；clean 快照可成功，partial 快照最终 STRICT_READ_ONLY | 默认自动降级或只查 diagnostics |
| **AG-21** | 非 Git 未超阈值仍真拷贝；恰好文件/字节上限也拷贝 | 一律降级或 >= 误判 |
| **AG-21b** | 小源码 + 超大 node_modules/dist 排除树不遍历、不误降级 | 测量不套排除谓词 |
| **AG-21c** | 文件很少但字节 +1 超限 ⇒ over；文件数 +1 同理 | 只判一种阈值 |
| **AG-21d** | 内部安全链接目标在清单才保留；外部/断链跳过；测量从不跟随 | stat 跟随链接或内外不分 |
| **AG-21e** | Git 副本集 = 清单经既定规则过滤后的精确集合；force-added dist 在，ignored 哨兵不在，未提交与非忽略未跟踪在 | 改回整树或按名删 tracked |
| **AG-22** | 非 Git 根 build/dist 排除；src/build、packages/out 与根 out 保留 | 任意深度一刀切或仍默认排 out |
| **AG-22b** | Windows 根 Dist 与 dist 同判；POSIX 大小写规则不变 | 全平台大小写敏感 |
| **AG-23** | 假 fs 的大量空目录/单目录大量条目/慢或永不返回的 read/lstat/abort：操作与墙钟有界，cp 与任务子进程零调用 | 只数文件、无 deadline、readdir 整目录 |
| **AG-23b** | 测量后、拷贝中增长到超限 ⇒ 停止、清理半成品、执行 D4 | 只做预检，cp 无阈值 |
| **AG-24** | `{config:{}}` 与 `{advisor:{}}` 都 200 且盘字节不变 | 空对象删整节/整档 |
| **AG-25** | 未知键 + null、任意层原型键 ⇒ 400 + 盘不变 | 把未知 null 当删除或放过原型键 |
| **AG-26** | 嵌套 null 只删目标；只剪本次从非空变空的父；既存空对象保留；runner.model/effort 可清 | 全树剪空或 null 被 sanitizer 吃掉 |
| **AG-26c** | UI 可清字段逐参数「先写值 → 清空 → 保存」后 user 键消失；未触碰字段不误删；idle=0 保留 | 恢复 truthy-only/空串不发送 |
| **AG-27** | 自定义 `["dist"]` 替代默认产物表；`[]` 无产物排除；基础设施三项始终排除 | 追加默认、空数组恢复默认、允许覆盖基础设施 |
| **AG-28** | 根不可读 unknown、子目录/lstat partial；默认 fail，allow-none 才降级，绝不按 0 通过 | 失败按 0 或继续 cp |
| **AG-29** | 四新键 PUT 值域、运行时回落、topAllowed 不扩、Windows 去重规则 | 三处白名单漂移或接受非法值 |
| **AG-30** | corrupt 先备份原始字节并回读一致再写；notes/backupPath 可见；missing 不备份 | 无备份覆盖或备份内容不一致 |
| **AG-30b** | EACCES/路径不可解析/备份失败 ⇒ 500、原字节不变、不覆盖 | 把 unreadable 当 corrupt 或备份失败仍写 |
| **AG-31** | 现网 legacy 未知键存在时保存合法补丁成功，legacy 原样，merged 不被 sanitizer 剥掉 | 全量二次校验 500 或净化写盘 |
| **AG-32** | 原型输入被拒/忽略且 `({}).polluted === undefined` | 直接 out[k]=v 无防御 |
| **AG-33** | 任务正文与诊断都列 Git ignored/自定义/默认排除及有界计数；副本缺路径不被冒充已评审 | 静默缩小评审面 |
| **AG-34** | CLI runner 组发 `{runner:"dsh", provider, model}` ⇒ 文件里该组 runner 为 `"dsh"`（能切回，不残留 CLI 专属字段） | `sanitizeGroup` 丢弃 `"dsh"` ⇒ 红 |
| **AG-35** | `codex-cli` → `antigravity-cli` 切换 ⇒ runner 对象**整替**（旧 kind 的 `sandbox` 不残留） | 递归合并 ⇒ 红 |
| **AG-36** | 项目文档三键发 `""` ⇒ **400**（旧语义翻案）；发 `null` ⇒ 删除且不入 effective | 仍把 `""` 当撤销 ⇒ 红 |
| **AG-37** | `ledger.copyTemplate` 空/纯空白仍 400（本批不改该节） | 误改成 null 清空 ⇒ 红 |

**测试形态**：全部行为断言；假 fs、假 git、假时钟、假子进程，零真实 agy、零出网。每个锚在仓外临时副本做定向变异，记录命中测试与复原 sha；不新增提示词文本、行号、数量锁。
## §九 边界与失败方向

| 边界 | 行为 |
|---|---|
| 旧脚本靠缺席删除 | 有意失效；README/CHANGELOG 迁移为 null |
| 项目文档空串 | 400，提示 null；不再静默 no-op |
| expectedRevision 缺席 | 兼容保存但无冲突保护；UI 必须携带 |
| corrupt 备份成功、保存失败 | 500；原配置仍由原子写保护，备份保留供恢复 |
| Git ignored 文件 | 不进清单副本，正文/诊断可见；force-tracked 文件不受默认产物名影响 |
| Git 命令超时/输出超限 | unknown → D4，不另跑全树扫描 |
| 非 Git 超时 / abort | 超时 over → D4；abort = ABORTED，零 cp/零任务子进程 |
| 显式 none | 跳过所有副本测量；既有 degraded 标注 |
| allow-none + partial | STRICT_READ_ONLY；不把进程退出 0 当成功 |
| 源树复制期间变化 | 复制阶段复检并清理；不声称事务快照或瞬态绝对上限 |
| 跨进程 revision 复检后竞写 | 小窗口保留；不宣称跨进程锁 |

## §十 图示

```mermaid
flowchart TD
  A["PUT /config"] --> B["校验补丁：未知键/旧空串 400 · null 透传"]
  B --> P["probeUserConfig"]
  P --> R{"expectedRevision 匹配?"}
  R -- 否 --> X["409 · 盘零写入"]
  R -- 是 --> S{"state"}
  S -- unreadable --> U["500 · 零写入"]
  S -- corrupt --> C["排他备份 + 回读一致，失败 500"]
  S -- missing/ok --> M["深合并 · null 删除 · legacy 保留"]
  C --> M
  M --> W["原子写 · 返回完整 user + 新 revision"]

  F["只读 copy 任务"] --> G{"Git 清单可用?"}
  G -- 是 --> L["tracked + 非忽略未跟踪 · 逐文件有界复制"]
  G -- 明确非 Git --> T["opendir/read 流式测量 · 同源 cp 复检"]
  G -- 异常 --> O["unknown"]
  L --> Q{"在阈值内?"}
  T --> Q
  Q -- 是 --> I["结构性只读副本"]
  Q -- over/unknown/partial --> D{"isolationOverLimit"}
  O --> D
  D -- fail（默认） --> E["WORKSPACE_ISOLATION_UNAVAILABLE · 零任务子进程"]
  D -- allow-none --> N["真实工作区写模式 + strict · 正文/诊断可见"]
```
## §十一 受影响文件

| 文件 | 改什么 |
|---|---|
| `lib/config-store.mjs` | mergeForSave（含 **`runner` 白名单整替**特例）/ probeUserConfig / revision / 排他备份；四新键 merge 白名单；头注释语义同步 |
| `lib/index.mjs` | validator 透传任意白名单层级 null、旧空串 400、四新键节内校验；**`sanitizeGroup` 放行 `runner:"dsh"`**；PUT probe→revision→merge→backup/save→完整响应；GET revision |
| `lib/index.mjs`（validator 内 `validateAdvisorGroup`，**实为 `lib/index.mjs:553`**） | 补丁面**单独透传** `runner.<子键>: null` 哨兵；`runner` 未知子键 ⇒ **400**。**不得**改运行时行为 |
| `lib/codex-adapter.mjs`（`normalizeRunnerValue`，`:214`；`:248`/`:278` 丢 null） | **不改**它：运行时与 `sanitizeGroup` 共用，改它会污染非补丁路径。补丁面绕开它（见上），运行时维持「丢弃未知/null」现状 |
| `lib/client.js` | 全字段清空发 null、runner 嵌套清空、expectedRevision 携带与 409 刷新；描述注释同步 |
| `lib/antigravity-adapter.mjs` | WorkspaceCopyPlan、Git manifest 逐文件副本、流式兜底、拷贝复检、D4 策略、任务/诊断标注；旧 fail-closed 文案按新默认改口 |
| `cordis.patch.yml` | antigravityCli 四新键与注释；不改 topAllowed 概念 |
| `README.md` | PATCH/null/base 回落/revision 迁移说明；Git 清单与 ignored 语义；四新键与 allow-none 风险 |
| `CHANGELOG.md` · `package.json` | 新版本、语义翻转、定向验证与未跑全量声明；版本由 `npm run release` 收口 |
| `docs/README.md` | 批 58 条目同步 US-1…US-5 / N-1…N-5 / AG-17…AG-33 与新方案 |
| `test/config-safety.test.mjs`（新） | AG-17…AG-33 的行为锚；同提交登记 T-E19 与 test-lifecycle |
| `test/config-api.test.mjs` | D10-12 整替换/空档清空旧断言翻成保留/零改动/null；保留未知键 400 + 盘不变；**`:560`（C-L4 字面）与新增 409 `code` 断言同步** |
| `test/path-kind.test.mjs` | **翻案 T-PK13 / T-PK14c**：旧断言「项目文档键发空串」与「空串/null 均 ok 且不入 sanitized」→ 改为「空串 400 + `null` 透传进 sanitized」 |
| `test/antigravity-agy.test.mjs` · `test/antigravity-runner.test.mjs` · `test/agy-cleanup.test.mjs` | 既有隔离/诊断夹具适配 Git plan 与新标注；默认 fail-closed 旧锚继续有效 |
| `test/guard-e.test.mjs` | T-E19 新档登记与理由 |
| `docs/test-lifecycle.md` | 新档行、实际顶层用例数、批 58 变更记录；数字由当次 fs 实测 |
| `AGENTS.md` | 全仓测试档 40 → 41；改档闸门现有 31 条若实测不变则不改 |
| `docs/2026-09-13-ledger-discipline-design.md` · `docs/2026-09-05-defect-registry.md` | 在原 D10-12/边界段标明批 58 有意翻案及 null 清空理由，不保留互相矛盾的现行描述 |
| `docs/2026-12-08-antigravity-agy-design.md` | 在原隔离决策/边界段标明批 58 Git 清单与显式 overLimit 策略；默认 cp 错误仍 fail-closed |
| `docs/consult-minutes/2026-12-09-consult-235-minutes.md` | §2–§5 处置、实测纠正与不可验面 |

## §十二 实施顺序与验收

1. **FR-1 后端**：merge/probe/revision/backup + validator + AG-17…AG-19 / 24…26 / 30…32。
2. **FR-1 设置页**：完整清空矩阵 + expectedRevision/409 + AG-26c。
3. **FR-2 Git 清单**：manifest、逐文件副本、阈值/abort/链接 + AG-20/21d/21e。
4. **FR-2/FR-3 非 Git**：流式测量、cp 复检、D4、排除可见 + AG-20b/21b/21c/22/23/27/28/33。
5. **文档与登记**：旧决策翻案、README/CHANGELOG、T-E19/test-lifecycle/AGENTS；所有计数当次实测。

**定向验收（禁止全量）**：

```bash
node --test test/config-safety.test.mjs test/config-api.test.mjs test/path-kind.test.mjs
node --test test/antigravity-agy.test.mjs test/agy-cleanup.test.mjs test/antigravity-runner.test.mjs
node --test test/doc-hygiene.test.mjs test/test-lifecycle.test.mjs test/guard-e.test.mjs
```

再逐条做定向变异并复原核验；最后 `npm run release`。全量套件不执行、不宣称全量绿；不重启 DSH。发布后真机生效需何时重启由用户另行决定，本批不自行重启。