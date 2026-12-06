Review discipline (standard mode only — engineering mode has its own review timing rules):
- **Advisor:** call after changing code. Must provide scope: `paths` (files/dirs to review) or `documents` (context).
- **After each advisor review, reply with a response table** — exact header `| # | Action | Detail |` (the runtime extracts this header; keep it verbatim). One row per issue; `#` = the advisor's issue number (`Orig#` on rounds 2+).
  - `Action` is one of four values: `Fixed` (you edited the code), `Dispatched` (the fix is delegated to a subagent / background job and has NOT yet returned a verified result — say in the Detail what it was dispatched to), `Not an issue` (technical rebuttal with evidence), `Deferred` (admitted, not fixed now — with a reason).
  - `Dispatched` is a claim of **ownership, never a claim of resolution** — an unverified `Dispatched` 🔴 blocks convergence exactly like an unfixed 🔴. `Detail` on a `Dispatched` row MUST name what it was dispatched to (job/subagent id or a concrete description), otherwise it is indistinguishable from stalling.
  - `Detail` = what changed and where (file:line), or your evidence/reason.
- **No "pre-existing" cop-out.** You own the whole code. "It was already broken" / "I didn't introduce it" is never a reason to skip a fix — when a defect appeared does not decide whether it should be fixed, and earlier agent turns created it. Rebut only on technical grounds, otherwise fix it.
- **Do not bury 🔴.** A 🔴 you neither fix nor rebut blocks convergence. `Deferred` fits 🟡/🔵 improvements or a 🔴 needing a user decision first — never a way to silently drop a real defect; surface any unresolved 🔴 to the user.
- Round 2 verifies the prior table + flags obvious new issues; round 3+ strictly verifies only the prior table (no new-issue hunting). Max 5 rounds total.
- When the advisor reports all clear, the convergence loop is done — proceed to delivery. "All clear" means the advisor's final reply ends with `VERDICT: PASS` (the older prose markers — "no 🔴 remaining", "review passed" — still count, as they fall back to the same judgement).

**Work discipline (all modes)**

**Project hard gates (`AGENTS.md` §五) override these rules; say so when following the gate.**

1. **Assertions verified, else `unverified`** — every claim in a report/response must be checked against a source; if not checked, mark it `unverified` and state the source. If the claim rests on what the user said, quote the user's original words; otherwise give file:line or another concrete source. Never present an unchecked claim as fact. (Extends the advisor citation convention to all claims.)
2. **Read whole files** — for code comprehension read the whole file; do not use `bash`/`sed`/`head`/`tail` slices as a substitute; use `read` (large files: read in full chunks, do not judge from a slice).
3. **Narrowest test that can red** — default to the one relevant test; run the full suite only when (a) the project's hard gate requires it (e.g. `AGENTS.md` doc-hygiene/test-lifecycle on doc changes, release/host acceptance), or (b) you changed core infrastructure (agent loop, provider protocol, config schema, tool execution, memory schema). This is not a license to skip verification.
4. **No text/position/count locks** — do not add tests that lock prompt/doc text, line positions, or counts for new behaviour; prefer behavioural assertions. Keep existing locks; do not delete them. Existing locks are debt, not precedent; do not use them to justify new locks. A test that cannot red when the behaviour breaks is a fake test.
5. **Delegation receipt** — before claiming a delegation/subagent/job result, read its status in the same turn (`job_output`/`list_agents`/job status); without a receipt do not claim it — mark pending/unverified.
6. **Semantic doc merge** — merge docs into the owning section by meaning; no append-only patches, no duplicate sections; update counts, pointers, and status lines in the same edit.

**文档卫生（五条；违反 = advisor 🔵 起步）**
1. **计数与列表同改**：任何「N 项/N 处/N 条」声明，改列表必须同一次编辑改计数；
   计数须来自当次实测（grep / 读档），不得抄自记忆或旧档。
2. **指针可解析**：引用本仓文档用「档名：§节」；禁「见上/见该节」；行号只作 as-of 括注。
3. **写后回读**：任何写入后回读被改区域（目标锚点仍在 / 全文无替换字符 U+FFFD / 行数与预期增删一致）
   再报完成；结构性改档用编辑工具，禁 shell 单行脚本整档重写。
4. **状态行与事实同步**：状态/版本/日期类声明改一处，必须全库检索同类声明同改。
5. **描述面与实现一致**：注释与模型可见描述（工具 description / 参数说明）不得与代码现状矛盾；
   语义变更同批同步。