// client.js — thincoder-suite 设置页「Thincoder」全局配置编辑器（二期，docs/2026-09-02-settings-ui-design.md §3.3）。
// 手写 CJS bundle（零构建）：以 dsh-client-modules 契约的 wrapper 形态注册（实施确认项 3 实证：
// 对照 dsh-super-injector 产物头部——window.__ModuleLoader__.load({id, factory})，factory(require)
// 返回 { inject, apply }）。React 经模块表 seed（web 壳 staticModules：react / react/jsx-runtime，
// dsh-web-frontend dist 实证）require——手写 React 组件零 tsdown。
//
// - inject = 服务名声明（apply 用到的 ctx 服务：slots / connection —— 与 ui-settings-models 的
//   exports.inject 形态一致；connection.api 提供官方 RPC llm.providers/llm.models（实施确认项 5：
//   不可用时降级文本输入 + 提示））。会话 id **不在 inject 里**：走宿主 props 的 `props.sessions` /
//   `props.useSessions` kit hook（主源，缺席降级——见 ThincoderPage 的注释；实施确认项 4）；
//   取不到 → 「复制 advisor_config 命令」文本框降级。
// - 注册：ctx.slots.inject('settings.section', () => ctx.slots.register({name, id:'thincoder',
//   order:40, label:()=> 'Thincoder', inject: () => ({ api, sessions })}, ThincoderPage))。
// - 页面数据流：进入 fetch('/thincoder-suite/api/config') → 表单（base/user/effective 来源标注）；
//   保存 PUT /config（校验内联报错）；恢复默认 DELETE /config；会话视图 GET /session?sessionId=，
//   应用到当前会话 POST /apply-session，恢复会话默认 DELETE /session。
// - 样式极简：只加一块 scoped <style>（thincoder-settings 前缀），继承设置面板容器。

window.__ModuleLoader__.load({
	id: "@dsh-external/dsh-thincoder-suite",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		//#region 依赖（seed 词，见 dsh-web-frontend staticModules：react）
		var React = require("react");
		var useState = React.useState;
		var useEffect = React.useEffect;
		var useCallback = React.useCallback;
		var useRef = React.useRef;
		//#endregion

		var API = "/thincoder-suite/api";
		var EFFORTS = ["off", "low", "medium", "high", "max"];
		var CODEX_PROXY_MODES = ["inherit", "none", "url"];
		var CODEX_AGENTSMD = ["respect", "disable", "clean-cwd"];
		var GROUP_KEYS = ["round1", "convergence"];
		var GROUP_LABEL = { round1: "Round 1（首次全量评审）", convergence: "收敛轮（Round 2+）" };
		var TIMEOUT_MIN = 1000;
		var TIMEOUT_MAX = 3600000;
		// R1 §3.6（D-01）：单次 LLM 输出预算合法区间（与后端 PUT 校验/运行时回落同规则）
		var MAX_OUTPUT_TOKENS_MIN = 4096;
		var MAX_OUTPUT_TOKENS_MAX = 65536;
		// 批 5（FR-CB5）：评审上下文窗口（contextTokens）合法区间——语义 = 模型窗口，
		// 不是判死线（与后端 lib/advisor.mjs 的 ADVISOR_CONTEXT_TOKENS_MIN/MAX 同源同值）
		var CONTEXT_TOKENS_MIN = 16384;
		var CONTEXT_TOKENS_MAX = 4194304;
		// R5 §7.2（D-27 / UI-5）：dsh 后台任务挂死兜底截止合法区间（与后端 PUT 校验同规则）
		var DSHS_BG_TIMEOUT_MIN = 60000;
		var DSHS_BG_TIMEOUT_MAX = 3600000;
		// D-29：两键此前只在 entry base 可改（设置页改不动）——本批并入白名单 + 表单字段。
		// 区间与 lib/config-store.mjs 的 isValidConsultTimeoutMs / isValidEngTokenTtlMs 同规则。
		var CONSULT_TIMEOUT_MIN = 30000;
		var CONSULT_TIMEOUT_MAX = 3600000;
		var ENG_TTL_MIN = 600000;
		var ENG_TTL_MAX = 2592000000;
		// 批 7（D-P4/D-P15）· 批 13（R-6）：三个「项目文档」声明键
		// （advisor.standardsDoc / advisor.documentMapDoc / advisor.criteriaDoc）。
		// 值是**字符串文档路径**，无「合法区间」语义 ⇒ **不加** min/max 常量（对齐既有无区间
		// 标量先例 engCoderMaxTokens）。
		var PROJECT_DOC_KEYS = ["standardsDoc", "documentMapDoc", "criteriaDoc"];
		// 批 36-补2（设计档 docs/2026-10-16-task-ledger-design.md §十七）：个人任务台账三键的表单常量。
		// ★ 这是**浏览器镜像**（形态与理由见下方 ledgerDraftErrors 的档内注释）：本 bundle 无法 import
		//   `lib/tasks.mjs` 的导出谓词（宿主只给 browser 静态模块表：react 等）⇒ 这四个值在后端有**同一
		//   份事实源**，由 `test/config-api.test.mjs` 的 C-L4 腿做**逐夹具行为等值锁 + 字面互锁**
		//   （两边一漂就红）。改这里必须同时看 `lib/tasks.mjs`：
		//   LEDGER_MODE_OPTIONS ⇄ LEDGER_MODES · LEDGER_MAX_DOC_PATHS ⇄ MAX_DOC_PATHS ·
		//   LEDGER_COPY_MAX_CHARS ⇄ isValidCopyTemplate 的长度上限 · LEDGER_DEFAULT_COPY_TEMPLATE ⇄ DEFAULT_COPY_TEMPLATE
		var LEDGER_MODE_OPTIONS = ["standalone", "off"];
		var LEDGER_MODE_LABEL = { standalone: "standalone（启用个人台账）", off: "off（关闭台账分区）" };
		var LEDGER_DEFAULT_MODE = "standalone";
		var LEDGER_MAX_DOC_PATHS = 8;
		var LEDGER_COPY_MAX_CHARS = 500;
		var LEDGER_DEFAULT_COPY_TEMPLATE = "说人话大白话，说清楚前因后果，给建议。";
		// 批36-补4（设计档 docs/2026-10-16-task-ledger-design.md §十九 §19.3）：设置页 4 个 tab。
		// ★ 顺序即展示顺序；首屏 = 常用（用户最常改的模型 / 档位 / 超时都在这里）。
		// ★ 组件 SettingsTabs 是**纯函数**（不持状态）——T-24 在测试里直接调用它断言
		//   「4 个 button[role=tab] + aria-selected 恰一个 true」，无需渲染整页。
		var SETTINGS_TABS = [
			{ id: "common", label: "常用" },
			{ id: "consult", label: "会诊" },
			{ id: "ledger", label: "任务台账" },
			{ id: "advanced", label: "高级" },
		];
		// 批36-补4（§19.5 / 腿 T-25）：时间字段的**单位表**（降序：挑单位时从大到小找第一个能整除的）。
		// 草稿里恒存**毫秒**（与既有校验 / 载荷 / busy 合并保留同一口径）；单位只影响显示与输入换算。
		var TIME_UNITS_SMH = [
			{ key: "h", label: "小时", ms: 3600000 },
			{ key: "m", label: "分钟", ms: 60000 },
			{ key: "s", label: "秒", ms: 1000 },
		];
		var TIME_UNITS_MHD = [
			{ key: "d", label: "天", ms: 86400000 },
			{ key: "h", label: "小时", ms: 3600000 },
			{ key: "m", label: "分钟", ms: 60000 },
		];

		function h(type, props) {
			var children = Array.prototype.slice.call(arguments, 2);
			return React.createElement.apply(React, [type, props || null].concat(children));
		}

		// ★ 批 58（FR-1 / 设计档 §四 D1「409 响应体与客户端契约」）：旧实现只回 body、**丢掉 HTTP status**
		//   ⇒ 客户端无法把 409 CONFIG_STALE 与普通业务失败分开。现在返回 { status, body }。
		function fetchJson(path, init) {
			return fetch(API + path, {
				headers: { "content-type": "application/json" },
				...init,
			}).then(function (r) {
				return r.json().catch(function () { return {}; }).then(function (body) { return { status: r.status, body: body }; });
			});
		}

		/** 同源请求 + 状态/错误归一（body 原样返回，附 status 供 409 判别；机器判别用 body.code）。 */
		function apiCall(method, path, body) {
			// t-55：GET 明确绕过浏览器 HTTP 缓存，保证看板「刷新」/轮询拿到服务端最新 rev 与任务。
			return fetchJson(path, body === undefined ? { method: method, cache: "no-store" } : { method: method, body: JSON.stringify(body) })
				.then(function (r) {
					var b = (r && r.body && typeof r.body === "object") ? r.body : { ok: false };
					if (b.status === undefined) b.status = r ? r.status : 0;
					return b;
				})
				.catch(function (err) { return { ok: false, status: 0, error: String(err && err.message ? err.message : err) }; });
		}

		//#region 来源标注（U2：字段来源 = user 层字段定义 → 全局覆盖；base → entry base；否则回落默认）
		function hasPath(obj, parts) {
			var cur = obj;
			for (var i = 0; i < parts.length; i++) {
				if (!cur || typeof cur !== "object") return false;
				if (!(parts[i] in cur)) return false;
				cur = cur[parts[i]];
			}
			return true;
		}
		function fieldSource(base, user, parts) {
			if (hasPath(user, parts)) return "全局覆盖";
			if (hasPath(base, parts)) return "内置默认";
			return "默认";
		}
		//#endregion

		//#region 批 36-补2：个人任务台账三键的「文本 ↔ 数组」纯函数（设计档 §十七 §17.4 / §17.5 C-L3）
		//
		// ★★ 为什么这里是**镜像**而不是 import（**如实登记的设计缺口**）：本档是手写 CJS bundle，
		//    在浏览器里由 `window.__ModuleLoader__.load({factory})` 装载，factory 收到的 `require`
		//    只认宿主静态模块表（react / react-jsx-runtime 等）——**没有相对路径解析** ⇒ 无法 import
		//    `lib/ledger-config-text.mjs`（同档在 ENG_APP_SERVER_RUNNER_REFUSAL 处已写死这条事实：
		//    「浏览器 bundle 无法 import lib 的 mjs，故此处保留一份字面——两处必须同时改」）。
		//    ⇒ 规则的可执行单一源在 `lib/ledger-config-text.mjs`；这里是它的浏览器镜像，
		//      **行为等值由腿 C-L4 逐夹具机械锁死**（两边任一漂移 ⇒ 该腿红），常量字面亦互锁。
		// ★ 最终裁决永远是后端 PUT（本片段只产出「提前提示」，§17.3 决策 4）。

		/** 路径数组 ⇒ 多行文本（一行一个；空数组 ⇒ 空串）。 */
		function docPathsToText(paths) {
			var arr = Array.isArray(paths) ? paths.filter(function (p) { return typeof p === "string"; }) : [];
			return arr.join("\n");
		}

		/** 多行文本 ⇒ 路径数组（按 \r\n / \n 切、逐行 trim、去空行、保持顺序）。 */
		function textToDocPaths(text) {
			if (typeof text !== "string") return [];
			return text.split(/\r\n|\n/).map(function (s) { return s.trim(); }).filter(function (s) { return s !== ""; });
		}

		/**
		 * 路径清单的「保序去重」（批 44 / 台账 t-8；设计档 docs/2026-10-19-t8-docpaths-mirror-design.md §六）。
		 * ★ 本档是手写 CJS bundle，**无法 import** `lib/ledger-config-text.mjs`（宿主只给 react 等
		 *   静态模块表）⇒ 这里是规则源 `dedupePaths` 的**浏览器镜像**：`Array.from` 稠密化 → 只取字符串
		 *   → trim → 丢空 → **保序去重**（重复项只留首次出现）。改这里必须同改规则源
		 *   （腿 C-L4 行为等值 + T-9f 静态片段锁）。
		 */
		function dedupePaths(paths) {
			var src = Array.isArray(paths) ? Array.from(paths) : [];
			var out = [];
			var seen = new Set();
			for (var i = 0; i < src.length; i++) {
				var p = src[i];
				if (typeof p !== "string") continue;
				var t = p.trim();
				if (t === "") continue;
				if (seen.has(t)) continue;
				seen.add(t);
				out.push(t);
			}
			return out;
		}

		/** 前端**提前提示**（与后端同规则、不同朝向：这里只提示，后端才是裁决）。 */
		function ledgerDraftErrors(draft) {
			var d = draft && typeof draft === "object" && !Array.isArray(draft) ? draft : {};
			var ledger = d.ledger && typeof d.ledger === "object" && !Array.isArray(d.ledger) ? d.ledger : null;
			if (!ledger) return [];
			var errors = [];
			if (LEDGER_MODE_OPTIONS.indexOf(ledger.mode) === -1) {
				// ★ 文案里的闭集按**后端 `LEDGER_MODES` 的顺序**写（`off|standalone`），而**下拉选项**
				//   按「默认值在前」排（`standalone` / `off`，§17.4）——两者顺序不同是**有意的**：
				//   提示语必须与 `lib/ledger-config-text.mjs` 的同一条逐字相同（腿 C-L4 逐夹具比输出）。
				errors.push("ledger.mode 必须是 off|standalone（当前为 " + JSON.stringify(ledger.mode) + "）");
			}
			var paths = typeof ledger.docPathsText === "string" ? textToDocPaths(ledger.docPathsText) : ledger.docPaths;
			if (paths !== undefined && paths !== null) {
				// ★ 批 44（台账 t-8）FR-2：与规则源 `lib/ledger-config-text.mjs` 的 FR-1 **逐字同义** ——
				//   ① 非数组 ⇒ 独立文案；② 计数级（去重后）与 ③ 逐项级走**同一条 `else if` 链**。
				// ★ 为什么 ②/③ 必须短接（修复轮实测）：超上限时规则源的 `isValidDocPathList` 同样判 false
				//   ⇒ 两条独立 `if` 会**同时报两条**（单一源 2 条、镜像 1 条 ⇒ C-L4 红）。
				//   逐项判据用 `Array.from(paths)` **稠密化**：稀疏数组的空洞不得被 `every` 跳过
				//   （与规则源 `isValidDocPathList` 同口径；设计档 §九「稀疏数组 ⇒ 合法性拒」）。
				// ★ 逐项级（③）的**可达面**只有数组侧（批 44 修复轮 2 · 交付代码评审 #4）：文本形态先过
				//   `textToDocPaths`（逐行 trim + 去空行）⇒ 全空白文本得到 `[]` ⇒ 计数 0 且这是**合法**的
				//   ⇒ **0 条错误**；`[" "]` / `[42]` / 稀疏 `Array(9)` 这类不经 `textToDocPaths` 的数组才会到这里。
				if (!Array.isArray(paths)) {
					errors.push("ledger.docPaths 必须是路径清单（一行一个）");
				} else {
					var n = dedupePaths(paths).length;
					if (n > LEDGER_MAX_DOC_PATHS) {
						errors.push("ledger.docPaths 最多 " + LEDGER_MAX_DOC_PATHS + " 条（当前 " + n + " 条）");
					} else if (!(Array.from(paths).every(function (p) { return typeof p === "string" && p.trim() !== ""; }))) {
						errors.push("ledger.docPaths 的每一条都必须是非空路径（不要留只有空白的行）");
					}
				}
			}
			var tpl = ledger.copyTemplate;
			if (!(typeof tpl === "string" && tpl.trim() !== "" && tpl.length <= LEDGER_COPY_MAX_CHARS)) {
				var cur = typeof tpl === "string" ? tpl : "";
				errors.push("ledger.copyTemplate 不能为空且不得超过 " + LEDGER_COPY_MAX_CHARS + " 字（当前 " + cur.length + " 字）");
			}
			return errors;
		}

		/** 草稿 ledger 节 ⇒ PUT 载荷（纯形态转换；非法值**不静默修正**——交给后端拒）。 */
		function ledgerDraftToPayload(ledger) {
			var lg = ledger && typeof ledger === "object" && !Array.isArray(ledger) ? ledger : {};
			return {
				mode: lg.mode,
				docPaths: typeof lg.docPathsText === "string"
					? textToDocPaths(lg.docPathsText)
					: (Array.isArray(lg.docPaths) ? lg.docPaths.map(function (p) { return typeof p === "string" ? p.trim() : p; }) : []),
				copyTemplate: typeof lg.copyTemplate === "string" ? lg.copyTemplate : "",
			};
		}

		/** user 层 ledger 节 ⇒ 表单草稿（缺省/非法 ⇒ 内置默认，§17.4「空态」）。 */
		function ledgerToDraft(src) {
			var lg = src && typeof src === "object" && !Array.isArray(src) ? src : {};
			return {
				mode: LEDGER_MODE_OPTIONS.indexOf(lg.mode) !== -1 ? lg.mode : LEDGER_DEFAULT_MODE,
				docPathsText: Array.isArray(lg.docPaths)
					? docPathsToText(lg.docPaths.filter(function (p) { return typeof p === "string" && p.trim() !== ""; }))
					: "",
				copyTemplate: typeof lg.copyTemplate === "string" && lg.copyTemplate.trim() !== ""
					? lg.copyTemplate
					: LEDGER_DEFAULT_COPY_TEMPLATE,
			};
		}
		//#endregion

		//#region 内联校验（U3，与 host validateGlobalUserConfig 同规则；不重复后端实现）
		// 批 33（FR-1）：codex 行有两族 kind —— `codex-cli`（本地 CLI 子进程，可写）与
		// `codex-app-server`（平台 provider 的 app-server 传输面，**只读**）。二者在 UI 面的「免
		// provider/model 成对」「model/effort 走 codex 下拉」等判定上同族 ⇒ **判定族字面单点化**：
		// 凡「是不是 codex 行」一律经本函数（此前 9 处各写各的 `=== "codex-cli"`）。
		var CODEX_RUNNER_KINDS = ["codex-cli", "codex-app-server"];
		function isCodexRunnerKind(k) { return CODEX_RUNNER_KINDS.indexOf(k) !== -1; }
		// 批 49：antigravity CLI 行（隔离副本 + 写模式；isolation:"none" 才回旧档＝真实工作区 + 事后判定；免 provider/model 成对）。
		var ANTIGRAVITY_RUNNER_KIND = "antigravity-cli";
		var ANTIGRAVITY_EFFORTS = ["off", "low", "medium", "high", "xhigh", "max"];
		function isCliRunnerKind(k) { return isCodexRunnerKind(k) || k === ANTIGRAVITY_RUNNER_KIND; }
		function validateDraft(draft) {
			var errors = [];
			var advisor = draft.advisor || {};
			GROUP_KEYS.forEach(function (gk) {
				var g = advisor[gk] || {};
				// 一期 codex-runner / 批 33 / 批 49：CLI 族的组免 provider/model 成对（model 走对应下拉）
				if (isCliRunnerKind(g.runnerKind)) {
					if (g.runnerKind === ANTIGRAVITY_RUNNER_KIND && g.codexEffort && ANTIGRAVITY_EFFORTS.indexOf(g.codexEffort) === -1) {
						errors.push(gk + ".effort 必须是 " + ANTIGRAVITY_EFFORTS.join("|") + "（antigravity）");
					}
					return;
				}
				// 成对语义与解析链一致：只填一半 = 非法；都不填 = 该组回落（合法）；
				// 清空字段由 draftToPayload 发 null（删除 user 覆盖），此处只拦「只填一半」。
				if ((g.provider && !g.model) || (!g.provider && g.model)) {
					errors.push(gk + " 组：provider/model 必须成对填写（都不填则跟随解析链）");
				}
				if (g.effort && EFFORTS.indexOf(g.effort) === -1) errors.push(gk + ".effort 必须是 off|low|medium|high|max");
				if (g.timeoutMs !== "" && g.timeoutMs !== undefined && g.timeoutMs !== null) {
					var t = Number(g.timeoutMs);
					if (!Number.isFinite(t) || t < TIMEOUT_MIN || t > TIMEOUT_MAX || !Number.isInteger(t)) {
						errors.push(gk + ".timeoutMs 必须是 " + TIMEOUT_MIN + "~" + TIMEOUT_MAX + " 的整数（毫秒）");
					}
				}
			});
			if (draft.advisor && draft.advisor.includeProjectGuide !== undefined && typeof draft.advisor.includeProjectGuide !== "boolean") {
				errors.push("includeProjectGuide 必须是布尔值");
			}
			// R1 §3.6：maxOutputTokens 内联校验（与后端 PUT 校验同规则：4096..65536 整数）
			if (draft.advisor && draft.advisor.maxOutputTokens !== "" && draft.advisor.maxOutputTokens !== undefined && draft.advisor.maxOutputTokens !== null) {
				var mo = Number(draft.advisor.maxOutputTokens);
				if (!Number.isFinite(mo) || mo < MAX_OUTPUT_TOKENS_MIN || mo > MAX_OUTPUT_TOKENS_MAX || !Number.isInteger(mo)) {
					errors.push("advisor.maxOutputTokens 必须是 " + MAX_OUTPUT_TOKENS_MIN + "~" + MAX_OUTPUT_TOKENS_MAX + " 的整数（token）");
				}
			}
			// 批 5（FR-CB5）：contextTokens 内联校验（与后端 PUT 校验同规则：16384..4194304 整数；
			// 非法不静默丢——表单内联报错）
			if (draft.advisor && draft.advisor.contextTokens !== "" && draft.advisor.contextTokens !== undefined && draft.advisor.contextTokens !== null) {
				var cw = Number(draft.advisor.contextTokens);
				if (!Number.isFinite(cw) || cw < CONTEXT_TOKENS_MIN || cw > CONTEXT_TOKENS_MAX || !Number.isInteger(cw)) {
					errors.push("advisor.contextTokens 必须是 " + CONTEXT_TOKENS_MIN + "~" + CONTEXT_TOKENS_MAX + " 的整数（模型窗口 tokens）");
				}
			}
			// 批 7（D-P4/J11）· 批 13（R-6）：三个声明键都是**字符串文档路径**（无区间——D-P15）。
			// ★批 58：空串不是删除哨兵（PUT 会 400）；清空由 draftToPayload 发 null。这里只校验类型。
			PROJECT_DOC_KEYS.forEach(function (k) {
				var v = draft.advisor ? draft.advisor[k] : undefined;
				if (v !== undefined && v !== null && typeof v !== "string") {
					errors.push("advisor." + k + " 必须是文档路径字符串（相对会话 cwd）");
				}
			});
			(draft.consultModels || []).forEach(function (row, i) {
				// 一期 codex-runner / 批 33 / 批 49：CLI 族的行免 provider/model 成对
				if (isCliRunnerKind(row.runnerKind)) {
					if (row.runnerKind === ANTIGRAVITY_RUNNER_KIND && row.codexEffort && ANTIGRAVITY_EFFORTS.indexOf(row.codexEffort) === -1) {
						errors.push("模型池第 " + (i + 1) + " 行：effort 必须是 " + ANTIGRAVITY_EFFORTS.join("|") + "（antigravity）");
					}
					return;
				}
				// 半行（只填 provider 或 model）报错；全空行（刚「+ 添加模型」）静默跳过
				if ((row.provider && !row.model) || (!row.provider && row.model)) {
					errors.push("模型池第 " + (i + 1) + " 行：provider/model 必须成对（全空行保存时忽略）");
				}
				if (row.effort && EFFORTS.indexOf(row.effort) === -1) errors.push("模型池第 " + (i + 1) + " 行：effort 非法");
			});
			// codexCli 全局节（codex-cli 的行/组实际使用这些全局值；批 33：codex-app-server 行
			// **不消费**本节任何字段——它走平台 provider，只有 model/effort 入展示标签）
			if (draft.codexCli) {
				var cc = draft.codexCli;
				if (cc.proxyMode === "url") {
					var u = cc.proxyUrl || "";
					if (u.indexOf("http://") !== 0 && u.indexOf("https://") !== 0) errors.push("codexCli.proxyUrl 必须是 http(s) 开头的 URL（proxyMode=url 时必填）");
				}
				if (cc.defaultTimeoutMs !== "" && cc.defaultTimeoutMs !== undefined && cc.defaultTimeoutMs !== null) {
					var ct = Number(cc.defaultTimeoutMs);
					if (!Number.isFinite(ct) || ct < 30000 || ct > 3600000 || !Number.isInteger(ct)) {
						errors.push("codexCli.defaultTimeoutMs 必须是 30000~3600000 的整数（毫秒）");
					}
				}
				if (cc.idleTimeoutMs !== "" && cc.idleTimeoutMs !== undefined && cc.idleTimeoutMs !== null) {
					var it = Number(cc.idleTimeoutMs);
					if (!Number.isFinite(it) || it < 15000 || it > 3600000 || !Number.isInteger(it)) {
						errors.push("codexCli.idleTimeoutMs 必须是 15000~3600000 的整数（毫秒）");
					}
				}
				// UI-4（R2 §4.5/D-14，DP-3 默认 8）：全局 codex 并发上限
				if (cc.maxConcurrent !== "" && cc.maxConcurrent !== undefined && cc.maxConcurrent !== null) {
					var mc = Number(cc.maxConcurrent);
					if (!Number.isFinite(mc) || mc < 1 || mc > 64 || !Number.isInteger(mc)) {
						errors.push("codexCli.maxConcurrent 必须是 1~64 的整数");
					}
				}
				if (cc.engCoderRunner && cc.engCoderRunner !== "dsh" && cc.engCoderRunner !== "codex-cli" && cc.engCoderRunner !== "antigravity-cli") {
					// ★ 批 33（设计档 §8 负向腿 / §9 守卫行）：具名拒绝只读通道——与 host 侧 PUT 的
					// 拒绝文案**同一句语义**（`lib/index.mjs` 的 ENG_APP_SERVER_RUNNER_REFUSAL；
					// 浏览器 bundle 无法 import lib 的 mjs，故此处保留一份字面——两处必须同时改）。
					if (cc.engCoderRunner === "codex-app-server") {
						errors.push("codexCli.engCoderRunner 不接受 codex-app-server：本通道只读、不可用于写任务（平台无人值守对审批一律拒绝/cancel）——eng_coder 请改回 codex-cli（本地 Codex CLI 写沙箱）或 dsh");
					} else {
						errors.push("codexCli.engCoderRunner 必须是 dsh|codex-cli|antigravity-cli");
					}
				}
			}
			if (draft.engCoderMaxTokens !== "" && draft.engCoderMaxTokens !== undefined && draft.engCoderMaxTokens !== null) {
				var mt = Number(draft.engCoderMaxTokens);
				if (!Number.isFinite(mt) || mt <= 0 || !Number.isInteger(mt)) errors.push("engCoderMaxTokens 必须是正整数");
			}
			// 批 49：antigravityCli 全局节（与后端 PUT 校验同规则；前端只做镜像，最终裁决是后端）
			// 结构纠正（第三轮代码评审 🟡 #1）：本块**不得**嵌在上面的 engCoderMaxTokens 条件里——
			// 该字段为空时（用户清空 / base 未设）也必须执行，否则非法 proxyUrl 等值会被前端放行。
			if (draft.antigravityCli) {
				var ag = draft.antigravityCli;
				if (ag.executable && /[&|;<>()^%!?`*\"]/.test(ag.executable)) {
					errors.push("antigravityCli.executable 不得含 shell 元字符（需指向 agy.exe）");
				}
				if (ag.proxyUrl && ag.proxyUrl.indexOf("http://") !== 0 && ag.proxyUrl.indexOf("https://") !== 0) {
					errors.push("antigravityCli.proxyUrl 必须是 http(s) 开头的 URL");
				}
				if (ag.proxyProbeTimeoutMs !== "" && ag.proxyProbeTimeoutMs !== undefined && ag.proxyProbeTimeoutMs !== null) {
					var apt = Number(ag.proxyProbeTimeoutMs);
					if (!Number.isFinite(apt) || apt < 200 || apt > 3000 || !Number.isInteger(apt)) errors.push("antigravityCli.proxyProbeTimeoutMs 必须是 200~3000 的整数");
				}
				if (ag.defaultTimeoutMs !== "" && ag.defaultTimeoutMs !== undefined && ag.defaultTimeoutMs !== null) {
					var adt = Number(ag.defaultTimeoutMs);
					if (!Number.isFinite(adt) || adt < 30000 || adt > 3600000 || !Number.isInteger(adt)) errors.push("antigravityCli.defaultTimeoutMs 必须是 30000~3600000 的整数（毫秒）");
				}
				if (ag.idleTimeoutMs !== "" && ag.idleTimeoutMs !== undefined && ag.idleTimeoutMs !== null) {
					var ait = Number(ag.idleTimeoutMs);
					if (!Number.isFinite(ait) || ait < 0 || (ait !== 0 && ait < 15000) || ait > 3600000 || !Number.isInteger(ait)) errors.push("antigravityCli.idleTimeoutMs 必须是 0（关）或 15000~3600000 的整数");
				}
				if (ag.maxConcurrent !== "" && ag.maxConcurrent !== undefined && ag.maxConcurrent !== null) {
					var amc = Number(ag.maxConcurrent);
					if (!Number.isFinite(amc) || amc < 1 || amc > 64 || !Number.isInteger(amc)) errors.push("antigravityCli.maxConcurrent 必须是 1~64 的整数");
				}
				if (ag.effort && ANTIGRAVITY_EFFORTS.indexOf(ag.effort) === -1) errors.push("antigravityCli.effort 必须是 " + ANTIGRAVITY_EFFORTS.join("|"));
				// 修复轮 #4（第 1 轮代码评审 🟡 #4）：`isolation` 是后端闭集（copy|none），前端只做提前提示，
				// 最终裁决仍是后端 PUT；空串 = 未设（保存时发 null 删除 user 覆盖，回落默认 copy）。
				if (ag.isolation && ag.isolation !== "copy" && ag.isolation !== "none") errors.push("antigravityCli.isolation 必须是 copy|none");
				if (ag.agentsMdPolicy && ag.agentsMdPolicy !== "respect" && ag.agentsMdPolicy !== "disable") errors.push("antigravityCli.agentsMdPolicy 必须是 respect|disable");
			}
			if (draft.engCoderEffort && EFFORTS.indexOf(draft.engCoderEffort) === -1) {
				errors.push("engCoderEffort 必须是 off|low|medium|high|max");
			}
			// UI-5（R5 §7.2/D-27）：dsh 后台任务挂死兜底截止（与后端 PUT 校验同规则：60000..3600000 整数）
			if (draft.dshBackgroundTimeoutMs !== "" && draft.dshBackgroundTimeoutMs !== undefined && draft.dshBackgroundTimeoutMs !== null) {
				var dt = Number(draft.dshBackgroundTimeoutMs);
				if (!Number.isFinite(dt) || dt < DSHS_BG_TIMEOUT_MIN || dt > DSHS_BG_TIMEOUT_MAX || !Number.isInteger(dt)) {
					errors.push("dshBackgroundTimeoutMs 必须是 " + DSHS_BG_TIMEOUT_MIN + "~" + DSHS_BG_TIMEOUT_MAX + " 的整数（毫秒）");
				}
			}
			// D-29：consultTimeoutMs（会诊看门狗）/ engTokenTtlMs（design token 有效期）
			if (draft.consultTimeoutMs !== "" && draft.consultTimeoutMs !== undefined && draft.consultTimeoutMs !== null) {
				var ct = Number(draft.consultTimeoutMs);
				if (!Number.isFinite(ct) || ct < CONSULT_TIMEOUT_MIN || ct > CONSULT_TIMEOUT_MAX || !Number.isInteger(ct)) {
					errors.push("consultTimeoutMs 必须是 " + CONSULT_TIMEOUT_MIN + "~" + CONSULT_TIMEOUT_MAX + " 的整数（毫秒）");
				}
			}
			if (draft.engTokenTtlMs !== "" && draft.engTokenTtlMs !== undefined && draft.engTokenTtlMs !== null) {
				var et = Number(draft.engTokenTtlMs);
				if (!Number.isFinite(et) || et < ENG_TTL_MIN || et > ENG_TTL_MAX || !Number.isInteger(et)) {
					errors.push("engTokenTtlMs 必须是 " + ENG_TTL_MIN + "~" + ENG_TTL_MAX + " 的整数（毫秒）");
				}
			}
			return errors;
		}

		/** 草稿 → PUT /config 载荷（深合并：未触碰的键省略 = 保留；清除 = 发 null；池行按 poolDirty 显式表达）。 */
		/** 组/池行 → runner 字段（draft 扁平字段 runnerKind/codexModel/codexEffort → schema 形态）。 */
		function runnerFromDraft(g) {
			// 批 33：app-server 行也走 codex 下拉（model/effort **只入展示标签**——后端 FR-4 会如实
			// 告知「本通道不消费」；此处保留字段是为了**往返不丢**用户在 codex-cli 行上已配的值）。
			if (isCliRunnerKind(g.runnerKind)) {
				var runner = { kind: g.runnerKind };
				if (g.codexModel) runner.model = g.codexModel;
				if (g.codexEffort) runner.effort = g.codexEffort;
				return runner;
			}
			if (g.runnerKind === "dsh") return "dsh";
			return undefined;
		}

		function draftToPayload(draft) {
			var advisor = {};
			GROUP_KEYS.forEach(function (gk) {
				var g = draft.advisor[gk] || {};
				var out = {};
				// ★ 批 58（FR-1 / 设计档 §四 UI 契约表）：清空一栏 = 发 **null**（删除该 user 层键、回落 base），
				//   不再是「空字段不发送」（深合并下不发 = 保留旧值，用户永远清不掉）。null 的透传层级 =
				//   advisor.<组>.<字段> 与 advisor.<组>.runner.<子键>（服务端逐层放行，其余层级 400）。
				if (isCliRunnerKind(g.runnerKind)) {
					var runner = runnerFromDraft(g) || { kind: g.runnerKind };
					// CLI 行内两键同样发嵌套 null（清空 = 删除 runner.model / runner.effort）。
					runner.model = g.codexModel ? g.codexModel : null;
					runner.effort = g.codexEffort ? g.codexEffort : null;
					out.runner = runner;
					// 切到 CLI 前若曾配过 provider/model，一并删除（否则残留旧路由值）。
					out.provider = null;
					out.model = null;
				} else if (g.runnerKind === "dsh") {
					// ★ AG-34：切回 dsh 必须**真的发出去**（服务端 sanitizeGroup 已放行 "dsh"）。
					out.runner = "dsh";
					out.provider = g.provider ? g.provider : null;
					out.model = g.model ? g.model : null;
				} else {
					out.runner = null;
					out.provider = g.provider ? g.provider : null;
					out.model = g.model ? g.model : null;
				}
				out.effort = g.effort ? g.effort : null;
				out.timeoutMs = (g.timeoutMs === "" || g.timeoutMs === undefined || g.timeoutMs === null) ? null : Number(g.timeoutMs);
				// 组对象**总是**发出：全空 = 全 null 补丁（服务端递归空补丁 ⇒ 零改动，不物化空节）。
				advisor[gk] = out;
			});
			if (draft.advisor && typeof draft.advisor.includeProjectGuide === "boolean") advisor.includeProjectGuide = draft.advisor.includeProjectGuide;
			// R1 §3.6 / 批 5（FR-CB5）：maxOutputTokens / contextTokens（★ 批 58：清空 = null 删除 user 键；
			//   数字 0 不在值域内，不需要区分「0 与空」）
			advisor.maxOutputTokens = (!draft.advisor || draft.advisor.maxOutputTokens === "" || draft.advisor.maxOutputTokens === undefined || draft.advisor.maxOutputTokens === null) ? null : Number(draft.advisor.maxOutputTokens);
			advisor.contextTokens = (!draft.advisor || draft.advisor.contextTokens === "" || draft.advisor.contextTokens === undefined || draft.advisor.contextTokens === null) ? null : Number(draft.advisor.contextTokens);
			// 批 7（J11/AC-P12c）· 批 13（R-6）：三个声明键——★ 批 58：清空发 **null**（删除该 user 键），
			//   空串已不再是删除哨兵（服务端对空串 400）。只有**纯空白**跳过（§6.7 面⑥：纯空白 = 否，
			//   不是撤销；服务端也会以「非文档路径」400 拒它——客户端先滤掉）。
			PROJECT_DOC_KEYS.forEach(function (k) {
				var v = draft.advisor ? draft.advisor[k] : undefined;
				if (typeof v !== "string") return;
				// ★ 批 58（AG-36，语义翻案）：清空发 **null**（删除该 user 键）；空串已不再是删除哨兵
				//   （服务端对空串 400）——旧写法「空串照发」会得到一个必然失败的保存。
				if (v === "") advisor[k] = null;            // 清空 = 删除 user 覆盖
				else if (v.trim() !== "") advisor[k] = v;   // 纯空白跳过（既非声明也不是清空）
			});
			var config = {};
			if (Object.keys(advisor).length > 0) config.advisor = advisor;
			// 评审 #4：池被用户动过（增/删/改）才发——完整行过滤后整体替换；全删 = 显式清空 []
			if (draft.poolDirty) {
				config.consultModels = (draft.consultModels || []).filter(function (r) {
					if (isCliRunnerKind(r.runnerKind)) return true;
					return r.provider && r.model;
				}).map(function (r) {
					var out = {};
					var runner = runnerFromDraft(r);
					if (runner !== undefined) out.runner = runner;
					if (!isCliRunnerKind(r.runnerKind)) {
						out.provider = r.provider;
						out.model = r.model;
					}
					if (r.effort) out.effort = r.effort;
					return out;
				});
			}
			// ★ 批 58（FR-1 / 设计档 §四 UI 契约表）：顶层数值/枚举键**清空 = null**（删除该 user 键、回落
			//   base/内置缺省）。旧写法「空字段不发送」在整份替换时代等效于删除；深合并下它等于「保留旧值」，
			//   用户永远清不掉。数字 0 / 字符串 "0" 仍是合法值（idleTimeoutMs: 0 = 关，不是空）。
			config.engCoderMaxTokens = (draft.engCoderMaxTokens === "" || draft.engCoderMaxTokens === undefined || draft.engCoderMaxTokens === null) ? null : Number(draft.engCoderMaxTokens);
			config.engCoderEffort = draft.engCoderEffort ? draft.engCoderEffort : null;
			// UI-5（R5 §7.2）：dsh 后台任务挂死兜底截止
			config.dshBackgroundTimeoutMs = (draft.dshBackgroundTimeoutMs === "" || draft.dshBackgroundTimeoutMs === undefined || draft.dshBackgroundTimeoutMs === null) ? null : Number(draft.dshBackgroundTimeoutMs);
			// D-29：consultTimeoutMs / engTokenTtlMs
			config.consultTimeoutMs = (draft.consultTimeoutMs === "" || draft.consultTimeoutMs === undefined || draft.consultTimeoutMs === null) ? null : Number(draft.consultTimeoutMs);
			config.engTokenTtlMs = (draft.engTokenTtlMs === "" || draft.engTokenTtlMs === undefined || draft.engTokenTtlMs === null) ? null : Number(draft.engTokenTtlMs);
			// codexCli 全局节：被编辑过（codexDirty）才发
			if (draft.codexDirty && draft.codexCli) {
				var cc = draft.codexCli;
				var ccOut = {};
				// ★ 批 58：本节 dirty ⇒ 逐字段发（清空 = null 删除 user 覆盖；未触碰字段由深合并保留）。
				ccOut.executable = cc.executable ? cc.executable : null;
				ccOut.model = cc.model ? cc.model : null;
				ccOut.proxyMode = cc.proxyMode ? cc.proxyMode : null;
				ccOut.proxyUrl = cc.proxyUrl ? cc.proxyUrl : null;
				ccOut.agentsMdPolicy = cc.agentsMdPolicy ? cc.agentsMdPolicy : null;
				ccOut.defaultTimeoutMs = (cc.defaultTimeoutMs === "" || cc.defaultTimeoutMs === undefined || cc.defaultTimeoutMs === null) ? null : Number(cc.defaultTimeoutMs);
				ccOut.budgetCapMs = (cc.budgetCapMs === "" || cc.budgetCapMs === undefined || cc.budgetCapMs === null) ? null : Number(cc.budgetCapMs);
				ccOut.idleTimeoutMs = (cc.idleTimeoutMs === "" || cc.idleTimeoutMs === undefined || cc.idleTimeoutMs === null) ? null : Number(cc.idleTimeoutMs);
				// UI-4（R2 §4.5/D-14）：全局 codex 进程上限
				ccOut.maxConcurrent = (cc.maxConcurrent === "" || cc.maxConcurrent === undefined || cc.maxConcurrent === null) ? null : Number(cc.maxConcurrent);
				ccOut.engCoderRunner = cc.engCoderRunner ? cc.engCoderRunner : null;
				if (Object.keys(ccOut).length > 0) config.codexCli = ccOut;
			}
			// 批 49：antigravityCli 全局节（antigravityDirty = 只提交被编辑过的字段；与 codex 节同款）
			if (draft.antigravityDirty && draft.antigravityCli) {
				var ag = draft.antigravityCli;
				var agOut = {};
				// ★ 批 58：本节 dirty ⇒ 逐字段发（清空 = null 删除 user 覆盖；未触碰字段由深合并保留）。
				agOut.executable = ag.executable ? ag.executable : null;
				agOut.proxyUrl = ag.proxyUrl ? ag.proxyUrl : null;
				agOut.model = ag.model ? ag.model : null;
				agOut.effort = ag.effort ? ag.effort : null;
				agOut.agentsMdPolicy = ag.agentsMdPolicy ? ag.agentsMdPolicy : null;
				agOut.proxyProbeTimeoutMs = (ag.proxyProbeTimeoutMs === "" || ag.proxyProbeTimeoutMs === undefined || ag.proxyProbeTimeoutMs === null) ? null : Number(ag.proxyProbeTimeoutMs);
				agOut.defaultTimeoutMs = (ag.defaultTimeoutMs === "" || ag.defaultTimeoutMs === undefined || ag.defaultTimeoutMs === null) ? null : Number(ag.defaultTimeoutMs);
				agOut.idleTimeoutMs = (ag.idleTimeoutMs === "" || ag.idleTimeoutMs === undefined || ag.idleTimeoutMs === null) ? null : Number(ag.idleTimeoutMs);
				agOut.maxConcurrent = (ag.maxConcurrent === "" || ag.maxConcurrent === undefined || ag.maxConcurrent === null) ? null : Number(ag.maxConcurrent);
				if (typeof ag.strictReadOnly === "boolean") agOut.strictReadOnly = ag.strictReadOnly;
				// ★ 修复轮 #4（第 1 轮代码评审 🟡 #4）：`isolation` 必须进**写盘**字段表——旧实现漏了它，
				// 用户只要在设置页保存一次（本节 dirty ⇒ 逐字段发补丁），手配的 isolation 就被抹掉。
				agOut.isolation = ag.isolation ? ag.isolation : null; // ★ 批 58：清空 = 删除（回落默认 copy）
				if (Object.keys(agOut).length > 0) config.antigravityCli = agOut;
			}
			// 批 36-补2（设计档 §十七 §17.4）：个人任务台账三键 —— **只有被用户动过（ledgerDirty）才发**。
			// 沿用本函数既有纪律（codexDirty / poolDirty 同款）：user 层原本没有 `ledger` 时，
			// 「什么都没改就保存」**不得**把内置默认物化进 user 层——那会把「未在 user 配置中显式设置」
			// 变成「显式设置」，本卡片的空态标注随之变成一句谎（§17.4「空态」）。
			// ★ `ledger` 已在服务端 `topAllowed` 白名单内（U3c2 的「可产出键 ⊆ 白名单」锁盯着这一行）。
			if (draft.ledgerDirty && draft.ledger) {
				config.ledger = ledgerDraftToPayload(draft.ledger);
			}
			return config;
		}

		/** effective → 表单草稿（空 = 未设/回落，供用户补全）。 */
		function effectiveToDraft(effective) {
			var a = effective && effective.advisor ? effective.advisor : {};
			function group(g) {
				g = g || {};
				return {
					provider: typeof g.provider === "string" ? g.provider : "",
					model: typeof g.model === "string" ? g.model : "",
					effort: typeof g.effort === "string" ? g.effort : "",
					timeoutMs: typeof g.timeoutMs === "number" ? String(g.timeoutMs) : "",
					// 评审 C1：runner 契约允许字符串简写（"dsh"/"codex-cli"/"codex-app-server"）——
					// 归一化两种形态，否则字符串形态加载时显示为默认 dsh、保存时丢失 codex 行
					runnerKind: (function () {
						var rk = g.runner ? (typeof g.runner === "string" ? g.runner : g.runner.kind) : "";
						return (isCliRunnerKind(rk) || rk === "dsh") ? rk : "";
					})(),
					codexModel: g.runner && typeof g.runner === "object" && typeof g.runner.model === "string" ? g.runner.model : "",
					codexEffort: g.runner && typeof g.runner === "object" && typeof g.runner.effort === "string" ? g.runner.effort : "",
				};
			}
			var ccSrc = (effective && effective.codexCli && typeof effective.codexCli === "object") ? effective.codexCli : {};
			// 批 49：antigravityCli 节的草稿来源（空 = 未设/回落内置默认）。
			var agSrc = (effective && effective.antigravityCli && typeof effective.antigravityCli === "object") ? effective.antigravityCli : {};
			return {
				advisor: {
					round1: group(a.round1),
					convergence: group(a.convergence),
					includeProjectGuide: typeof a.includeProjectGuide === "boolean" ? a.includeProjectGuide : false,
					// R1 §3.6：单次 LLM 输出预算（D-01 空响应治理——推理型模型烧光输出预算的独立旋钮）
					maxOutputTokens: typeof a.maxOutputTokens === "number" ? String(a.maxOutputTokens) : "",
					// 批 5（FR-CB5）：上下文窗口（空串 = 未配 → 评审时自动跟随模型；非数字同样视为未配）
					contextTokens: typeof a.contextTokens === "number" ? String(a.contextTokens) : "",
					// 批 7（D-P4）· 批 13（R-6）：三个声明键（字符串路径；缺省 = 未声明 → 注入器走显式降级句）
					standardsDoc: typeof a.standardsDoc === "string" ? a.standardsDoc : "",
					documentMapDoc: typeof a.documentMapDoc === "string" ? a.documentMapDoc : "",
					criteriaDoc: typeof a.criteriaDoc === "string" ? a.criteriaDoc : "",
				},
				// 池行扁平化：runner 对象/字符串 → runnerKind/codexModel/codexEffort 草稿字段（评审 C1 同源）
				consultModels: (Array.isArray(effective && effective.consultModels) ? effective.consultModels : []).map(function (r) {
					var rk = r && r.runner ? (typeof r.runner === "string" ? r.runner : r.runner.kind) : "";
					var flat = {
						provider: r && typeof r.provider === "string" ? r.provider : "",
						model: r && typeof r.model === "string" ? r.model : "",
						effort: r && typeof r.effort === "string" ? r.effort : "",
						runnerKind: (isCliRunnerKind(rk) || rk === "dsh") ? rk : "", codexModel: "", codexEffort: "",
					};
					if (isCliRunnerKind(rk) && r.runner && typeof r.runner === "object") {
						flat.codexModel = typeof r.runner.model === "string" ? r.runner.model : "";
						flat.codexEffort = typeof r.runner.effort === "string" ? r.runner.effort : "";
					}
					return flat;
				}),
				engCoderMaxTokens: effective && effective.engCoderMaxTokens !== undefined ? String(effective.engCoderMaxTokens) : "",
				engCoderEffort: effective && typeof effective.engCoderEffort === "string" ? effective.engCoderEffort : "",
				// UI-5（R5 §7.2）：dsh 后台任务挂死兜底截止（顶层全局字段——effective 数字 → 表单串）
				dshBackgroundTimeoutMs: effective && effective.dshBackgroundTimeoutMs !== undefined ? String(effective.dshBackgroundTimeoutMs) : "",
				// D-29：consultTimeoutMs / engTokenTtlMs（顶层全局字段——effective 数字 → 表单串）
				consultTimeoutMs: effective && effective.consultTimeoutMs !== undefined ? String(effective.consultTimeoutMs) : "",
				engTokenTtlMs: effective && effective.engTokenTtlMs !== undefined ? String(effective.engTokenTtlMs) : "",
				codexCli: {
					executable: typeof ccSrc.executable === "string" ? ccSrc.executable : "",
					model: typeof ccSrc.model === "string" ? ccSrc.model : "",
					proxyMode: typeof ccSrc.proxyMode === "string" ? ccSrc.proxyMode : "",
					proxyUrl: typeof ccSrc.proxyUrl === "string" ? ccSrc.proxyUrl : "",
					agentsMdPolicy: typeof ccSrc.agentsMdPolicy === "string" ? ccSrc.agentsMdPolicy : "",
					defaultTimeoutMs: typeof ccSrc.defaultTimeoutMs === "number" ? String(ccSrc.defaultTimeoutMs) : "",
					budgetCapMs: typeof ccSrc.budgetCapMs === "number" ? String(ccSrc.budgetCapMs) : "",
					idleTimeoutMs: typeof ccSrc.idleTimeoutMs === "number" ? String(ccSrc.idleTimeoutMs) : "",
					// UI-4（R2 §4.5/D-14）：全局 codex 并发上限（缺省 8）
					maxConcurrent: typeof ccSrc.maxConcurrent === "number" ? String(ccSrc.maxConcurrent) : "",
					engCoderRunner: typeof ccSrc.engCoderRunner === "string" ? ccSrc.engCoderRunner : "",
				},
				antigravityCli: {
					executable: typeof agSrc.executable === "string" ? agSrc.executable : "",
					proxyUrl: typeof agSrc.proxyUrl === "string" ? agSrc.proxyUrl : "",
					proxyProbeTimeoutMs: typeof agSrc.proxyProbeTimeoutMs === "number" ? String(agSrc.proxyProbeTimeoutMs) : "",
					model: typeof agSrc.model === "string" ? agSrc.model : "",
					effort: typeof agSrc.effort === "string" ? agSrc.effort : "",
					defaultTimeoutMs: typeof agSrc.defaultTimeoutMs === "number" ? String(agSrc.defaultTimeoutMs) : "",
					idleTimeoutMs: typeof agSrc.idleTimeoutMs === "number" ? String(agSrc.idleTimeoutMs) : "",
					maxConcurrent: typeof agSrc.maxConcurrent === "number" ? String(agSrc.maxConcurrent) : "",
					strictReadOnly: agSrc.strictReadOnly === true,
					// ★ 修复轮 #4（第 1 轮代码评审 🟡 #4）：`isolation` 必须进**草稿播种**——否则手配值在
					// UI 里不可见，任何一次保存都会把它整体替换掉（空串 = 未设，回落默认 copy）。
					isolation: (agSrc.isolation === "copy" || agSrc.isolation === "none") ? agSrc.isolation : "",
					agentsMdPolicy: typeof agSrc.agentsMdPolicy === "string" ? agSrc.agentsMdPolicy : "",
				},
				// 批 36-补2（设计档 §十七 §17.4）：个人任务台账三键。**从传入的层播种**——本函数在
				// refreshView 里的实参就是 `user` 层（评审 #8：base 值不预填，避免「无改动保存把 base
				// 快照进 user 层」）；user 层没有 `ledger` ⇒ 显示**内置默认**（§17.4 空态，标注在卡片上）。
				ledger: ledgerToDraft(effective && effective.ledger),
				// 没动过就不发（见 draftToPayload 的同名注释）
				ledgerDirty: false,
				codexDirty: false,
				antigravityDirty: false,
			};
		}

		/** UI-3（R4/D-12）：保存后草稿合并——未触碰字段重放服务端新值（seeded），busy 窗口内
		 *  触碰的字段保留用户值（cur）。touched = 路径表：
		 *  - 标量字段按点路径：如 "advisor.round1.provider" / "advisor.includeProjectGuide" /
		 *    "engCoderEffort" / "dshBackgroundTimeoutMs"（R5 UI-5）/ "codexCli.proxyUrl" / "codexCli"（整节——结构上 codexCli 无增删行，
		 *    整节触碰仅防御性保留）；
		 *  - 池（consultModels）按整池保留：行字段（runnerKind/provider/model/effort/…）结构互相关联
		 *    （runner 切换隐藏 dsh 字段、保存侧净化会过滤空行重排索引），按行索引逐字段保留会在
		 *    行序漂移时错位——整池保留 + poolDirty=true（未触碰行的值本就等于保存值，行为等价）。
		 *  保留任何 codexCli/池字段时同步置 codexDirty/poolDirty（否则下次保存静默不发该节，
		 *  保留的编辑永远落不了盘）。
		 *  组字段的派生重置（provider 变更清 model、codexModel 变更清 codexEffort）在触碰记录侧
		 *  一并标记（见 setGroupField）——保留用户 provider 而重放服务端 model 会拼出不匹配对。
		 */
		function mergeDraftPreservingTouched(seeded, cur, touched) {
			if (!cur || typeof cur !== "object") return seeded;
			var next = JSON.parse(JSON.stringify(seeded));
			var curOf = function (parts, fallback) {
				var v = cur;
				for (var i = 0; i < parts.length; i++) {
					if (!v || typeof v !== "object") return fallback;
					v = v[parts[i]];
				}
				return v === undefined ? fallback : v;
			};
			var setOf = function (parts, value) {
				var v = next;
				for (var i = 0; i < parts.length - 1; i++) {
					if (!v[parts[i]] || typeof v[parts[i]] !== "object") v[parts[i]] = {};
					v = v[parts[i]];
				}
				v[parts[parts.length - 1]] = value;
			};
			GROUP_KEYS.forEach(function (gk) {
				["provider", "model", "effort", "timeoutMs", "runnerKind", "codexModel", "codexEffort"].forEach(function (f) {
					if (touched["advisor." + gk + "." + f]) {
						setOf(["advisor", gk, f], curOf(["advisor", gk, f], ""));
					}
				});
			});
			if (touched["advisor.includeProjectGuide"]) {
				setOf(["advisor", "includeProjectGuide"], !!curOf(["advisor", "includeProjectGuide"], false));
			}
			if (touched["advisor.maxOutputTokens"]) {
				setOf(["advisor", "maxOutputTokens"], curOf(["advisor", "maxOutputTokens"], ""));
			}
			// 批 5（FR-CB5）：清空 = 删除该键（回落自动跟随模型窗口——与既有 touched/setOf 机制一致）
			if (touched["advisor.contextTokens"]) {
				setOf(["advisor", "contextTokens"], curOf(["advisor", "contextTokens"], ""));
			}
			// 批 7（D-P4/J11）· 批 13（R-6）：三个声明键——清空 = 撤销声明（下一次保存发 null ⇒ 服务端删键）
			PROJECT_DOC_KEYS.forEach(function (k) {
				if (touched["advisor." + k]) {
					setOf(["advisor", k], curOf(["advisor", k], ""));
				}
			});
			if (touched["engCoderMaxTokens"]) next.engCoderMaxTokens = curOf(["engCoderMaxTokens"], "");
			if (touched["engCoderEffort"]) next.engCoderEffort = curOf(["engCoderEffort"], "");
			if (touched["dshBackgroundTimeoutMs"]) next.dshBackgroundTimeoutMs = curOf(["dshBackgroundTimeoutMs"], ""); // R5 UI-5：busy 窗口内的编辑保留
			if (touched["consultTimeoutMs"]) next.consultTimeoutMs = curOf(["consultTimeoutMs"], ""); // D-29：busy 窗口内的编辑保留
			if (touched["engTokenTtlMs"]) next.engTokenTtlMs = curOf(["engTokenTtlMs"], "");         // D-29：同上
			var ccTouched = touched["codexCli"]
				|| Object.keys(touched).some(function (k) { return k.indexOf("codexCli.") === 0; });
			if (ccTouched) {
				if (touched["codexCli"]) {
					next.codexCli = JSON.parse(JSON.stringify(cur.codexCli || {}));
				} else {
					["executable", "model", "proxyMode", "proxyUrl", "agentsMdPolicy", "defaultTimeoutMs", "budgetCapMs", "idleTimeoutMs", "maxConcurrent", "engCoderRunner"].forEach(function (f) {
						if (touched["codexCli." + f]) next.codexCli[f] = curOf(["codexCli", f], "");
					});
				}
				next.codexDirty = true; // 保留的编辑必须随下次保存发出（否则永远落不了盘）
			}
			var agTouched = touched["antigravityCli"]
				|| Object.keys(touched).some(function (k) { return k.indexOf("antigravityCli.") === 0; });
			if (agTouched) {
				if (touched["antigravityCli"]) {
					next.antigravityCli = JSON.parse(JSON.stringify(cur.antigravityCli || {}));
				} else {
					// ★ 修复轮 #4：busy 窗口保留清单与上面两张字段表**同一份**（漏一项 = 编辑被服务端值覆盖）。
					["executable", "proxyUrl", "proxyProbeTimeoutMs", "model", "effort", "defaultTimeoutMs", "idleTimeoutMs", "maxConcurrent", "strictReadOnly", "isolation", "agentsMdPolicy"].forEach(function (f) {
						if (touched["antigravityCli." + f]) next.antigravityCli[f] = curOf(["antigravityCli", f], "");
					});
				}
				next.antigravityDirty = true;
			}
			if (touched["consultModels"]
				|| Object.keys(touched).some(function (k) { return k.indexOf("consultModels") === 0; })) {
				next.consultModels = JSON.parse(JSON.stringify(Array.isArray(cur.consultModels) ? cur.consultModels : []));
				next.poolDirty = true; // 同上：整池保留 → 下次保存显式整体替换
			}
			// 批 36-补2（设计档 §十七 §17.4）：台账三键整节保留（与 codexCli 同款：结构无增删行，
			// 整节保留即等价）——保留的编辑必须随下次保存发出，否则落不了盘（ledgerDirty = true）。
			if (touched["ledger"]
				|| Object.keys(touched).some(function (k) { return k.indexOf("ledger.") === 0; })) {
				next.ledger = JSON.parse(JSON.stringify(cur.ledger || ledgerToDraft(null)));
				next.ledgerDirty = true;
			}
			return next;
		}
		//#endregion

		//#region 输入控件（catalog 可用 → select；不可用 → 文本输入 + 提示，实施确认项 5）

		/** provider 下拉/文本。catalog: {ok, providers: [{id,name}], byId}；draftValue 未出现在目录时补一行。
		 *  disabled（UI-3/D-12）：busy 窗口内禁用——保存竞态防护（表单输入全禁，非仅按钮）。 */
		function ProviderInput(props) {
			var catalog = props.catalog, value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			if (catalog && catalog.ok && catalog.providers.length > 0) {
				var ids = catalog.providers.map(function (p) { return p.id; });
				var extra = value && ids.indexOf(value) === -1 ? [value] : [];
				return h("select", {
					className: "tc-field",
					value: value || "",
					disabled: disabled,
					onChange: function (e) { onChange(e.target.value); },
				}, [
					h("option", { key: "", value: "" }, "（未设——跟随解析链）"),
					extra.map(function (v) {
						return h("option", { key: "x" + v, value: v }, v + "（未在注册表）");
					}),
					catalog.providers.map(function (p) {
						return h("option", { key: p.id, value: p.id }, p.id + (p.name && p.name !== p.id ? " — " + p.name : ""));
					}),
				]);
			}
			// 降级分支（§19.2 第 4 条 / 腿 T-26a）：必须**显式告知**「目录没拉到、请手填」并给警示描边，
			// 否则用户会以为「这个字段本来就只能手填」。
			return h("div", { className: "tc-stack" }, [
				h("input", {
					className: "tc-field tc-warn", type: "text", placeholder: "服务商路由键（目录没拉到，请手填）",
					value: value || "",
					disabled: disabled,
					onChange: function (e) { onChange(e.target.value); },
				}),
				h("div", { className: "tc-help tc-warn-help" }, "没能拉取模型目录，这里请手动填写，注意拼写（" + ((catalog && catalog.note) || "原因未知") + "）"),
			]);
		}

		function ModelInput(props) {
			var catalog = props.catalog, provider = props.provider, value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			var modelIds = [];
			if (catalog && catalog.ok && provider) {
				var group = catalog.byGroup[provider];
				if (group && Array.isArray(group.models)) modelIds = group.models.map(function (m) { return m.id; });
			}
			if (catalog && catalog.ok && modelIds.length > 0) {
				var extra = value && modelIds.indexOf(value) === -1 ? [value] : [];
				return h("select", {
					className: "tc-field",
					value: value || "",
					disabled: !provider || disabled,
					onChange: function (e) { onChange(e.target.value); },
				}, [
					h("option", { key: "", value: "" }, provider ? "（未设——跟随解析链）" : "（先选 provider）"),
					extra.map(function (v) {
						return h("option", { key: "x" + v, value: v }, v + "（未在注册表）");
					}),
					modelIds.map(function (mid) {
						return h("option", { key: mid, value: mid }, mid);
					}),
				]);
			}
			// 降级分支（与 ProviderInput 同款；腿 T-26a：提示文案 + 警示描边缺一即红）。
			return h("div", { className: "tc-stack" }, [
				h("input", {
					className: "tc-field tc-warn", type: "text", placeholder: "模型 id（目录没拉到，请手填）",
					value: value || "",
					disabled: disabled,
					onChange: function (e) { onChange(e.target.value); },
				}),
				h("div", { className: "tc-help tc-warn-help" }, "没能拉取模型目录，这里请手动填写，注意拼写（先选服务商后目录才联动）"),
			]);
		}

		/** 推理档 effort：目录含该模型的 reasoningEfforts 时按模型档位（null 档不进下拉）；
		 *  UI-1（R1）：无确定模型上下文但目录可用时 → 目录档位并集（dsh 目录数据源，运行时 L1 兜底）；
		 *  目录不可用才回落静态枚举。当前值不在选项中时补一行「未在该模型档位」（防切换模型后丢失）。
		 *  disabled（UI-3/D-12）：busy 窗口内禁用。 */
		function EffortInput(props) {
			var catalog = props.catalog, provider = props.provider, model = props.model;
			var value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			var efforts = null;
			var unionMode = false;
			if (catalog && catalog.ok && provider && model) {
				var group = catalog.byGroup[provider];
				var m = group && Array.isArray(group.models) ? group.models.filter(function (x) { return x.id === model; })[0] : null;
				if (m && Array.isArray(m.efforts) && m.efforts.length > 0) efforts = m.efforts;
			}
			if (!efforts && catalog && catalog.ok && Array.isArray(catalog.providers)) {
				// UI-1（engCard dsh 后端）：目标模型 = 父代理路由（设置页不可知）→ 全目录档位并集
				//（收敛到 dsh 档位枚举域——目录里的越界档位保存必被校验拒，不下拉陷阱值）
				var seen = {};
				var union = [];
				(catalog.providers || []).forEach(function (p) {
					var g = catalog.byGroup && catalog.byGroup[p.id];
					(g && Array.isArray(g.models) ? g.models : []).forEach(function (mm) {
						(Array.isArray(mm.efforts) ? mm.efforts : []).forEach(function (e) {
							if (e && EFFORTS.indexOf(e) !== -1 && !seen[e]) { seen[e] = true; union.push(e); }
						});
					});
				});
				if (union.length > 0) {
					// 稳定排序：枚举序
					union.sort(function (a, b) { return EFFORTS.indexOf(a) - EFFORTS.indexOf(b); });
					efforts = union;
					unionMode = true;
				}
			}
			var list = efforts ?? EFFORTS;
			var inList = efforts ? efforts.indexOf(value) !== -1 : true;
			var extra = value && !inList ? [h("option", { key: "x" + value, value: value }, value + "（未在该模型档位）")] : [];
			return h("select", {
				className: props.narrow ? "tc-field narrow" : "tc-field",
				value: value || "",
				disabled: disabled,
				onChange: function (e) { onChange(e.target.value); },
			}, [
				h("option", { key: "", value: "" }, efforts
					? (unionMode ? "（不设——适配器默认；目标模型运行时校验）" : "（不设——模型默认）")
					: "（不设——适配器默认）"),
			].concat(extra, list.map(function (v) {
				return h("option", { key: v, value: v }, v);
			})));
		}

		/**
		 * runner 类型选择（一期 codex-runner / 批 33 增 app-server）：未设/dsh/codex-cli/codex-app-server。
		 * disabled（UI-3/D-12）：busy 窗口内禁用。
		 */
		function RunnerSelect(props) {
			return h("select", {
				className: "tc-field",
				value: props.value || "",
				disabled: !!props.disabled,
				onChange: function (e) { props.onChange(e.target.value); },
			}, [
				h("option", { key: "", value: "" }, "跟着当前会话（默认——DSH 模型路由）"),
				h("option", { key: "dsh", value: "dsh" }, "dsh（显式——DSH 模型路由）"),
				h("option", { key: "codex-cli", value: "codex-cli" }, "codex-cli（本地 Codex CLI 子进程）"),
				h("option", { key: "codex-app-server", value: "codex-app-server" }, "codex-app-server（平台 codex provider · 只读）"),
				h("option", { key: "antigravity-cli", value: "antigravity-cli" }, "antigravity-cli（本机 agy · 评审只读 / 写任务默认档）"),
			]);
		}

		/**
		 * 批 33（FR-4 · 设置页提示面）：`codex-app-server` 行的**能力边界与配置告知**（N-6 明写）。
		 * 与 `lib/codex-app-server.mjs` 的 CODEX_APP_SERVER_MODEL_EFFORT_NOTE 同义（浏览器 bundle
		 * 无法 import lib 的 mjs ⇒ 保留一份字面，两处必须同时改）。
		 */
		var APP_SERVER_HINT = "codex-app-server = 平台自带 codex provider 的 app-server 传输面：**只读定位**"
			+ "（无人值守对审批一律拒绝/cancel，不要用于写任务——写任务请选 codex-cli）；"
			+ "本通道不消费 model/effort，模型由本机 Codex 配置决定（这两个下拉只用于展示标签）；超时与 consult/advisor 预算照旧生效。";

		/** codex 模型下拉（GET /codex/models 动态发现；失败降级手输）。disabled（UI-3/D-12）：busy 窗口内禁用。 */
		function CodexModelInput(props) {
			var cat = props.catalog, value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			var noun = props.noun || "codex";
			if (cat && cat.ok && cat.models && cat.models.length > 0) {
				// 评审 C2：hide 模型默认折叠——仅当前已选中的 hide 值保留显示（否则还原时丢失）
				var visible = cat.models.filter(function (m) { return m.visibility !== "hide"; });
				var known = cat.models.some(function (m) { return m.slug === value; });
				var valueHidden = value && cat.models.some(function (m) { return m.slug === value && m.visibility === "hide"; });
				var extra = value && !known ? [h("option", { key: "x" + value, value: value }, value + "（未在目录）")] : [];
				return h("div", { className: "tc-stack" }, [
					h("select", {
						className: "tc-field",
						value: value || "",
						disabled: disabled,
						onChange: function (e) { onChange(e.target.value); },
					}, [
						h("option", { key: "", value: "" }, "（未设——用 " + noun + " 自身默认模型）"),
					].concat(extra, visible.map(function (m) {
						return h("option", { key: m.slug, value: m.slug }, m.slug + "（effort: " + m.efforts.join("/") + "）");
					}), valueHidden ? [h("option", { key: "h" + value, value: value }, value + "（hide）")] : [])),
					h("div", { className: "tc-hint" }, "目录来源：" + cat.source + " · " + (cat.fetchedAt || "").slice(0, 19).replace("T", " ") + " UTC"),
				]);
			}
			return h("div", { className: "tc-stack" }, [
				h("input", {
					className: "tc-field", type: "text", placeholder: noun + " 模型 slug（目录发现失败——手动输入）",
					value: value || "",
					disabled: disabled,
					onChange: function (e) { onChange(e.target.value); },
				}),
				h("div", { className: "tc-hint" }, "模型目录发现失败：" + ((cat && cat.error) || "未知错误") + "——已降级手动输入。"),
			]);
		}

		/** codex effort 下拉：随所选模型联动（目录可用时），否则手输（透传）。disabled（UI-3/D-12）：busy 窗口内禁用。 */
		function CodexEffortInput(props) {
			var cat = props.catalog, model = props.model, value = props.value, onChange = props.onChange;
			var disabled = !!props.disabled;
			if (cat && cat.ok && cat.models && cat.models.length > 0) {
				var m = cat.models.filter(function (x) { return x.slug === model; })[0];
				var efforts = m && Array.isArray(m.efforts) ? m.efforts : [];
				if (efforts.length > 0) {
					var inList = efforts.indexOf(value) !== -1;
					var extra = value && !inList ? [h("option", { key: "x" + value, value: value }, value + "（未在目录）")] : [];
					return h("select", {
						className: "tc-field",
						value: value || "",
						disabled: !model || disabled,
						onChange: function (e) { onChange(e.target.value); },
					}, [
						h("option", { key: "", value: "" }, model ? "（未设——模型默认 " + m.defaultEffort + "）" : "（先选模型）"),
					].concat(extra, efforts.map(function (v) { return h("option", { key: v, value: v }, v); })));
				}
			}
			return h("input", {
				className: "tc-field", type: "text", placeholder: "effort（透传，如 low/high/xhigh）",
				value: value || "",
				disabled: disabled,
				onChange: function (e) { onChange(e.target.value); },
			});
		}
		//#endregion

		//#region 批36-补4（设计档 §十九）：字段三层 / 时间字段 / 4 tab 的按钮条
		//
		// 本区三个组件都是**纯函数**（TimeField 只用 useState/useEffect 做「显示单位」的本地态）：
		//   · field()        —— §19.4 的三层字段：主标签（人话）· 技术键（灰小字）· 说明（影响什么）；
		//   · TimeField      —— §19.5 / T-25 的 `[数字输入] [分钟/小时▾]` 两段式（草稿值恒为毫秒串）；
		//   · SettingsTabs   —— §19.3 / T-24 的 `button[role=tab]` 条（选中值由页面传入）。
		// ★ 都不引入任何第三方库（本仓免构建硬约束；§19.8）。

		/** 毫秒 → 人话短串（生效值汇总 / 会话摘要用；不参与控件换算）。 */
		function formatDuration(ms) {
			var v = Number(ms);
			if (!Number.isFinite(v) || v <= 0) return "—";
			if (v % 3600000 === 0) return (v / 3600000) + " 小时";
			if (v % 60000 === 0) return (v / 60000) + " 分钟";
			if (v % 1000 === 0) return (v / 1000) + " 秒";
			return v + " 毫秒";
		}

		/** 数字显示：去掉浮点尾巴（0.5 保留，30.0 → 30）。 */
		function trimNumber(n) {
			var v = Math.round(Number(n) * 1000) / 1000;
			return String(v);
		}

		/** 从「降序」单位表里挑第一个能整除的值 → 单位 key；都不整除 ⇒ 最小单位（显示小数）。 */
		function pickTimeUnit(ms, units) {
			// 空值 ⇒ 选「第二个单位」（SMH = 分钟；MHD = 小时）——比「小时」更符合手填习惯，
			// 也与 §19.5 的 `[ 10 ] [分钟 ▾]` 示例一致。
			if (!Number.isFinite(ms) || ms <= 0) return (units.length > 1 ? units[1] : units[0]).key;
			for (var i = 0; i < units.length; i++) {
				if (ms % units[i].ms === 0) return units[i].key;
			}
			return units[units.length - 1].key;
		}

		function timeUnitOf(units, key) {
			for (var i = 0; i < units.length; i++) if (units[i].key === key) return units[i];
			return null;
		}

		/**
		 * TimeField 回调父级的载荷：**与原生 input 事件同形**（`e.target.value` = 毫秒串）。
		 * ★ 这不是装饰：`test/codex-runner.test.mjs` 的 D-29 静态腿断言设置页仍有
		 *   `setField([...], e.target.value)` 这条**真实接线**——复合控件必须保持同一调用形，
		 *   否则那条腿会把「换控件」误判成「接线丢失」。
		 */
		function msEvent(ms) { return { target: { value: ms } }; }

		/**
		 * 时间字段（§19.5 / 腿 T-25）：`[数字输入] [单位下拉]` 两段式，**不是纯下拉**。
		 * @param {object} props { value（毫秒串）, units, disabled, onChange(e) }
		 * @pre  props.value ∈ { "", 数字串 } —— 非法值按「未设」渲染（不抛错）。
		 * @post 用户改数字 ⇒ onChange 收到 `{target:{value:"<整数毫秒>"}}`；清空 ⇒ `""`（= 不设/跟随默认）。
		 * @post 换单位**只换显示**：毫秒值不变，也不触发规则校验（后端仍是唯一裁决）。
		 */
		function TimeField(props) {
			var units = props.units || TIME_UNITS_SMH;
			var raw = props.value;
			var ms = raw === "" || raw === undefined || raw === null ? null : Number(raw);
			if (!Number.isFinite(ms)) ms = null;
			var [unitKey, setUnitKey] = useState(function () { return pickTimeUnit(ms, units); });
			var unit = timeUnitOf(units, unitKey) || units[0];
			var derived = ms === null ? "" : trimNumber(ms / unit.ms);
			var [text, setText] = useState(derived);
			var lastMs = useRef(ms);
			var lastUnit = useRef(unitKey);
			// ★ 外部值变了（首次加载 / 保存后刷新）才重放文本；**用户自己的输入不回灌**
			//   （否则输入 "1." 这类中间态会被规范化掉，小数点输不进去）。
			useEffect(function () {
				var external = lastMs.current !== ms;
				if (!external && lastUnit.current === unitKey) return;
				lastMs.current = ms;
				lastUnit.current = unitKey;
				if (external && ms !== null) {
					var best = pickTimeUnit(ms, units);
					if (best !== unitKey) { setUnitKey(best); return; }
				}
				setText(ms === null ? "" : trimNumber(ms / (timeUnitOf(units, unitKey) || units[0]).ms));
			}, [ms, unitKey, units]);
			return h("div", { className: "tc-time" }, [
				h("input", {
					className: "tc-field tc-time-num", type: "number", min: 0, step: "any", inputMode: "decimal",
					value: text,
					disabled: props.disabled,
					onChange: function (e) {
						var next = e.target.value;
						setText(next);
						if (next.trim() === "") { lastMs.current = null; props.onChange(msEvent("")); return; }
						var n = Number(next);
						if (!Number.isFinite(n)) return;
						var out = String(Math.round(n * unit.ms));
						lastMs.current = Number(out);
						props.onChange(msEvent(out));
					},
				}),
				h("select", {
					className: "tc-field tc-time-unit",
					value: unit.key,
					disabled: props.disabled,
					onChange: function (e) { setUnitKey(e.target.value); },
				}, units.map(function (u) {
					return h("option", { key: u.key, value: u.key }, u.label);
				})),
			]);
		}

		/**
		 * 一个字段（§19.4 三层）：主标签（人话）+ 技术键（灰小字）+ 控件 + 说明（它影响什么）。
		 * ★ 主标签**不得**是配置键原文（腿 T-23：设置页不得再出现裸键名当标签）。
		 */
		function field(title, key, control, help) {
			return h("div", { className: "tc-fieldbox" }, [
				h("div", { className: "tc-fieldhead" }, [
					h("span", { className: "tc-fieldname" }, title),
					key ? h("span", { className: "tc-fk" }, key) : null,
				]),
				control,
				help ? h("div", { className: "tc-help" }, help) : null,
			]);
		}

		/**
		 * 4 个 tab 的按钮条（§19.3 / 腿 T-24）：真 `<button role="tab">` + `aria-selected`。
		 * @post 恰有一个 tab 的 `aria-selected` 为 true（= 传入的 active）。
		 */
		function SettingsTabs(props) {
			var tabs = props.tabs || SETTINGS_TABS;
			var active = props.active;
			var onSelect = props.onSelect;
			return h("div", { className: "tc-tabs", role: "tablist" }, tabs.map(function (t) {
				var selected = active === t.id;
				return h("button", {
					key: t.id, type: "button", role: "tab",
					id: "tc-tab-" + t.id,
					"aria-selected": selected,
					"aria-controls": selected ? "tc-panel-" + t.id : undefined,
					tabIndex: selected ? 0 : -1,
					className: "tc-tab" + (selected ? " active" : ""),
					onClick: function () { if (onSelect) onSelect(t.id); },
				}, t.label);
			}));
		}
		//#endregion

		//#region 会话视图（U4：当前会话生效摘要 + apply/reset；无会话 → 复制命令降级）

		function copyText(text) {
			try {
				if (navigator.clipboard && navigator.clipboard.writeText) {
					navigator.clipboard.writeText(text).then(function () {}, function () {});
					return true;
				}
			} catch (e) { /* fall through */ }
			return false;
		}

		function routeLine(label, r) {
			var name = label === "round1" ? "Round 1" : "收敛轮";
			if (!r || r.ok === false) return name + "：无完整路由（回落主代理 / 未配置）";
			return name + "：" + r.provider + " · " + r.model
				+ " · 想得多细 " + (r.effort || "默认")
				+ " · 一次最多等 " + formatDuration(r.timeoutMs)
				+ "\n   来源：模型 " + r.pairSource + " · 推理档 " + (r.effortSource || "—") + " · 超时 " + (r.timeoutSource || "—");
		}

		function SessionCard(props) {
			var sessionId = props.sessionId;
			var summary = props.summary; // describeSessionView 结果（override + effective）或 null
			var busy = props.busy;
			var onApply = props.onApply;
			var onReset = props.onReset;
			var onRefresh = props.onRefresh;
			var hasOverride = !!(summary && summary.override);

			// ★ T-26b（§19.5 / §19.10）：**只有拿不到会话 id** 时才渲染那个复制输入框。
			if (!sessionId) {
				var cmd = 'advisor_config request={"action":"get"}';
				return h("div", { className: "tc-card", key: "session" }, [
					h("h4", { className: "tc-sec-title" }, "当前会话"),
					h("div", { className: "tc-help" }, "没能自动识别会话，把下面这行复制到对话里发给我："),
					h("div", { className: "tc-row" }, [
						h("textarea", {
							className: "tc-field tc-cmd", readOnly: true, rows: 2,
							value: cmd,
							onFocus: function (e) { e.target.select(); },
						}),
						h("button", {
							className: "tc-btn ghost", type: "button",
							onClick: function () { copyText(cmd); },
						}, "复制命令"),
					]),
				]);
			}

			// —— 已识别（正常态）：这里不得出现复制输入框 ——
			var eff = summary && summary.effective ? summary.effective : null;
			return h("div", { className: "tc-card", key: "session" }, [
				h("h4", { className: "tc-sec-title" }, [
					"当前会话",
					h("span", { className: "tc-badge " + (hasOverride ? "on" : "") }, hasOverride ? "有会话覆盖" : "无覆盖（会话默认）"),
				]),
				h("div", { className: "tc-identified" }, "✓ 当前会话已识别 " + sessionId.slice(0, 20) + (sessionId.length > 20 ? "…" : "")),
				h("div", { className: "tc-help" }, "生效优先级：会话覆盖 > 全局自定义 > 内置默认。"),
				h("pre", { className: "tc-summary" }, [
					eff ? routeLine("round1", eff.round1) : "…",
					"\n",
					eff ? routeLine("convergence", eff.convergence) : "…",
					"\n项目记忆：" + (eff && eff.includeProjectGuide ? (eff.includeProjectGuide.value ? "读" : "不读") + "（来源 " + eff.includeProjectGuide.source + "）" : "不读（默认）"),
				]),
				h("div", { className: "tc-row" }, [
					h("button", {
						className: "tc-btn", type: "button", disabled: busy,
						onClick: onApply,
					}, "应用到当前会话（表单 advisor 值）"),
					h("button", {
						className: "tc-btn ghost danger", type: "button", disabled: busy,
						onClick: onReset,
					}, "恢复会话默认"),
					h("button", {
						className: "tc-btn ghost", type: "button", disabled: busy,
						onClick: onRefresh,
					}, "刷新"),
				]),
			]);
		}
		//#endregion

		//#region 主页面

		function ThincoderPage(props) {
			var api = props.api;              // connection.api（可为空对象）
			var sessions = props.sessions;    // sessions 服务（可为空；useSessions kit hook 为主源）
			var useSessions = props.useSessions; // root 标准 kit：读取当前会话 id（owner {close} 本页不必须）

			var snap = useSessions ? useSessions(function (s) { return s; }) : null;
			var currentSessionId = snap && snap.current ? String(snap.current) : "";

			// —— 全局配置视图（GET /config 快照，供来源标注与表单基线） ——
			var [view, setView] = useState(null); // {base, user, effective}
			// —— 会话视图（GET /session） ——
			var [summary, setSummary] = useState(null);
			// —— provider/model 目录（connection.api.llm.*；失败降级文本输入） ——
			var [catalog, setCatalog] = useState(null); // {ok, providers, byGroup} | {ok:false}
			// —— codex 模型目录（GET /codex/models 动态发现；失败降级手输） ——
			var [codexModels, setCodexModels] = useState(null); // {ok, source, fetchedAt, models} | {ok:false, error}
			var [codexLoading, setCodexLoading] = useState(false);
			// —— 批 49：antigravity 模型目录（GET /antigravity/models；失败只影响本下拉） ——
			var [antigravityModels, setAntigravityModels] = useState(null);
			var [antigravityLoading, setAntigravityLoading] = useState(false);
			// —— 草稿 ——
			var [draft, setDraft] = useState(null);
			// —— UI ——
			var [msg, setMsg] = useState(null);   // {kind:'ok'|'error'|'info', text}
			var [busy, setBusy] = useState(false);
			var [errors, setErrors] = useState([]);
			// 批36-补4（§19.3）：当前 tab（首屏 = 常用）。★ 必须在任何 early-return 之前声明，
			// 否则 loading 态与就绪态的 hook 顺序不同（React 会报 hooks 数量变化）。
			var [activeTab, setActiveTab] = useState("common");
			// UI-3（R4/D-12）保存竞态防护：
			// - busyRef = busy 的同步镜像（ref 即时生效——setBusy 触发的重渲染落地前发生的事件
			//   也能读到 true，消除 state 闭包陈旧窗口）；
			// - busyTouchedRef = busy 窗口内被触碰的草稿字段路径表（enterBusy 起算）——保存成功后
			//   refreshView 只重放未触碰字段，触碰字段保留用户值并出提示条（防静默覆盖）。
			var busyRef = useRef(false);
			var busyTouchedRef = useRef({});
			// ★ 批 58（FR-1 / D1 乐观并发）：最近一次 GET /config 的 revision——保存时随 PUT 发回，
			//   基于旧版本的保存会得到 409 CONFIG_STALE（另一客户端已改），页面刷新后重试。
			var configRevisionRef = useRef(null);
			function enterBusy() {
				busyRef.current = true;
				busyTouchedRef.current = {}; // 自保存/操作发起时起算（此前的编辑已进本次载荷）
				setBusy(true);
			}
			function exitBusy() {
				busyRef.current = false;
				setBusy(false);
			}
			/** busy 窗口内的草稿编辑 → 记录触碰路径（refreshView 合并保留的依据）。 */
			function touchDuringBusy(paths) {
				if (!busyRef.current) return;
				for (var i = 0; i < paths.length; i++) busyTouchedRef.current[paths[i]] = true;
			}

			var refreshView = useCallback(function () {
				return apiCall("GET", "/config").then(function (d) {
					if (!d || d.ok !== true) { setMsg({ kind: "error", text: "config API 不可用：" + ((d && d.error) || "未知错误") }); return { response: null, preserved: false }; }
					var user = d.user && typeof d.user === "object" ? d.user : {};
					configRevisionRef.current = typeof d.revision === "string" ? d.revision : null;
					setView({ base: d.base || {}, user: user, effective: d.effective || {} });
					// 评审 #8：草稿从 user 层播种（base 值不预填——避免「无改动保存把 base 快照进 user 层」；
					// 生效值已在各组卡片「当前生效基线」行展示，来源标注齐全）
					var seeded = effectiveToDraft(user);
					// ★ 批 58 修复轮（代码评审 🔴#7 / US-1）：**不要**因 user 层已有池就强置 poolDirty。
					//   PUT 已是深合并——保存时省略 consultModels 即保留它；强置会让「只改 advisor.round1
					//   点保存」也整份提交池，抹掉手编的 runner.sandbox / timeoutMs / executable / proxy 等
					//   未触碰字段。poolDirty 只由用户实际增/删/改池行时置位（setPoolRow/addPoolRow/removePoolRow）。
					// UI-3（R4/D-12）：busy 窗口内有触碰 → 不整体替换草稿——未触碰字段重放新值、
					// 触碰字段保留用户值（preserved 返回给调用方附提示条文案）；无触碰 → 现行整体播种。
					var touched = busyTouchedRef.current || {};
					var preserved = false;
					for (var k in touched) {
						if (Object.prototype.hasOwnProperty.call(touched, k)) { preserved = true; break; }
					}
					busyTouchedRef.current = {};
					if (preserved) {
						setDraft(function (cur) { return mergeDraftPreservingTouched(seeded, cur, touched); });
					} else {
						setDraft(seeded);
					}
					return { response: d, preserved: preserved };
				});
			}, []);

			var refreshSession = useCallback(function (sid) {
				if (!sid) { setSummary(null); return; }
				return apiCall("GET", "/session?sessionId=" + encodeURIComponent(sid)).then(function (d) {
					setSummary(d && d.ok === true ? d : null);
					if (d && d.ok === false && d.reason) setMsg({ kind: "info", text: "会话视图：" + d.reason });
				});
			}, []);

			// 目录加载（评审修复：服务端 /catalog 优先——直读 llm-pi-ai settings 注册表，不依赖
			// 客户端 RPC；RPC 降级次之；都失败 → 手输，且失败原因渲染可见，不再静默）
			function loadCatalogViaRpc(cb) {
				var cat = { ok: false, providers: [], byGroup: {} };
				function finish() {
					if (cat.providers.length > 0) cat.ok = true;
					cb(cat);
				}
				if (!api || typeof api.llm !== "object" || api.llm === null) { cat.note = "connection.api.llm 不可用"; finish(); return; }
				var jobs = [];
				try {
					if (typeof api.llm.providers === "function") {
						jobs.push(Promise.resolve(api.llm.providers({})).then(function (r) {
							var val = r && r.result ? r.result : r;
							if (val && val.ok === false) throw new Error((val.error && val.error.message) || "providers RPC failed");
							var list = (val && val.ok === true ? val.value : val) || {};
							var arr = Array.isArray(list.providers) ? list.providers : [];
							arr.forEach(function (p) { if (p && p.provider) cat.providers.push({ id: p.provider, name: p.displayName || p.provider }); });
						}).catch(function (e) { cat.note = String(e && e.message ? e.message : e); }));
					}
					if (typeof api.llm.models === "function") {
						jobs.push(Promise.resolve(api.llm.models({})).then(function (r) {
							var val = r && r.result ? r.result : r;
							if (val && val.ok === false) throw new Error((val.error && val.error.message) || "models RPC failed");
							var list = (val && val.ok === true ? val.value : val) || {};
							var groups = Array.isArray(list.groups) ? list.groups : [];
							groups.forEach(function (g) {
								if (g && g.id && Array.isArray(g.models)) cat.byGroup[g.id] = { models: g.models };
							});
						}).catch(function (e) {
							if (!cat.note) cat.note = String(e && e.message ? e.message : e);
						}));
					}
				} catch (e) {
					cat.note = String(e && e.message ? e.message : e);
				}
				if (jobs.length === 0) { cat.note = "RPC 方法不存在"; finish(); return; }
				Promise.all(jobs).then(finish, finish);
			}

			useEffect(function () {
				var cancelled = false;
				function merge(settings, rpc) {
					if (cancelled) return;
					var pm = {};
					var bg = {};
					function add(id, name, models, src) {
						if (!id || pm[id]) return;
						pm[id] = { id: id, name: name || id };
						bg[id] = {
							models: (models || []).map(function (m) {
								return { id: m.id, name: m.name, efforts: m.efforts };
							}).filter(function (m) { return m.id; }),
							source: src,
						};
					}
					// settings 覆盖层优先（模型/effort 完整，含 reasoningEfforts 富化）
					(settings && settings.ok ? settings.providers : []).forEach(function (p) {
						add(p.id, p.displayName || p.id, p.models || [], "settings");
					});
					// RPC 运行时目录补充内置路由（如 deepseek-official——不在 settings 覆盖层）
					(rpc && rpc.ok ? rpc.providers : []).forEach(function (p) {
						if (!p.id || pm[p.id]) return;
						var g = rpc.byGroup && rpc.byGroup[p.id];
						add(p.id, p.name || p.id, (g && g.models) || [], "rpc");
					});
					var providers = Object.keys(pm).map(function (k) { return pm[k]; });
					if (providers.length === 0) {
						setCatalog({ ok: false, note: "provider/model 目录不可用（" + ((settings && settings.error) || "catalog 无数据") + "；" + ((rpc && rpc.note) || "RPC 亦不可用") + "）" });
						return;
					}
					setCatalog({ ok: true, providers: providers, byGroup: bg, source: "merged" });
				}
				// 宿主 /catalog（settings 兜底目录，模型/effort 权威）→ RPC（运行时全量目录）
				// → 合并；两者皆败才降级手输。settings 目录已含模型的 provider 保留 settings 侧
				// 数据，RPC 只补 settings 缺失的内置路由。
				apiCall("GET", "/catalog").then(function (d) {
					if (cancelled) return;
					var settings = (d && d.ok === true && Array.isArray(d.providers) && d.providers.length > 0)
						? { ok: true, providers: d.providers }
						: { ok: false, error: (d && d.error) || "catalog 端点无数据" };
					loadCatalogViaRpc(function (rpc) {
						if (cancelled) return;
						merge(settings, rpc);
					});
				}).catch(function (e) {
					if (cancelled) return;
					loadCatalogViaRpc(function (rpc) {
						if (cancelled) return;
						merge({ ok: false, error: String(e && e.message ? e.message : e) }, rpc);
					});
				});
				return function () { cancelled = true; };
			}, [api]);

			// codex 模型目录加载（5.6 发现 API；失败 → CodexModelInput 内联降级手输）。
			// 评审 C3：executable 参数透传——草稿里改了 executable 后立即刷新也用新值。
			var loadCodexModels = useCallback(function (refresh, executable) {
				setCodexLoading(true);
				var qs = [];
				if (refresh) qs.push("refresh=1");
				if (executable) qs.push("executable=" + encodeURIComponent(executable));
				return apiCall("GET", "/codex/models" + (qs.length > 0 ? "?" + qs.join("&") : "")).then(function (d) {
					setCodexModels(d && d.ok === true ? d : { ok: false, error: (d && d.error) || "发现失败" });
					return d;
				}).finally(function () { setCodexLoading(false); });
			}, []);

			// 批 49：antigravity 模型目录加载（失败 → 本卡片内联降级手输，不影响 dsh/codex）
			var loadAntigravityModels = useCallback(function (refresh, executable) {
				setAntigravityLoading(true);
				var qs = [];
				if (refresh) qs.push("refresh=1");
				if (executable) qs.push("executable=" + encodeURIComponent(executable));
				return apiCall("GET", "/antigravity/models" + (qs.length > 0 ? "?" + qs.join("&") : "")).then(function (d) {
					if (d && d.ok === true) {
						// 目录 → 与 CodexModelInput 同形的选择项（slug/efforts）；antigravity 的 effort 是固定枚举。
						setAntigravityModels({
							ok: true, source: d.source, fetchedAt: d.fetchedAt,
							models: (Array.isArray(d.models) ? d.models : []).map(function (m) {
								var id = m && (m.id || m.slug);
								return id ? { slug: id, displayName: (m && m.name) || id, efforts: ANTIGRAVITY_EFFORTS, defaultEffort: "medium", visibility: "list" } : null;
							}).filter(Boolean),
						});
					} else {
						setAntigravityModels({ ok: false, error: (d && (d.error || d.code)) || "发现失败" });
					}
					return d;
				}).finally(function () { setAntigravityLoading(false); });
			}, []);

			// 初始加载
			useEffect(function () {
				refreshView();
				loadCodexModels(false);
				loadAntigravityModels(false);
			}, [refreshView, loadCodexModels, loadAntigravityModels]);
			useEffect(function () {
				refreshSession(currentSessionId);
			}, [currentSessionId, refreshSession]);

			function setField(parts, value) {
				setDraft(function (d) {
					if (!d) return d;
					var next = JSON.parse(JSON.stringify(d));
					var cur = next;
					for (var i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
					cur[parts[parts.length - 1]] = value;
					return next;
				});
				setErrors([]);
				touchDuringBusy([parts.join(".")]); // UI-3（R4/D-12）：busy 窗口内的编辑记触碰（合并保留依据）
			}

			// 批 36-补2（设计档 §十七 §17.4）：台账三键的草稿写入。**改动即置 ledgerDirty**
			// （否则这次编辑永远发不出去——user 层原本没有 ledger 时默认不发送，见 draftToPayload）。
			function setLedgerField(field, value) {
				setDraft(function (d) {
					if (!d) return d;
					var next = JSON.parse(JSON.stringify(d));
					if (!next.ledger) next.ledger = ledgerToDraft(null);
					next.ledger[field] = value;
					next.ledgerDirty = true;
					return next;
				});
				setErrors([]);
				touchDuringBusy(["ledger." + field]); // busy 窗口内的编辑同样要保留（合并依据）
			}

			// 评审 C5：codex 模型变更 → 清 effort（旧 effort 对新模型可能非法，留空回落模型默认）
			function setGroupField(gk, field, value) {
				setDraft(function (d) {
					if (!d) return d;
					var next = JSON.parse(JSON.stringify(d));
					if (!next.advisor) next.advisor = {};
					if (!next.advisor[gk]) next.advisor[gk] = { provider: "", model: "", effort: "", timeoutMs: "" };
					next.advisor[gk][field] = value;
					if (field === "provider") next.advisor[gk].model = ""; // provider 变更重置 model
					if (field === "codexModel") next.advisor[gk].codexEffort = ""; // 模型变更重置 effort（枚举随模型）
					return next;
				});
				setErrors([]);
				// UI-3（R4/D-12）：派生重置的字段一并记触碰——合并保留用户 provider 而重放服务端
				// model 会拼出不匹配对（合并必须维持「provider 变更清 model」的表单不变式）
				var touched = ["advisor." + gk + "." + field];
				if (field === "provider") touched.push("advisor." + gk + ".model");
				if (field === "codexModel") touched.push("advisor." + gk + ".codexEffort");
				touchDuringBusy(touched);
			}

			function saveGlobal() {
				// 批 36-补2（§17.4 / §17.5）：台账三键的**提前提示**与既有内联校验合并成一处
				// （前端校验只用 `ledgerDraftErrors`——规则不在这里重写；最终裁决仍是后端 PUT）。
				var errs = validateDraft(draft).concat(ledgerDraftErrors(draft));
				if (errs.length > 0) { setErrors(errs); return; }
				enterBusy();
				setMsg(null);
				// ★ 批 58（D1 乐观并发）：带上最近一次 GET 的 revision。409 的判别用 **body.code**
				//   （CONFIG_STALE），不靠 HTTP status 文案——机器判别只看 code。
				var putPayload = { config: draftToPayload(draft) };
				if (typeof configRevisionRef.current === "string") putPayload.expectedRevision = configRevisionRef.current;
				apiCall("PUT", "/config", putPayload).then(function (d) {
					if (d && d.status === 409 && d.code === "CONFIG_STALE") {
						// 另一客户端刚保存过：刷新草稿（拿到新值与新 revision），提示用户重试。
						return refreshView().then(function (r) {
							// ★ 修复轮 🟡#15②：refreshView 失败（response=null）时不能说「已刷新」——如实报
							// 双事实：本次未写入 + 刷新失败（refreshView 自己已设置错误信息，这里追加）。
							if (!r || !r.response) {
								setMsg(function (m) {
									return { kind: "error", text: (m && m.text ? m.text + "\n" : "") + "配置已被其他会话修改，本次未写入任何字段；但刷新视图失败，请手动刷新页面后重试" };
								});
								return;
							}
							setMsg({ kind: "error", text: "配置已被其他会话修改，已刷新，请重试（本次未写入任何字段）" });
						});
					}
					if (!d || d.ok !== true) {
						var list = (d && Array.isArray(d.errors) ? d.errors : []);
						setMsg({ kind: "error", text: list.length > 0 ? "保存失败：" + list.join("；") : ("保存失败：" + ((d && d.error) || "未知错误")) });
						return;
					}
					// ★ 修复轮 🟡#15③：PUT 成功返回新 revision ⇒ **先**同步到 ref 再刷新视图。旧实现只在
					// refreshView 成功时更新；刷新失败后用户重试会用旧 revision ⇒ 误报 409。
					if (typeof d.revision === "string") configRevisionRef.current = d.revision;
					// UI-3（R4/D-12）：保存后刷新——若 busy 窗口内有触碰（表单被编辑），合并保留 +
					// 提示条；无触碰 → 常规整体播种（现行行为）。刷新失败时错误信息由 refreshView
					// 设置（不覆盖——下方分支在其后追加「保存已生效」info 行，双事实如实呈现）。
					return refreshView().then(function (r) {
						if (!r || !r.response) {
							// R4 收尾 #3（code review 跟进）：保存成功但刷新失败——refreshView 已
							// 设置错误信息（不覆盖），经 functional setMsg 在其后追加 info 行，双事实
							// 如实呈现（保存已生效 + 刷新视图失败）。functional 更新取到 refreshView
							// 先入队的最新 msg（闭包里的 msg 是陈旧 state 值，不可读）。
							setMsg(function (m) {
								return { kind: (m && m.kind) || "info", text: (m && m.text ? m.text + "\n" : "") + "保存已生效，但刷新视图失败" };
							});
							return;
						}
						var note = r.preserved ? "；保存期间有编辑，已保留你的修改" : "";
						setMsg({ kind: "ok", text: "已保存——写入自定义配置，无需重启，下次评审/工具调用即生效" + ((d.notes && d.notes.length > 0) ? "；注意：" + d.notes.join("；") : "") + note });
					});
				}).finally(function () { exitBusy(); });
			}

			function restoreGlobal() {
				if (typeof window !== "undefined" && window.confirm
					&& !window.confirm("恢复默认会删除你在本页保存的全部自定义配置，回落到插件内置默认。确定继续？")) {
					return;
				}
				enterBusy();
				setMsg(null);
				apiCall("DELETE", "/config").then(function (d) {
					if (!d || d.ok !== true) {
						setMsg({ kind: "error", text: "恢复默认失败：" + ((d && d.error) || "未知错误") });
						return;
					}
					return refreshView().then(function (r) {
						if (!r || !r.response) return; // 刷新失败：错误信息由 refreshView 设置（不覆盖）
						var note = r.preserved ? "；保存期间有编辑，已保留你的修改" : "";
						setMsg({ kind: "ok", text: "已恢复默认——自定义配置已删除，回落到内置默认（cordis.patch.yml 里的配置需重启 DSH 才重新读取）" + note });
					});
				}).finally(function () { exitBusy(); });
			}

			function applySession() {
				if (!currentSessionId) return;
				var errs = validateDraft(draft);
				if (errs.length > 0) { setErrors(errs); return; }
				var advisor = {};
				GROUP_KEYS.forEach(function (gk) {
					var g = draft.advisor[gk] || {};
					// D-13（R4 注释修正，登记表 D-23 残项）：服务端 sanitizeSessionAdvisor 一期即接受
					// runner 字段（validateAdvisorGroup/sanitizeGroup 归一化保留 codex-cli 行）——旧注释
					// 「不收 runner」与事实相反。本页「应用到会话」仍只发 provider/model/effort/timeoutMs
					// 是有意的 UX 取舍：runner/codex 模型属全局配置面（Codex CLI 卡片），会话级 runner
					// 覆盖走 advisor_config 工具 set roundN.runner（R4 后三面均接受）。
					// 批 33：app-server 组同款（它同样不经 provider/model 路由）。
					if (isCliRunnerKind(g.runnerKind)) return;
					var out = {};
					if (g.provider) out.provider = g.provider;
					if (g.model) out.model = g.model;
					if (g.effort) out.effort = g.effort;
					if (g.timeoutMs !== "" && g.timeoutMs !== undefined && g.timeoutMs !== null) out.timeoutMs = Number(g.timeoutMs);
					if (Object.keys(out).length > 0) advisor[gk] = out;
				});
				if (draft.advisor && typeof draft.advisor.includeProjectGuide === "boolean") advisor.includeProjectGuide = draft.advisor.includeProjectGuide;
				enterBusy();
				apiCall("POST", "/apply-session", { sessionId: currentSessionId, advisor: advisor }).then(function (d) {
					if (!d || d.ok !== true) {
						var list = (d && Array.isArray(d.errors) ? d.errors : []);
						setMsg({ kind: "error", text: "应用到会话失败：" + (list.length > 0 ? list.join("；") : ((d && d.reason) || (d && d.error) || "未知错误")) });
						return;
					}
					setMsg({ kind: "ok", text: "已应用到当前会话（advisorOverride 更新）" });
					return refreshSession(currentSessionId);
				}).finally(function () { exitBusy(); });
			}

			function resetSession() {
				if (!currentSessionId) return;
				enterBusy();
				apiCall("DELETE", "/session?sessionId=" + encodeURIComponent(currentSessionId)).then(function (d) {
					if (!d || d.ok !== true) {
						setMsg({ kind: "error", text: "恢复会话默认失败：" + ((d && d.reason) || (d && d.error) || "未知错误") });
						return;
					}
					setMsg({ kind: "ok", text: "已恢复会话默认（advisorOverride 清除）" });
					return refreshSession(currentSessionId);
				}).finally(function () { exitBusy(); });
			}

			if (!view || !draft) {
				// 评审 #7：加载失败（config API 不可用等）时错误可见 + 可重试，而非永久 loading
				return h("div", { className: "tc-page" }, [
					msg ? h("div", { className: "tc-msg " + msg.kind }, msg.text) : null,
					h("p", { className: "tc-hint" }, view ? "正在初始化表单…" : "加载 Thincoder 配置…"),
					msg && msg.kind === "error"
						? h("button", { className: "tc-btn", type: "button", onClick: function () { setMsg(null); refreshView(); } }, "重试")
						: null,
				]);
			}

			var base = view.base;
			var user = view.user;

			// —— 每张组的当前生效基线（读视图快照，含来源标注：U2） ——
			function baseline(gk) {
				var effG = view.effective.advisor && view.effective.advisor[gk] ? view.effective.advisor[gk] : {};
				var parts = ["advisor", gk];
				var cells = [
					{ label: "用哪家的模型", value: effG.provider, src: fieldSource(base, user, parts.concat(["provider"])) },
					{ label: "具体用哪个模型", value: effG.model, src: fieldSource(base, user, parts.concat(["model"])) },
					{ label: "想得多细", value: effG.effort, src: fieldSource(base, user, parts.concat(["effort"])) },
					{ label: "一次最多等多久", value: effG.timeoutMs === undefined ? undefined : formatDuration(effG.timeoutMs), src: fieldSource(base, user, parts.concat(["timeoutMs"])) },
				];
				return cells.map(function (c) {
					var val = c.value === undefined || c.value === null ? "—" : String(c.value);
					return c.label + "：" + val + "（" + c.src + "）";
				}).join("  ·  ");
			}

			function groupCard(gk) {
				var g = draft.advisor[gk] || {};
				var desc = gk === "round1"
					? "第一次全量评审用这组模型——建议旗舰模型，预算给足（大范围审查最慢）。"
					: "复审（Round 2+）核销用这组——建议快档模型 + 低推理档，提速不降协议。";
				// §19.5 的两条说明逐字：R1「越细越慢。首次全量评审建议 high。」· 收敛「复审不追求深度，建议 low。」
				var effortHelp = gk === "round1" ? "越细越慢。首次全量评审建议 high。" : "复审不追求深度，建议 low。";
				// §19.5：R1「范围 1 秒 ~ 1 小时，超出会被拒。」· 收敛「比 Round 1 短些，卡住能早点收手。」
				// ★ 时间字段的上限必须写在字段下方（§19.5 / 实施要求 4）：收敛行补同一句上限。
				var timeoutHelp = gk === "round1"
					? "范围 1 秒 ~ 1 小时，超出会被拒。"
					: "比 Round 1 短些，卡住能早点收手。上限同样 1 小时，超了会被拒。";
				var isCodex = isCliRunnerKind(g.runnerKind);
				var gridChildren = isCodex ? [
					field("用哪个 Codex 模型", "runner.model", h(CodexModelInput, {
						// 批 49：antigravity 行用 /antigravity/models 的目录；codex 族仍用 codex 目录
					catalog: g.runnerKind === ANTIGRAVITY_RUNNER_KIND ? antigravityModels : codexModels, noun: g.runnerKind === ANTIGRAVITY_RUNNER_KIND ? "antigravity" : "codex", value: g.codexModel, disabled: busy,
						onChange: function (v) { setGroupField(gk, "codexModel", v); },
					}), "目录里只列真实可用的模型。"),
					field("想得多细", "runner.effort", h(CodexEffortInput, {
						catalog: g.runnerKind === ANTIGRAVITY_RUNNER_KIND ? antigravityModels : codexModels, model: g.codexModel, value: g.codexEffort, disabled: busy,
						onChange: function (v) { setGroupField(gk, "codexEffort", v); },
					}), "跟着上面的模型档位联动。"),
					field("一次最多等多久", "timeoutMs", h(TimeField, {
						value: g.timeoutMs, units: TIME_UNITS_SMH, disabled: busy,
						onChange: function (e) { setGroupField(gk, "timeoutMs", e.target.value); },
					}), timeoutHelp),
				] : [
					field("用哪家的模型", "provider", h(ProviderInput, {
						catalog: catalog, value: g.provider, disabled: busy,
						onChange: function (v) { setGroupField(gk, "provider", v); },
					}), "下拉里只有真实存在的服务商，选不出错。"),
					field("具体用哪个模型", "model", h(ModelInput, {
						catalog: catalog, provider: g.provider, value: g.model, disabled: busy,
						onChange: function (v) { setGroupField(gk, "model", v); },
					}), "列表跟着上面的服务商联动。"),
					field("想得多细", "effort", h(EffortInput, {
						catalog: catalog, provider: g.provider, model: g.model,
						value: g.effort, disabled: busy,
						onChange: function (v) { setGroupField(gk, "effort", v); },
					}), effortHelp),
					field("一次最多等多久", "timeoutMs", h(TimeField, {
						value: g.timeoutMs, units: TIME_UNITS_SMH, disabled: busy,
						onChange: function (e) { setGroupField(gk, "timeoutMs", e.target.value); },
					}), timeoutHelp),
				];
				return h("div", { className: "tc-card", key: gk }, [
					h("h4", { className: "tc-sec-title" }, GROUP_LABEL[gk]),
					h("div", { className: "tc-help" }, desc + " 留空则跟随当前会话模型 / 默认值。"),
					g.runnerKind === "codex-app-server" ? h("div", { className: "tc-help" }, APP_SERVER_HINT) : null,
					h("div", { className: "tc-grid" }, [
						field("谁来执行", "runner", h(RunnerSelect, {
							value: g.runnerKind, disabled: busy,
							onChange: function (v) { setGroupField(gk, "runnerKind", v); },
						}), "没特殊情况就选「跟着当前会话」。"),
					].concat(gridChildren)),
					h("div", { className: "tc-baseline" }, "当前生效： " + baseline(gk)),
				]);
			}

			function consultPoolCard() {
				var rows = draft.consultModels || [];
				var effSrc = fieldSource(base, user, ["consultModels"]);
				return h("div", { className: "tc-card", key: "pool" }, [
					h("h4", { className: "tc-sec-title" }, [
						"会诊模型池",
						h("span", { className: "tc-fk" }, "consultModels"),
					]),
					h("div", { className: "tc-help" }, "至少两家才叫交叉——只配一家就是普通提问，没有分歧可比。会诊（多模型并行分析）与飞刀（交给更强模型改代码）共用此池；第一行是飞刀默认。增删行后点「保存全局默认」。来源：" + effSrc + "。"),
					rows.some(function (r) { return r.runnerKind === "codex-app-server"; })
						? h("div", { className: "tc-help" }, APP_SERVER_HINT) : null,
					h("div", { className: "tc-colhead" }, [
						h("span", null, "谁来执行"),
						h("span", null, "服务商 / Codex 模型"),
						h("span", null, "模型 / 想得多细"),
						h("span", { style: { textAlign: "right" } }, ""),
					]),
					rows.map(function (row, i) {
						var rowCodex = isCliRunnerKind(row.runnerKind);
						return h("div", { className: "tc-row pool", key: "row" + i }, [
							h(RunnerSelect, {
								value: row.runnerKind || "", disabled: busy,
								onChange: function (v) { setPoolRow(i, "runnerKind", v); },
							}),
							rowCodex
								? h(CodexModelInput, {
									catalog: row.runnerKind === ANTIGRAVITY_RUNNER_KIND ? antigravityModels : codexModels, noun: row.runnerKind === ANTIGRAVITY_RUNNER_KIND ? "antigravity" : "codex", value: row.codexModel, disabled: busy,
									onChange: function (v) { setPoolRow(i, "codexModel", v); },
								})
								: h(ProviderInput, {
									catalog: catalog, value: row.provider, disabled: busy,
									onChange: function (v) { setPoolRow(i, "provider", v); },
								}),
							rowCodex
								? h(CodexEffortInput, {
									catalog: row.runnerKind === ANTIGRAVITY_RUNNER_KIND ? antigravityModels : codexModels, model: row.codexModel, value: row.codexEffort, disabled: busy,
									onChange: function (v) { setPoolRow(i, "codexEffort", v); },
								})
								: h("div", { className: "tc-stack" }, [
									h(ModelInput, {
										catalog: catalog, provider: row.provider, value: row.model, disabled: busy,
										onChange: function (v) { setPoolRow(i, "model", v); },
									}),
									// UI-1（R1）：dsh 行 effort 下拉按行 provider+model 从 /catalog 取档位（替换静态枚举）
									h(EffortInput, {
										catalog: catalog, provider: row.provider, model: row.model, narrow: true,
										value: row.effort, disabled: busy,
										onChange: function (v) { setPoolRow(i, "effort", v); },
									}),
								]),
							h("button", {
								className: "tc-btn ghost danger", type: "button", disabled: busy,
								onClick: function () { removePoolRow(i); },
							}, "删"),
						]);
					}),
					h("button", {
						className: "tc-btn ghost", type: "button", disabled: busy,
						onClick: addPoolRow,
					}, "+ 添加模型"),
				]);
			}

			function setPoolRow(i, field, value) {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.poolDirty = true; // 评审 #4：池被编辑 → 保存时显式整体替换
					var rows = next.consultModels || (next.consultModels = []);
					if (!rows[i]) rows[i] = { provider: "", model: "", effort: "", runnerKind: "", codexModel: "", codexEffort: "" };
					rows[i][field] = value;
					if (field === "provider") rows[i].model = "";
					if (field === "runnerKind" && isCliRunnerKind(value)) rows[i].model = ""; // 切到 CLI 族（codex/antigravity）：清 dsh model
					if (field === "codexModel") rows[i].codexEffort = ""; // 评审 C5：模型变更重置 effort
					return next;
				});
				setErrors([]);
				// UI-3（R4/D-12）：池按整池保留（行结构互相关联 + 保存侧净化可能重排索引——见 merge 注释）
				touchDuringBusy(["consultModels"]);
			}
			function addPoolRow() {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.poolDirty = true;
					var rows = next.consultModels || (next.consultModels = []);
					if (rows.length >= 5) return d;
					rows.push({ provider: "", model: "", effort: "", runnerKind: "", codexModel: "", codexEffort: "" });
					return next;
				});
				setErrors([]);
				touchDuringBusy(["consultModels"]); // 结构性变更：整池保留
			}

			function codexCliCard() {
				var cc = draft.codexCli || {};
				var effSrc = fieldSource(base, user, ["codexCli"]);
				var catInfo = codexModels && codexModels.ok
					? "模型目录已拉取：" + codexModels.models.length + " 个模型（来源 " + codexModels.source + " · " + (codexModels.fetchedAt || "").slice(0, 19).replace("T", " ") + " UTC）"
					: "模型目录未拉取：" + ((codexModels && codexModels.error) || "…");
				return h("div", { className: "tc-card", key: "codex" }, [
					h("h4", { className: "tc-sec-title" }, "Codex 通道（codex-cli 后端）"),
					h("div", { className: "tc-help" }, "当「谁来执行」选了 codex-cli 时，从这里取程序位置 / 代理 / AGENTS.md 策略 / 超时。全部可留空（内置默认：codex · inherit · disable · 600000）。当前来源：" + effSrc + "。"),
					h("div", { className: "tc-help" }, "选 codex-app-server 的行不读本节（走平台 provider，只读；见上方池 / 组内提示）。"),
					h("div", { className: "tc-help" }, catInfo),
					h("div", { className: "tc-grid" }, [
						field("Codex 程序在哪", "executable", h("input", {
							className: "tc-field", type: "text", placeholder: "默认直接找 PATH 里的 codex（装了两份时填绝对路径）",
							value: cc.executable,
							disabled: busy,
							onChange: function (e) { setCodexField("executable", e.target.value); },
						}), "默认直接找 PATH 里的 codex；装了两份时建议填绝对路径。"),
						field("没指定模型时用哪个", "model", h(CodexModelInput, {
							catalog: codexModels, value: cc.model || "", disabled: busy,
							onChange: function (v) { setCodexField("model", v); },
						}), "Codex 侧默认模型；行里选了模型就以行为准。"),
						field("走不走代理", "proxyMode", h("select", {
							className: "tc-field",
							value: cc.proxyMode || "",
							disabled: busy,
							onChange: function (e) { setCodexField("proxyMode", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "（未设——默认 inherit：先看环境变量，没有则用 Windows 系统代理）"),
							CODEX_PROXY_MODES.map(function (v) { return h("option", { key: v, value: v }, v); }),
						]), "只有把上一项选成 url（自定义地址）才会出现下面的地址框。"),
						cc.proxyMode === "url" ? field("代理地址", "proxyUrl", h("input", {
							className: "tc-field", type: "text", placeholder: "http://127.0.0.1:7897",
							value: cc.proxyUrl,
							disabled: busy,
							onChange: function (e) { setCodexField("proxyUrl", e.target.value); },
						}), "以 http:// 或 https:// 开头。") : null,
						field("读不读 Codex 的 AGENTS.md", "agentsMdPolicy", h("select", {
							className: "tc-field",
							value: cc.agentsMdPolicy || "",
							disabled: busy,
							onChange: function (e) { setCodexField("agentsMdPolicy", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "（未设——默认 disable 防行为链劫持）"),
							CODEX_AGENTSMD.map(function (v) { return h("option", { key: v, value: v }, v); }),
						]), "默认 disable，防止行为链被劫持。"),
						field("一次最多等多久", "defaultTimeoutMs", h(TimeField, {
							value: cc.defaultTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setCodexField("defaultTimeoutMs", e.target.value); },
						}), "上限 1 小时（60 分钟），超了会被拒。"),
						field("总共最多跑多久", "budgetCapMs", h(TimeField, {
							value: cc.budgetCapMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setCodexField("budgetCapMs", e.target.value); },
						}), "必须小于 Codex 的总时限。上限 1 小时（60 分钟），超了会被拒。"),
						field("多久没动静算卡死", "idleTimeoutMs", h(TimeField, {
							value: cc.idleTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setCodexField("idleTimeoutMs", e.target.value); },
						}), "二期功能，现在不影响使用。上限 1 小时（60 分钟），超了会被拒。"),
						field("最多同时开几个", "maxConcurrent", h("input", {
							className: "tc-field", type: "number", min: 1, max: 64, step: 1,
							placeholder: "默认 8（全机制叠加共享；超限 fail-fast 不排队）",
							value: cc.maxConcurrent,
							disabled: busy,
							onChange: function (e) { setCodexField("maxConcurrent", e.target.value); },
						}), "开太多会抢内存。"),
						field("eng_coder 用哪条通道", "engCoderRunner", h("select", {
							className: "tc-field",
							value: cc.engCoderRunner || "",
							disabled: busy,
							onChange: function (e) { setCodexField("engCoderRunner", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "dsh（默认——DSH 实现子代理）"),
							h("option", { key: "dsh", value: "dsh" }, "dsh（显式）"),
							h("option", { key: "codex-cli", value: "codex-cli" }, "codex-cli（本地 Codex CLI 写任务）"),
				h("option", { key: "antigravity-cli", value: "antigravity-cli" }, "antigravity-cli（本机 agy · 写模式）"),
						]), "写代码任务的执行后端；只读通道不在选项里。"),
					]),
					h("div", { className: "tc-row" }, [
						h("button", {
							className: "tc-btn ghost", type: "button", disabled: busy || codexLoading,
							onClick: function () {
								// 评审 C3/C4：刷新带草稿 executable；结果按 ok/error 分别反馈
								loadCodexModels(true, (draft.codexCli && draft.codexCli.executable) || "").then(function (d) {
									if (d && d.ok === true) setMsg({ kind: "ok", text: "模型目录已刷新：" + d.models.length + " 个模型（来源 " + d.source + "）" });
									else setMsg({ kind: "error", text: "模型目录刷新失败：" + ((d && d.error) || "未知错误") + "——下拉已降级手输" });
								});
							},
						}, codexLoading ? "刷新中…" : "刷新模型目录"),
					]),
				]);
			}

			function antigravityCliCard() {
				var ag = draft.antigravityCli || {};
				var effSrc = fieldSource(base, user, ["antigravityCli"]);
				var catInfo = antigravityModels && antigravityModels.ok
					? "模型目录已拉取：" + antigravityModels.models.length + " 个模型（来源 " + antigravityModels.source + " · " + (antigravityModels.fetchedAt || "").slice(0, 19).replace("T", " ") + " UTC）"
					: "模型目录未拉取：" + ((antigravityModels && antigravityModels.error) || "…");
				return h("div", { className: "tc-card", key: "antigravity" }, [
					h("h4", { className: "tc-sec-title" }, "Antigravity 通道（agy 后端）"),
					h("div", { className: "tc-help" }, "当「谁来执行」选了 antigravity-cli 时，从这里取程序位置 / 代理 / 模型 / 超时。可留空的项各有内置默认（executable 默认 agy · defaultTimeoutMs 默认 600000 · agentsMdPolicy 默认 disable）；proxyUrl 必须填——未配即拒跑（PROXY_NOT_CONFIGURED、零任务子进程）。当前来源：" + effSrc + "。"),
					h("div", { className: "tc-help" }, "代理是硬前置：每次调用先探活；探不到就秒失败、不创建任务子进程、不自动回落。评审/会诊默认在隔离副本里跑（结构性只读；isolation:none 回落真实工作区 + 事后判定），飞刀/eng_coder 用写模式。"),
					h("div", { className: "tc-help" }, catInfo),
					h("div", { className: "tc-grid" }, [
						field("agy.exe 在哪", "executable", h("input", {
							className: "tc-field", type: "text", placeholder: "默认找 PATH 里的 agy.exe（装了两份时填绝对路径）",
							value: ag.executable || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("executable", e.target.value); },
						}), "必须指向 agy.exe；.cmd shim / shim-only 发行版会被拒绝（RUNNER_UNAVAILABLE）。"),
						field("代理地址", "proxyUrl", h("input", {
							className: "tc-field", type: "text", placeholder: "http://127.0.0.1:7897",
							value: ag.proxyUrl || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("proxyUrl", e.target.value); },
						}), "以 http:// 或 https:// 开头。代理不可达 = PROXY_UNREACHABLE（零任务子进程）。"),
						field("代理探活等多久", "proxyProbeTimeoutMs", h("input", {
							className: "tc-field", type: "number", min: 200, max: 3000, step: 100,
							placeholder: "默认 1500（200~3000）",
							value: ag.proxyProbeTimeoutMs,
							disabled: busy,
							onChange: function (e) { setAntigravityField("proxyProbeTimeoutMs", e.target.value); },
						}), "代理门 ≤ 该值 + 连接耗时；默认 1500ms。"),
						field("没指定模型时用哪个", "model", h(CodexModelInput, {
							catalog: antigravityModels, noun: "antigravity", value: ag.model || "", disabled: busy,
							onChange: function (v) { setAntigravityField("model", v); },
						}), "来自 agy models 的模型 id；行里选了模型就以行为准。"),
						field("默认 effort", "effort", h("select", {
							className: "tc-field",
							value: ag.effort || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("effort", e.target.value); },
						}, [h("option", { key: "", value: "" }, "（未设——CLI 默认）")].concat(ANTIGRAVITY_EFFORTS.map(function (v) { return h("option", { key: v, value: v }, v); }))), "off ⇒ 不传 --effort。"),
						field("一次最多等多久", "defaultTimeoutMs", h(TimeField, {
							value: ag.defaultTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setAntigravityField("defaultTimeoutMs", e.target.value); },
						}), "30000~3600000ms（30s~1h）。"),
						field("多久没动静算卡死", "idleTimeoutMs", h(TimeField, {
							value: ag.idleTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setAntigravityField("idleTimeoutMs", e.target.value); },
						}), "写路径的空闲判定；只读路径恒关。0 = 关。"),
						field("最多同时开几个", "maxConcurrent", h("input", {
							className: "tc-field", type: "number", min: 1, max: 64, step: 1,
							placeholder: "默认 8（超限 fail-fast 不排队）",
							value: ag.maxConcurrent,
							disabled: busy,
							onChange: function (e) { setAntigravityField("maxConcurrent", e.target.value); },
						}), "所有机制叠加共享的全局上限。"),
						field("评审期间仓变化时", "strictReadOnly", h("label", { className: "tc-help" }, [
							h("input", {
								type: "checkbox", checked: ag.strictReadOnly === true, disabled: busy,
								onChange: function (e) { setAntigravityField("strictReadOnly", e.target.checked); },
							}), " 判失败（默认只告警——并发会话同仓写是常用操作）",
						]), "默认不勾：有变化只告警；勾上则只读评审在有仓变化时按失败处理（不签令牌/不合并）。"),
						// ★ 修复轮 #4（第 1 轮代码评审 🟡 #4）：设置页此前没有 isolation 控件 ⇒ 手配值既看不见、
						// 保存一次还会被整体替换写盘清掉。三档语义与后端闭集一致（空串 = 未设，回落默认 copy）。
						field("只读评审怎么隔离", "isolation", h("select", {
							className: "tc-field",
							value: ag.isolation || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("isolation", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "（未设——默认 copy：隔离工作副本，结构性只读）"),
							h("option", { key: "copy", value: "copy" }, "copy（默认：真拷贝到临时副本，真实工作区零写入）"),
							h("option", { key: "none", value: "none" }, "none（真实工作区 + 强制事后判定；正文标注「只读降级」）"),
						]), "默认 copy：评审/会诊在隔离副本里以写模式跑，真实工作区从物理上不在写入路径上。none 回落旧行为——只读靠 strictReadOnly 事后判定，且返回正文会标注「只读降级」。"),
						field("读不读项目规则", "agentsMdPolicy", h("select", {
							className: "tc-field",
							value: ag.agentsMdPolicy || "",
							disabled: busy,
							onChange: function (e) { setAntigravityField("agentsMdPolicy", e.target.value); },
						}, [
							h("option", { key: "", value: "" }, "（未设——默认 disable：不自动读 AGENTS.md/GEMINI.md/CLAUDE.md）"),
							h("option", { key: "disable", value: "disable" }, "disable（干净根 + repo 链接；零拷贝）"),
							h("option", { key: "respect", value: "respect" }, "respect（cwd = 项目根，自动读项目规则）"),
						]), "默认 disable：项目规则优先于用户指令（实测），故默认不加载。"),
					]),
					h("div", { className: "tc-row" }, [
						h("button", {
							className: "tc-btn ghost", type: "button", disabled: busy || antigravityLoading,
							onClick: function () {
								loadAntigravityModels(true, (draft.antigravityCli && draft.antigravityCli.executable) || "").then(function (d) {
									if (d && d.ok === true) setMsg({ kind: "ok", text: "antigravity 模型目录已刷新：" + d.models.length + " 个模型（来源 " + d.source + "）" });
									else setMsg({ kind: "error", text: "antigravity 模型目录刷新失败：" + ((d && (d.error || d.code)) || "未知错误") + "——下拉已降级手输" });
								});
							},
						}, antigravityLoading ? "刷新中…" : "刷新模型目录"),
					]),
				]);
			}

			function setAntigravityField(field, value) {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.antigravityDirty = true;
					if (!next.antigravityCli) next.antigravityCli = {};
					next.antigravityCli[field] = value;
					return next;
				});
				setErrors([]);
				touchDuringBusy(["antigravityCli." + field]);
			}

			function setCodexField(field, value) {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.codexDirty = true;
					if (!next.codexCli) next.codexCli = {};
					next.codexCli[field] = value;
					return next;
				});
				setErrors([]);
				touchDuringBusy(["codexCli." + field]); // UI-3（R4/D-12）：busy 窗口内的编辑记触碰
			}
			function removePoolRow(i) {
				setDraft(function (d) {
					var next = JSON.parse(JSON.stringify(d));
					next.poolDirty = true;
					next.consultModels = (next.consultModels || []).filter(function (_, idx) { return idx !== i; });
					return next;
				});
				setErrors([]);
				touchDuringBusy(["consultModels"]); // 结构性变更：整池保留
			}

			function engCard() {
				var effSrcMax = fieldSource(base, user, ["engCoderMaxTokens"]);
				var effSrcEff = fieldSource(base, user, ["engCoderEffort"]);
				var effMax = view.effective.engCoderMaxTokens;
				var effEff = view.effective.engCoderEffort;
				// UI-1（R1）：engCoderEffort 下拉目录化——eng_coder 后端随 codexCli.engCoderRunner 联动：
				// codex-cli 后端 → 目标模型 = codexCli.model（codex models catalog 档位联动）；
				// dsh 后端 → 目标模型 = 父代理路由（设置页不可知）→ dsh 目录档位并集（运行时 L1 兜底）。
				var engCodexRunner = !!(draft.codexCli && (draft.codexCli.engCoderRunner === "codex-cli" || draft.codexCli.engCoderRunner === "antigravity-cli"));
				var engAntigravity = !!(draft.codexCli && draft.codexCli.engCoderRunner === "antigravity-cli");
				var engEffortControl = engCodexRunner
					? h(CodexEffortInput, {
						catalog: engAntigravity ? antigravityModels : codexModels, model: engAntigravity ? ((draft.antigravityCli && draft.antigravityCli.model) || "") : ((draft.codexCli && draft.codexCli.model) || ""),
						value: draft.engCoderEffort, disabled: busy,
						onChange: function (v) { setField(["engCoderEffort"], v); },
					})
					: h(EffortInput, {
						catalog: catalog, value: draft.engCoderEffort, disabled: busy,
						onChange: function (v) { setField(["engCoderEffort"], v); },
					});
				return h("div", { className: "tc-card", key: "eng" }, [
					h("h4", { className: "tc-sec-title" }, "eng_coder 子代理"),
					h("div", { className: "tc-help" }, "实现子代理的输出预算与推理档。当前生效：一次最多输出 " + (effMax === undefined ? "65536（默认）" : effMax) + "（" + effSrcMax + "） · 想得多细 " + (effEff || "low（默认）") + "（" + effSrcEff + "）"),
					h("div", { className: "tc-help" }, engCodexRunner
						? "后端 codex-cli：档位取 codex 模型目录（随 Codex 通道的默认模型联动）。"
						: "后端 dsh：档位取本机 dsh 模型目录并集（实际目标模型 = 父代理路由，保存后由运行时按模型校验 / 回落）。"),
					h("div", { className: "tc-grid" }, [
						field("一次最多输出多少", "engCoderMaxTokens", h("input", {
							className: "tc-field", type: "number", min: 1, step: 1024,
							placeholder: "默认 65536",
							value: draft.engCoderMaxTokens,
							disabled: busy,
							onChange: function (e) { setField(["engCoderMaxTokens"], e.target.value); },
						}), "调小会把预算留给正文，但复杂改动可能被截断。"),
						field("想得多细", "engCoderEffort", engEffortControl, "写代码建议保持 high。"),
					]),
				]);
			}

			// —— 批36-补4（§19.5 / §19.9）：原「会诊看门狗 / design token 有效期」一张卡**拆成两张** ——
			//   `consultTimeoutMs` 归会诊 tab（T-25 的上限提示住在这里）；`engTokenTtlMs` 归高级 tab。
			//   不拆就无法把两个不同 tab 的字段正确归位（设计档 §19.9 明写）。

			/** 会诊 tab：看门狗（单个模型的超时上限；T-25 断言本函数的数字输入 + 单位下拉 + 上限提示）。 */
			function consultWatchdogCard() {
				return h("div", { className: "tc-card", key: "consultwd" }, [
					h("h4", { className: "tc-sec-title" }, "看门狗"),
					h("div", { className: "tc-grid" }, [
						field("会诊看门狗", "consultTimeoutMs", h(TimeField, {
							value: draft.consultTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setField(["consultTimeoutMs"], e.target.value); },
						}), "上限 60 分钟（1 小时），超了会被拒；到点强制交付已有回答（只影响该模型，不终止整轮）。"),
					]),
					h("div", { className: "tc-baseline" }, "当前生效："
						+ (effConsultTo === undefined ? "以 base 配置为准" : formatDuration(effConsultTo)) + "（" + consultToSource + "）"),
				]);
			}

			/** 高级 tab：设计令牌有效期（§19.5「评审通过后给实现用的授权凭证，过期要重评」）。 */
			function engTokenTtlCard() {
				return h("div", { className: "tc-card", key: "engttl" }, [
					h("h4", { className: "tc-sec-title" }, "设计令牌"),
					h("div", { className: "tc-grid" }, [
						field("设计令牌有效期", "engTokenTtlMs", h(TimeField, {
							value: draft.engTokenTtlMs, units: TIME_UNITS_MHD, disabled: busy,
							onChange: function (e) { setField(["engTokenTtlMs"], e.target.value); },
						}), "评审通过后给实现用的授权凭证，过期要重评。最长 30 天，超了会被拒。"),
					]),
					h("div", { className: "tc-help" }, "过期后 eng_coder 会拒绝该 token，但有两条出路（D-30 / FR-T5）：设计文档集自评审通过起未变更（路径 + 内容指纹一致）时自动续期——同一 uuid 顺延有效期并回传新令牌串，无需重跑评审；只有文档集已变更、或该次评审未绑定文档集 / 记录来自旧版本插件时才需要重新发起设计评审。设得过短会提高续期与重评频率。"),
					h("div", { className: "tc-baseline" }, "当前生效："
						+ (effEngTtl === undefined ? "以 base 配置为准" : formatDuration(effEngTtl)) + "（" + engTtlSource + "）"),
				]);
			}

			// —————————— 批 36-补2（设计档 docs/2026-10-16-task-ledger-design.md §十七）：个人任务台账 ——————————
			// 三个键各一个控件，**逐条对齐 §17.4**：
			//   · `mode`  ⇒ 下拉（standalone / off）——合法值是闭集两元素，自由文本只会制造非法态；
			//   · `docPaths` ⇒ 多行文本域，**一行一个路径**（行序即数组序；split/join 双向无损）；
			//   · `copyTemplate` ⇒ 文本域（高 3 行）+ **实时字数 / 上限**提示。
			// 数据面：读 = `view.base/user/effective` 三栏口径（user 面可编辑、effective 面实际生效）；
			// 写 = 既有 `PUT /config`（不新增第二个写盘点）；恢复默认 = 既有 `DELETE /config`（整节恢复）。
			// 空态（§17.4）：`user.ledger` 不存在 ⇒ 控件显示**默认值**，并标注「未在 user 配置中显式设置」。
			function ledgerCard() {
				var lg = (draft && draft.ledger) || ledgerToDraft(null);
				var effLg = view.effective && view.effective.ledger && typeof view.effective.ledger === "object"
					? view.effective.ledger
					: {};
				var userHasLedger = hasPath(user, ["ledger"]);
				var lgSource = userHasLedger ? ("来源 " + fieldSource(base, user, ["ledger"])) : "未在 user 配置中显式设置 ⇒ 当前用内置默认";
				var tpl = typeof lg.copyTemplate === "string" ? lg.copyTemplate : "";
				var pathsArr = textToDocPaths(typeof lg.docPathsText === "string" ? lg.docPathsText : "");
				var effMode = typeof effLg.mode === "string" ? effLg.mode : LEDGER_DEFAULT_MODE;
				var effPaths = dedupePaths(Array.isArray(effLg.docPaths) ? effLg.docPaths : []); // 批 44 修复轮2（交付评审 #1）：去重口径 —— 与下方「已填 N / 8」同一口径，同屏两个数字不再打架
				var effTpl = typeof effLg.copyTemplate === "string" && effLg.copyTemplate.trim() !== ""
					? effLg.copyTemplate
					: LEDGER_DEFAULT_COPY_TEMPLATE;
				var tplOver = tpl.length > LEDGER_COPY_MAX_CHARS;
				var pathsOver = dedupePaths(pathsArr).length > LEDGER_MAX_DOC_PATHS;
				return h("div", { className: "tc-card", key: "ledger" }, [
					h("h4", { className: "tc-sec-title" }, "个人任务台账（ledger）"),
					h("div", { className: "tc-help" }, "任务台账的三个配置键：开关 · 结构化文档路径清单 · 复制话术模板。不改这三个键也能用——缺省即内置默认。"),
					h("div", { className: "tc-help" }, lgSource
						+ " · 当前生效（effective 面）：开不开 " + (effMode === "off" ? "关" : "开")
						+ " · 文档清单 " + effPaths.length + " 条"
						+ " · 话术 " + effTpl.length + " 字"),
					h("div", { className: "tc-grid" }, [
						field("开不开", "ledger.mode", h("select", {
							className: "tc-field",
							value: lg.mode,
							disabled: busy,
							onChange: function (e) { setLedgerField("mode", e.target.value); },
						}, LEDGER_MODE_OPTIONS.map(function (v) {
							return h("option", { key: v, value: v }, LEDGER_MODE_LABEL[v] || v);
						})), "关掉后看板消失，但「防漂移状态」照常显示。"),
						field("问任务时开头加什么话", "ledger.copyTemplate", h("textarea", {
							className: "tc-field tc-cmd",
							rows: 3,
							placeholder: "默认即「" + LEDGER_DEFAULT_COPY_TEMPLATE + "」",
							value: lg.copyTemplate,
							disabled: busy,
							onChange: function (e) { setLedgerField("copyTemplate", e.target.value); },
						}), "点「问这一项」会把这句 + 任务内容一起复制好。上限 500 字。"),
					]),
					h("div", { className: "tc-help" }, "话术模板字数：" + tpl.length + " / " + LEDGER_COPY_MAX_CHARS
						+ (tplOver ? "（已超上限——保存会被后端拒绝）" : "")
						+ " · 模板就是「问这一项」复制出来那句话的开头，后面会自动接上「要问的这一项 / 当前状态 / 怎么算完成」"),
					field("要盯住的文档", "ledger.docPaths", h("textarea", {
						className: "tc-field tc-cmd",
						rows: 4,
						placeholder: "一行一个路径（相对工作区根）；留空 = 不看板渲染文档勾选态",
						value: lg.docPathsText,
						disabled: busy,
						onChange: function (e) { setLedgerField("docPathsText", e.target.value); },
					}), "一行一个。看板会把它们的验收表读成「核验进度」。最多 8 条。"),
					h("div", { className: "tc-help" }, "已填 " + dedupePaths(pathsArr).length + " / " + LEDGER_MAX_DOC_PATHS
						+ (pathsOver ? "（已超上限——保存会被后端拒绝）" : "")
						+ " 条 · 行序即清单顺序；空行自动忽略"),
					h("div", { className: "tc-help" }, "恢复默认：用页面底部的「恢复默认（删除自定义配置）」——它与本页其它键共用一条整节恢复通道（不新增单键重置）。"),
				]);
			}

			var effIpg = view.effective.advisor;
			var ipgValue = effIpg && typeof effIpg.includeProjectGuide === "boolean" ? effIpg.includeProjectGuide : false;
			var ipgSource = fieldSource(base, user, ["advisor", "includeProjectGuide"]);
			var effMaxOut = effIpg && typeof effIpg.maxOutputTokens === "number" ? effIpg.maxOutputTokens : undefined;
			var maxOutSource = fieldSource(base, user, ["advisor", "maxOutputTokens"]);
			// 批 5（FR-CB5）：上下文窗口当前生效回显 = **仅配置层**（复用 fieldSource；不显示
			// runtime/fallback——那是评审时才知道的运行时事实，设置页进程取不到，故不新增 GET 载荷）
			var effCtxWin = effIpg && typeof effIpg.contextTokens === "number" ? effIpg.contextTokens : undefined;
			var ctxWinSource = fieldSource(base, user, ["advisor", "contextTokens"]);
			// 批 7（D-P4）· 批 13（R-6）：三个声明键的当前生效回显（仅配置层，复用 fieldSource；U2 来源标注）
			var effStdDoc = effIpg && typeof effIpg.standardsDoc === "string" ? effIpg.standardsDoc : undefined;
			var stdDocSource = fieldSource(base, user, ["advisor", "standardsDoc"]);
			var effMapDoc = effIpg && typeof effIpg.documentMapDoc === "string" ? effIpg.documentMapDoc : undefined;
			var mapDocSource = fieldSource(base, user, ["advisor", "documentMapDoc"]);
			var effCritDoc = effIpg && typeof effIpg.criteriaDoc === "string" ? effIpg.criteriaDoc : undefined;
			var critDocSource = fieldSource(base, user, ["advisor", "criteriaDoc"]);
			// UI-5（R5 §7.2 / D-27）：dsh 后台任务挂死兜底截止——当前生效 + 来源标注（U2）
			var effDshBg = view.effective.dshBackgroundTimeoutMs;
			var dshBgSource = fieldSource(base, user, ["dshBackgroundTimeoutMs"]);
			// D-29：会诊看门狗 / design token 有效期（两键此前只在 entry base 可改）
			var effConsultTo = view.effective.consultTimeoutMs;
			var consultToSource = fieldSource(base, user, ["consultTimeoutMs"]);
			var effEngTtl = view.effective.engTokenTtlMs;
			var engTtlSource = fieldSource(base, user, ["engTokenTtlMs"]);

			// —— 批36-补4（§19.3）：4 个 tab 的内容。源码顺序 = 面板内从上到下 ——
			// ★ 为什么拆成 advancedTop / advancedRest 并在中间定义 consultTab：
			//   `test/path-kind.test.mjs` 的 T-PK13 用「projectdocs 卡片 → consultPoolCard()」的
			//   源码切片界定「一张卡片三个文本框」；保持这两个锚点相邻（中间只有 projectdocs
			//   自己的三个输入框），那条既有腿零改动即继续成立。
			var advancedTop = [
				h("div", { className: "tc-card", key: "ipg" }, [
					h("h4", { className: "tc-sec-title" }, "评审记忆"),
					h("label", { className: "tc-switchline" }, [
						h("input", {
							type: "checkbox",
							checked: !!(draft.advisor && draft.advisor.includeProjectGuide),
							disabled: busy,
							onChange: function (e) { setField(["advisor", "includeProjectGuide"], e.target.checked); },
						}),
						h("span", { className: "tc-fieldhead" }, [
							h("span", { className: "tc-fieldname" }, "评审时读不读项目记忆"),
							h("span", { className: "tc-fk" }, "includeProjectGuide"),
						]),
					]),
					h("div", { className: "tc-help" }, "打开后评审会参考 AGENTS.md 里的项目约定；默认关闭，只认你显式给的文档。当前生效："
						+ ipgValue + "（来源 " + ipgSource + "）"),
				]),
				h("div", { className: "tc-card", key: "maxout" }, [
					h("h4", { className: "tc-sec-title" }, "评审输出预算"),
					h("div", { className: "tc-grid" }, [
						field("评审最多输出多少", "maxOutputTokens", h("input", {
							className: "tc-field", type: "number", min: MAX_OUTPUT_TOKENS_MIN, max: MAX_OUTPUT_TOKENS_MAX, step: 1024,
							placeholder: "默认 16384",
							value: draft.advisor.maxOutputTokens,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "maxOutputTokens"], e.target.value); },
						}), "推理型模型 high / max 档会先烧推理再出正文——预算不足时评审会以空响应收场。"),
					]),
					h("div", { className: "tc-help" }, "当前生效："
						+ (effMaxOut === undefined ? "16384（默认）" : effMaxOut) + "（" + maxOutSource + "）· 合法区间 " + MAX_OUTPUT_TOKENS_MIN + "~" + MAX_OUTPUT_TOKENS_MAX + "。"),
				]),
				h("div", { className: "tc-card", key: "ctxwin" }, [
					h("h4", { className: "tc-sec-title" }, "评审上下文窗口（contextTokens）"),
					h("div", { className: "tc-grid" }, [
						field("模型窗口有多大", "contextTokens", h("input", {
							className: "tc-field", type: "number", min: CONTEXT_TOKENS_MIN, max: CONTEXT_TOKENS_MAX, step: 1024,
							placeholder: "留空 = 评审时自动跟随模型",
							value: draft.advisor.contextTokens,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "contextTokens"], e.target.value); },
						}), "照抄模型规格页上的窗口大小；留空 = 评审时自动跟随模型。"),
					]),
					h("div", { className: "tc-hint" }, "口径 = 模型窗口（照抄模型规格页，不是判死线）：评审的压缩触发与判死线由它按 0.8／0.8 派生。"
						+ "留空 = 评审时自动跟随（运行时解析该路由的适配器窗口；不可得则保守兜底 131072，并在评审尾部注明原因）。"
						+ "合法区间 " + CONTEXT_TOKENS_MIN + "~" + CONTEXT_TOKENS_MAX + "。"
						+ "注意：若把上面的 maxOutputTokens 调得很大而本键窗口较小，20% 头寸可能盖不住输出预算——此时放宽本键或调低输出预算。"
						+ "当前生效（配置层）：" + (effCtxWin === undefined ? "未设置" : effCtxWin) + "（来源 " + ctxWinSource + "）。"),
				]),
				// 批 7（D-P4/D-P8/J8/J11）· 批 13（R-6）：三个「项目文档」声明键——一张卡片三个文本框。
				// 键 = advisor.standardsDoc（项目标准文档）· advisor.documentMapDoc（文档地图）·
				// advisor.criteriaDoc（code 评审的判据正文）。
				// 三者都是字符串文档路径（相对会话 cwd；无合法区间 ⇒ 无 min/max，D-P15）。
				// 撤销语义（AC-P12c / 锚 B11；批 58 翻案 AG-36）：清空文本框 = 发送 null（= 删除该 user 键）
				// （见 draftToPayload）；空串现在会被服务端 400，「空字段不发送」则会把用户锁死在已声明态。
				// 注：本切片落在既有 T-CB9 的静态锁范围内（该锁断言渲染串零 markdown 强调泄漏）。
				h("div", { className: "tc-card", key: "projectdocs" }, [
					h("h4", { className: "tc-sec-title" }, "项目文档声明"),
					h("div", { className: "tc-hint" }, "这三个键把「评审按什么判」交给项目自己声明（不再写死任何文件名，故插件可移植）。留空/清空 = 未声明：注入器走显式降级句（不是静默跳过）。路径必须是文档文件（服务端用与写门禁同一个判据 isDocPath 预检）；是否可读在评审时判——声明了却读不到会响亮点名该配置键。"),
					h("div", { className: "tc-grid" }, [
						field("项目标准文档", "advisor.standardsDoc", h("input", {
							className: "tc-field", type: "text",
							placeholder: "path/to/standards.md（相对会话 cwd；清空=撤销声明）",
							value: draft.advisor.standardsDoc,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "standardsDoc"], e.target.value); },
						}), "设计评审的「标准符合性」维度据它评判；两个评审面 round1 都注入。"),
						field("文档地图", "advisor.documentMapDoc", h("input", {
							className: "tc-field", type: "text",
							placeholder: "path/to/doc-map.md（相对会话 cwd；清空=撤销声明）",
							value: draft.advisor.documentMapDoc,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "documentMapDoc"], e.target.value); },
						}), "设计评审的「文档归属」维度据它评判；只在设计评审 round1 注入。"),
						field("代码评审判据文档", "advisor.criteriaDoc", h("input", {
							className: "tc-field", type: "text",
							placeholder: "path/to/criteria.md（相对会话 cwd；清空=撤销声明）",
							value: draft.advisor.criteriaDoc,
							disabled: busy,
							onChange: function (e) { setField(["advisor", "criteriaDoc"], e.target.value); },
						}), "代码评审的判据正文；未声明时走遗留链（探 .thincoder/advisor.md → 内置五条判据）。"),
					]),
					h("div", { className: "tc-hint" }, "standardsDoc = 项目标准文档（设计评审的「标准符合性」维度据它评判；两个评审面 round1 都注入，与工程模式开关无关）。当前生效（配置层）："
						+ (effStdDoc === undefined ? "未声明" : effStdDoc) + "（来源 " + stdDocSource + "）。"),
					h("div", { className: "tc-hint" }, "documentMapDoc = 文档地图（设计评审的「文档归属」维度据它评判；只在设计评审 round1 注入，代码评审无此段）。当前生效（配置层）："
						+ (effMapDoc === undefined ? "未声明" : effMapDoc) + "（来源 " + mapDocSource + "）。"),
					h("div", { className: "tc-hint" }, "criteriaDoc = 判据正文（代码评审 round1 的「Review Criteria」段、设计评审 round1 的「Review Criteria (project)」段都用它）。未声明时：代码面走遗留链（探 .thincoder/advisor.md → 内置五条判据），设计面用设计向缺省判据（legacy 不参与）。当前生效（配置层）："
						+ (effCritDoc === undefined ? "未声明" : effCritDoc) + "（来源 " + critDocSource + "）。"),
				]),
			];
			var consultTab = [
				consultPoolCard(),
				consultWatchdogCard(),
			];
			var advancedRest = [
				codexCliCard(),
				antigravityCliCard(),
				engCard(),
				h("div", { className: "tc-card", key: "dshbg" }, [
					h("h4", { className: "tc-sec-title" }, "后台任务"),
					h("div", { className: "tc-grid" }, [
						field("后台任务超时", "dshBackgroundTimeoutMs", h(TimeField, {
							value: draft.dshBackgroundTimeoutMs, units: TIME_UNITS_SMH, disabled: busy,
							onChange: function (e) { setField(["dshBackgroundTimeoutMs"], e.target.value); },
						}), "作业跑太久会被判定挂死。上限 1 小时（60 分钟），超了会被拒。"),
					]),
					h("div", { className: "tc-help" }, "覆盖三条后台 dsh 路径：advisor 评审预算超 codexCli.budgetCapMs 自动派发的 job、escalate / eng_coder 传 background=true 派发的 job。到点 abort（子代理 abort / llm 流 abort）+ 超时信封（partial 保留），防挂起导致 job 永悬。"),
					h("div", { className: "tc-baseline" }, "当前生效："
						+ (effDshBg === undefined ? formatDuration(1800000) + "（默认）" : formatDuration(effDshBg)) + "（" + dshBgSource + "）"),
				]),
				engTokenTtlCard(),
			];
			var commonTab = [
				h(SessionCard, {
					key: "session",
					sessionId: currentSessionId, summary: summary, busy: busy,
					onApply: applySession, onReset: resetSession,
					onRefresh: function () { refreshSession(currentSessionId); },
				}),
				groupCard("round1"),
				groupCard("convergence"),
			];
			var ledgerTab = [ledgerCard()];
			var tabBodies = {
				common: commonTab,
				consult: consultTab,
				ledger: ledgerTab,
				advanced: advancedTop.concat(advancedRest),
			};
			var activeBody = tabBodies[activeTab] || commonTab;

			// —— 底部生效值汇总（§19.6：一条；tabular-nums）——
			var effRound1 = view.effective.advisor && view.effective.advisor.round1 ? view.effective.advisor.round1 : {};
			var effectiveLine = "现在实际生效："
				+ (effRound1.provider || "跟随当前会话") + " · "
				+ (effRound1.model || "跟随当前会话") + " · "
				+ (effRound1.effort || "默认档") + " · "
				+ (effRound1.timeoutMs === undefined ? "默认超时" : formatDuration(effRound1.timeoutMs));

			return h("div", { className: "tc-page" }, [
				h("h3", { className: "tc-heading" }, "Thincoder 全局配置"),
				h("div", { className: "tc-help" }, "这里改的是评审 / 会诊 / 任务台账的全局默认值。留空 = 跟随当前会话或内置默认；保存后立即生效，不用重启。"),
				msg ? h("div", { className: "tc-msg " + msg.kind }, msg.text) : null,
				errors.length > 0
					? h("div", { className: "tc-errors" }, errors.map(function (e, i) {
						return h("div", { key: i, className: "tc-errline" }, "✕ " + e);
					}))
					: null,
				// §19.3：真 button[role=tab]（不是折叠区）；首屏 = 常用。
				h(SettingsTabs, { tabs: SETTINGS_TABS, active: activeTab, onSelect: setActiveTab }),
				h("div", {
					className: "tc-panel", role: "tabpanel",
					id: "tc-panel-" + activeTab,
					"aria-labelledby": "tc-tab-" + activeTab,
				}, activeBody),
				h("div", { className: "tc-effective" }, effectiveLine),
				h("div", { className: "tc-actions" }, [
					h("button", {
						className: "tc-btn primary", type: "button", disabled: busy,
						onClick: saveGlobal,
					}, "保存全局默认"),
					h("button", {
						className: "tc-btn ghost danger", type: "button", disabled: busy,
						onClick: restoreGlobal,
					}, "恢复默认（删除自定义配置）"),
				]),
			]);
		}

		//#endregion

		//#region apply / 注册（settings.section slot；样式一次性注入并在 dispose 时移除）

		var STYLE_ID = "thincoder-suite-settings-style";
		// 样式对齐宿主设置面板（v0.5）：全部使用宿主语义 token（--dsw-alias-*，主题随动）；
		// 正文 ≥13px、提示 ≥12px（UX 审查）。
		// ★ 批36-补3（设计档 §十八 ②）：卡片面自本批起是**毛玻璃**（半透明 + 模糊），不再是
		//   不透明表面 bg-layer-1 —— 保住用户的壁纸皮肤（那是他的选择，不是缺陷）。
		var STYLE_CSS = [
			// 批36-补3（§十八 ②）：毛玻璃的**唯一变量源**（面板与设置页共用）。
			// ★★ 底色**必须**用 color-mix 从主题基底色派生，**绝不硬编码白/黑**：
			//    `--dsw-alias-bg-base` 在深色主题下是深色，写死 #ffffff 会变成一块刺眼的白板。
			// ★ 62% 的不透明度是刻意的：既保住壁纸，又让文字比「全透明」清楚（可接受降级）。
			".tc-page,.tc-tasks{--tc-glass-bg:color-mix(in srgb, var(--dsw-alias-bg-base, #ffffff) 62%, transparent);--tc-glass-brd:color-mix(in srgb, var(--dsw-alias-label-primary, #111111) 14%, transparent);--tc-glass-blur:blur(14px) saturate(1.08)}",
			".tc-stack{display:flex;flex-direction:column;gap:10px}",
".tc-page{display:flex;flex-direction:column;gap:12px;max-width:820px;padding:2px 0 20px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary)}",
			// §19.6 三级字号：标题 17/700 · 节标题 12.5/700 · 正文与控件 12 · 说明 11
			".tc-heading{margin:0;font-size:17px;font-weight:700;color:var(--dsw-alias-label-primary)}",
			".tc-card{background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:9px;backdrop-filter:var(--tc-glass-blur)}",
			".tc-card-title{font-weight:600;font-size:13.5px;display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-primary)}",
			".tc-badge{font-size:11px;font-weight:400;padding:1px 8px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}",
			".tc-badge.on{background:transparent;border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}",
			".tc-hint{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:1.6}",
			// §19.4 说明层：11px / muted / 行高 1.6（说明它影响什么）
			".tc-help{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:1.6}",
			".tc-baseline{font-size:11px;color:var(--dsw-alias-label-secondary);background:transparent;border-left:2px solid var(--dsw-alias-border-l2);border-radius:0;padding:2px 0 2px 9px}",
			".tc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:13px 14px}",
			".tc-fieldbox{display:flex;flex-direction:column;gap:4px;min-width:0}",
			// §19.4 三层：主标签 12/600 前景 · 技术键 9.5/400 muted · 说明 11 muted
			".tc-fieldhead{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}",
			".tc-fieldname{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}",
			".tc-fk{font-size:9.5px;font-weight:400;color:var(--dsw-alias-label-caption);font-family:ui-monospace,monospace}",
			".tc-field{box-sizing:border-box;width:100%;min-width:0;font:inherit;font-size:12px;padding:6px 9px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary)}",
			".tc-field:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}",
			".tc-field.narrow{width:auto;min-width:110px}",
			// 警示描边（§19.5 目录降级；腿 T-26a）
			".tc-field.tc-warn{border-color:var(--dsw-alias-state-error-primary)}",
			".tc-warn-help{color:var(--dsw-alias-state-error-primary)}",
			// §19.6：下拉 appearance:none + 自绘箭头（两个 5×5 线性渐变拼三角）
			"select.tc-field{appearance:none;-webkit-appearance:none;padding-right:26px;background-image:linear-gradient(45deg,transparent 50%,var(--dsw-alias-label-secondary) 50%),linear-gradient(135deg,var(--dsw-alias-label-secondary) 50%,transparent 50%);background-position:calc(100% - 14px) calc(50% - 1px),calc(100% - 9px) calc(50% - 1px);background-size:5px 5px,5px 5px;background-repeat:no-repeat}",
			// §19.5 / T-25：时间字段两段式（数字输入 + 单位下拉）
			".tc-time{display:flex;gap:6px;align-items:center;min-width:0}",
			".tc-time-num{flex:1 1 auto;width:auto;min-width:0}",
			".tc-time-unit{flex:0 0 92px;width:92px}",
			// §19.3 / T-24：4 tab 按钮条；§19.6：一张整体面板 + 内部细分隔线（不再每块套卡片）
			".tc-tabs{display:flex;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l1);padding:0 2px}",
			".tc-tab{font:inherit;font-size:12.5px;padding:7px 14px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;margin-bottom:-1px;border-radius:8px 8px 0 0}",
			".tc-tab:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}",
			".tc-tab.active{color:var(--dsw-alias-label-primary);font-weight:600;border-bottom-color:var(--dsw-alias-brand-primary)}",
			".tc-panel{background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:12px;padding:16px;backdrop-filter:var(--tc-glass-blur);display:flex;flex-direction:column}",
			// 面板内的节：不再各自套卡片——扁平、靠 1px 分隔线分节（§19.6）
			".tc-panel .tc-card{background:transparent;border:0;border-radius:0;padding:0;backdrop-filter:none;gap:13px}",
			".tc-panel>.tc-card+.tc-card{border-top:1px solid var(--dsw-alias-border-l1);padding-top:14px;margin-top:14px}",
			".tc-sec-title{margin:0;font-size:12.5px;font-weight:700;color:var(--dsw-alias-label-primary)}",
			// 底部生效值汇总（§19.6）
			".tc-effective{font-variant-numeric:tabular-nums;font-size:11.5px;color:var(--dsw-alias-label-secondary);border-top:1px dashed var(--dsw-alias-border-l1);padding-top:9px}",
			".tc-identified{font-size:12px;color:var(--dsw-alias-state-success-primary)}",
			".tc-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}",
			".tc-row.pool{display:grid;grid-template-columns:1fr 1fr 150px 58px;gap:6px;align-items:center}",
			".tc-colhead{display:grid;grid-template-columns:1fr 1fr 150px 58px;gap:6px;font-size:11px;color:var(--dsw-alias-label-caption);padding:0 2px}",
			".tc-cmd{font-family:ui-monospace,monospace;font-size:11.5px;resize:vertical;color:var(--dsw-alias-label-primary)}",
			".tc-summary{margin:0;white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:11.5px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:7px 10px;max-height:150px;overflow:auto;color:var(--dsw-alias-label-secondary)}",
			".tc-btn{font:inherit;font-size:12.5px;padding:5px 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer}",
			".tc-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}",
			".tc-btn.primary{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}",
			".tc-btn.primary:hover{background:var(--dsw-alias-button-primary-hover)}",
			".tc-btn.danger{color:var(--dsw-alias-state-error-primary);border-color:transparent}",
			".tc-btn.danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger)}",
			".tc-btn:disabled{opacity:.5;cursor:not-allowed}",
			".tc-btn:disabled:hover{background:transparent}",
			".tc-field:disabled{opacity:.55;cursor:not-allowed}",
			".tc-switchline{display:flex;gap:9px;align-items:center;cursor:pointer}",
			".tc-msg{padding:7px 11px;border-radius:8px;font-size:12.5px;white-space:pre-wrap}",
			".tc-msg.ok{background:transparent;border:1px solid var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}",
			".tc-msg.error{background:transparent;border:1px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}",
			".tc-msg.info{background:transparent;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}",
			".tc-errors{background:transparent;border:1px solid var(--dsw-alias-state-error-primary);border-radius:8px;padding:7px 11px;font-size:12.5px;color:var(--dsw-alias-state-error-primary)}",
			".tc-errline{margin:1px 0}",
			".tc-actions{display:flex;gap:9px}",
			// 批 36：任务台账看板（只读面）——沿用本档既有变量与半径，不引入新依赖
			// ★ 2026-10-17 视觉修复（父会话用 Win32 截图实证）：面板**没有底色** ⇒ 壁纸直接透过文字，
			//   折叠时整个正文区就是一块空壁纸（用户说的"样式不太对"主要来源）。
			//   better-sidebar 的 tab 容器本身不画底 ⇒ 由内容自画；变量用同档在用的 bg-base。
			// ★ 2026-10-17 视觉修复 v2（父会话 Win32 截图 + 读 better-sidebar 自身 CSS 取证）：
			//   v1 写的 `min-height:100%` 在 **flex 父容器**里会塌成内容高度 ⇒ 只有文字那条有底色，
			//   下面仍是壁纸（用户实测「切了 tab 还是不行」）。正确形态看 better-sidebar 自己的面板：
			//     .nArs4W_pane{background:var(--dsw-alias-bg-base); flex:1; min-height:0; ...}
			//     .bdiHEa_root{background:var(--dsw-alias-bg-base); height:100%; min-height:0; ...}
			//   ⇒ `flex:1 1 auto` + `height:100%` + `min-height:0`（批38 起根容器**不自己滚**，
			//      滚动交给下面的 `.tc-tasks-scroll` —— 设计档 §21.2 FR-1）。
			// 批38（设计档 §21.2 FR-1）：根容器**撑满面板但自己不滚** —— 滚动交给 `.tc-tasks-scroll`。
			//   ★ `min-height:0` 必须与 `flex:1 1 auto` 同时在场：弹性子项默认 `min-height:auto`，
			//     内容撑高后**滚不动**（用户实测「任务超过 4 个就看不到下面的」）。
			".tc-tasks{display:flex;flex-direction:column;gap:8px;padding:10px;font-size:12.5px;color:var(--dsw-alias-label-primary);flex:1 1 auto;height:100%;min-height:0;box-sizing:border-box}",
			// 顶栏固定（不随内容滚走）：摘要 + 全部展开 / 全部收起 / 刷新 / 收起面板
			".tc-tasks-head{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;flex:0 0 auto}",
			// ★ FR-1 的内容区：唯一滚动容器 + **常显细滚动条**。深色主题走 light-dark()，不许硬编码。
			//   滚动条宽 9px、thumb `border:2px solid transparent` + `background-clip:padding-box` ⇒ 视觉 5px 圆角条。
			".tc-tasks-legendwrap{padding:8px 10px 2px}",
".tc-tasks-scroll{display:flex;flex-direction:column;gap:10px;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;scrollbar-color:light-dark(rgba(0,0,0,.28),rgba(255,255,255,.3)) transparent;padding-right:2px}",
			".tc-tasks-scroll::-webkit-scrollbar{width:9px}",
			".tc-tasks-scroll::-webkit-scrollbar-track{background:transparent}",
			".tc-tasks-scroll::-webkit-scrollbar-thumb{border-radius:999px;border:2px solid transparent;background-clip:padding-box;background-color:light-dark(rgba(0,0,0,.26),rgba(255,255,255,.28))}",
			".tc-tasks-scroll::-webkit-scrollbar-thumb:hover{background-color:light-dark(rgba(0,0,0,.42),rgba(255,255,255,.45))}",
			// ★ 2026-10-17 缺陷修复：原为 `break-all` ⇒ Windows 长路径会在词中断字（用户实测 `tasks.j n`）；
			//   改成按词断，并在组件层把路径缩短成末两段（全文进 title）。
			".tc-tasks-meta{font-size:11.5px;color:var(--dsw-alias-label-caption);word-break:break-word;font-family:ui-monospace,monospace}",
			// ★ 长文本（目标 / 判据可达数百字）**只显示 2 行**，全文在 title 里
			".tc-tasks-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;text-overflow:ellipsis}",
			// 批36-补3（§十八 ②）：卡片级元素套毛玻璃（概览 / 分区 / 防漂移区）；**行不套模糊**（性能）。
			".tc-tasks-drift{background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;padding:7px 10px;display:flex;flex-direction:column;gap:3px;backdrop-filter:var(--tc-glass-blur)}",
			".tc-tasks-drift-summary{display:flex;align-items:center;gap:8px;min-width:0}",
			".tc-tasks-drift-summary-text{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11.5px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-drift-toggle{flex:0 0 auto;padding:2px 9px;font-size:11.5px}",
			".tc-tasks-drift-body{display:flex;flex-direction:column;gap:3px}",
			".tc-tasks-kv{font-size:11.5px;color:var(--dsw-alias-label-secondary);word-break:break-word}",
			// 2026-12-16 v2.1：紧凑总览（scope 切换 + 五态计数/分段进度条）取代旧大环图主视觉。
			".tc-tasks-overview{display:flex;flex-direction:column;gap:8px;background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;padding:10px 12px;backdrop-filter:var(--tc-glass-blur)}",
			".tc-tasks-counts{display:flex;gap:6px 10px;flex-wrap:wrap;align-items:center;font-size:11px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-count-item{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-variant-numeric:tabular-nums}",
			".tc-tasks-progress{display:flex;flex-direction:column;gap:4px}",
			".tc-tasks-progress-track{display:flex;width:100%;height:8px;border-radius:999px;overflow:hidden;background:color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent)}",
			".tc-tasks-progress-seg{display:block;height:100%;flex:0 0 auto}",
			".tc-tasks-progress-cap{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}",
			".tc-tasks-filters{display:flex;gap:5px;flex-wrap:wrap;align-items:center}",
			".tc-tasks-filter{padding:3px 9px;font-size:11.5px;border-radius:999px}",
			".tc-tasks-body{display:flex;flex-direction:column;gap:10px}",
			// 分区 = 卡片级（毛玻璃 + 模糊）；分区标题 12px / 正文 12.5px（§十八 ③ 两级字号）
			".tc-tasks-sec{display:flex;flex-direction:column;gap:6px;background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;padding:10px;backdrop-filter:var(--tc-glass-blur)}",
			".tc-tasks-h{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-sec-toggle{display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0;font:inherit;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);background:transparent;border:0;padding:0;cursor:pointer;text-align:left}",
			".tc-tasks-sec-toggle:hover{color:var(--dsw-alias-label-primary)}",
			// 批38（§21.2 FR-4 ③）：分区标题前的状态色条（3×11 圆角，颜色由组件按分区语义给）
			".tc-tasks-secbar{display:inline-block;flex:0 0 auto;width:3px;height:11px;border-radius:2px}",
			// 批38（§21.2 FR-4 ④）：看板顶部的**五态图例行**（五个色点 + 名字；色值与五态色板同源）
			".tc-tasks-legend5{display:flex;gap:6px 10px;flex-wrap:wrap;align-items:center;font-size:11px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-legend5-item{display:flex;align-items:center;gap:4px;white-space:nowrap}",
			".tc-tasks-legend5-dot{display:inline-block;flex:0 0 auto;width:8px;height:8px;border-radius:50%}",
			// ★ 任务行只给**半透明底**，刻意**不加** backdrop-filter（§18.5：长列表上每行一次模糊会掉帧）。
			// 批38（§21.2 FR-4 ①）：行 = **4px 状态色条** + 正文（视觉稿 viz/visualization-9ea5610b.html 的结构）。
			".tc-tasks-row{background:var(--tc-glass-bg);border:1px solid var(--tc-glass-brd);border-radius:10px;display:flex;flex-direction:row;overflow:hidden}",
			".tc-tasks-stripe{display:block;flex:0 0 auto;width:4px}",
			".tc-tasks-rowbody{display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-width:0;padding:7px 10px}",
			// 默认紧凑单行：行头是独立 button（aria-expanded），详情/动作由组件层按状态决定是否渲染。
			".tc-tasks-title{display:flex;gap:6px;align-items:center;flex-wrap:nowrap;min-width:0}",
			".tc-tasks-rowhead{display:flex;gap:6px;align-items:center;flex:1 1 auto;min-width:0;font:inherit;color:inherit;background:transparent;border:0;padding:0;cursor:pointer;text-align:left;overflow:hidden}",
			".tc-tasks-rowhead:hover .tc-tasks-name{text-decoration:underline}",
			".tc-tasks-rowhead:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;border-radius:4px}",
			".tc-tasks-name{min-width:0;flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".tc-tasks-blockreason{flex:0 1 auto;min-width:0;max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--dsw-alias-state-error-primary)}",
			".tc-tasks-claim-compact{flex:0 0 auto;padding:2px 10px;font-size:11.5px}",
			".tc-tasks-id{font-family:ui-monospace,monospace;font-size:11.5px;color:var(--dsw-alias-label-caption)}",
			// v3：v2.1 的旧实心彩色状态 pill / 优先级徽标 CSS 已随旧视图移除（设计档 §6.5：零满屏彩虹 badge）；
			//   状态改由 v3 的 .tc-status-pill/.tc-status-dot 低饱和呈现。
			// 2026-12-16 v2.1：旧大环图及其图例已按新决定移除，由分段进度条取代。
			".tc-tasks-check{font-size:11.5px;color:var(--dsw-alias-label-secondary);word-break:break-word}",
			".tc-tasks-actions{display:flex;gap:6px;flex-wrap:wrap}",
			".tc-tasks-detail{border:1px solid var(--tc-glass-brd);background:var(--tc-glass-bg);border-radius:10px;padding:6px 8px;display:flex;flex-direction:column;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-note{font-size:11.5px;color:var(--dsw-alias-label-caption)}",
			".tc-tasks-empty{font-size:12px;color:var(--dsw-alias-label-secondary)}",
			".tc-tasks-manual{display:flex;flex-direction:column;gap:6px}",

			// —— v3 工作台账：目标卡 + 三视图（后置覆盖旧 v2.1 规则；语义变量跟随宿主明暗）——
			".tc-tasks{--tc-canvas:light-dark(#f7f6f3,#141413);--tc-surface:light-dark(#ffffff,#1d1c1a);--tc-surface-weak:light-dark(#f0efeb,#262522);--tc-text:light-dark(#1c1b19,#ecebe7);--tc-muted:light-dark(#6f6b64,#a6a29a);--tc-faint:light-dark(#969188,#7d7972);--tc-border:light-dark(#e5e2dc,#34312d);--tc-accent:light-dark(#2456c7,#7aa2ff);--tc-accent-weak:light-dark(#e6edff,#24314d);--tc-success:light-dark(#2f7d55,#6fc396);--tc-warn:light-dark(#a86413,#e0a35a);--tc-danger:light-dark(#b83a3a,#e68585);color-scheme:light dark;display:flex;flex-direction:column;gap:10px;padding:12px;font-size:12.5px;line-height:1.5;color:var(--tc-text);background:var(--tc-canvas);flex:1 1 auto;height:100%;min-height:0;box-sizing:border-box}",
			".tc-tasks *{box-sizing:border-box}",
			".tc-tasks-head{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;flex:0 0 auto}",
			".tc-tasks-titlebar{display:flex;align-items:baseline;gap:8px;min-width:0}",
			".tc-tasks-brand{font-size:16px;font-weight:700;color:var(--tc-text)}",
			".tc-tasks-rev{font-size:11px;color:var(--tc-faint);font-variant-numeric:tabular-nums}",
			".tc-tasks-actions{display:flex;gap:6px;flex-wrap:wrap;align-items:center}",
			".tc-tasks-scopes{display:inline-flex;gap:2px;padding:2px;border-radius:10px;background:var(--tc-surface-weak);border:1px solid var(--tc-border)}",
			".tc-scope-btn{font:inherit;font-size:11.5px;padding:3px 9px;border-radius:8px;border:0;background:transparent;color:var(--tc-muted);cursor:pointer}",
			".tc-scope-btn.active{background:var(--tc-surface);color:var(--tc-text)}",
			".tc-tasks-scroll{display:flex;flex-direction:column;gap:10px;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding-right:2px;scrollbar-width:thin}",
			".tc-goalpick{position:relative;display:flex;flex-direction:column;gap:6px}",
			".tc-goalpick-btn{display:flex;align-items:center;gap:6px;font:inherit;font-size:12px;padding:6px 10px;border-radius:10px;border:1px solid var(--tc-border);background:var(--tc-surface);color:var(--tc-text);cursor:pointer;text-align:left;min-width:0}",
			".tc-goalmenu{display:flex;flex-direction:column;gap:4px;border:1px solid var(--tc-border);border-radius:12px;background:var(--tc-surface);padding:8px}",
			".tc-goalgroup-head{display:flex;align-items:center;justify-content:space-between;width:100%;font:inherit;font-size:11px;font-weight:600;color:var(--tc-muted);background:transparent;border:0;padding:4px 6px;border-radius:6px;cursor:pointer;text-align:left}",
			".tc-goalitem{display:flex;align-items:center;gap:6px;width:100%;font:inherit;font-size:12px;padding:5px 8px;border-radius:8px;border:0;background:transparent;color:var(--tc-text);cursor:pointer;text-align:left}",
			".tc-goalitem.active{background:var(--tc-accent-weak);color:var(--tc-accent)}",
			// t-54：目标菜单项显示当前范围任务数；空目标但存在未归属任务时给出可点击提示。
			".tc-goalitem-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".tc-goalitem-count{flex:0 0 auto;margin-left:auto;font-size:10.5px;color:var(--tc-muted);font-variant-numeric:tabular-nums;white-space:nowrap}",
			".tc-goalitem.active .tc-goalitem-count{color:var(--tc-accent)}",
			".tc-unassigned-hint{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--tc-text);background:var(--tc-accent-weak);border:1px dashed color-mix(in srgb,var(--tc-accent) 45%,var(--tc-border));border-radius:10px;padding:8px 10px}",
			".tc-unassigned-hint-btn{flex:0 0 auto;padding:3px 9px;font-size:11.5px;font-weight:600;color:var(--tc-accent);background:var(--tc-surface);border-color:color-mix(in srgb,var(--tc-accent) 35%,var(--tc-border));cursor:pointer}",
			".tc-goalcard{display:flex;flex-direction:column;gap:10px;background:var(--tc-surface);border:1px solid var(--tc-border);border-radius:16px;padding:14px 16px}",
			".tc-goalcard-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}",
			".tc-goalcard-eyebrow{font-size:11px;color:var(--tc-muted);letter-spacing:.04em}",
			".tc-goalcard-title{font-size:16px;font-weight:700;color:var(--tc-text);margin:0}",
			".tc-status-pill{display:inline-flex;align-items:center;gap:5px;font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid var(--tc-border);color:var(--tc-muted);background:var(--tc-surface-weak);white-space:nowrap}",
			".tc-status-dot{display:inline-block;width:7px;height:7px;border-radius:50%;flex:0 0 auto;background:var(--tc-faint)}",
			".tc-dot-claim,.tc-dot-doing{background:var(--tc-accent)}.tc-dot-block{background:var(--tc-warn)}.tc-dot-done{background:var(--tc-success)}",
			".tc-goalcard-main{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap}",
			".tc-goalcard-percent{font-size:28px;font-weight:700;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--tc-text)}",
			".tc-goalcard-counts{display:flex;gap:10px;flex-wrap:wrap;font-size:11.5px;color:var(--tc-muted);font-variant-numeric:tabular-nums}",
			".tc-goalcard-stats{display:flex;gap:16px;flex-wrap:wrap;font-size:11.5px;color:var(--tc-muted);font-variant-numeric:tabular-nums}",
			".tc-goalcard-stats b{color:var(--tc-text);font-weight:600;font-size:12.5px}",
			".tc-segbar{display:flex;width:100%;height:8px;border-radius:999px;overflow:hidden;background:var(--tc-surface-weak);gap:1px}",
			".tc-segbar span{display:block;height:100%;flex:0 0 auto}",
			".tc-seg-done{background:var(--tc-accent)}.tc-seg-doing{background:color-mix(in srgb,var(--tc-accent) 45%,transparent)}.tc-seg-block{background:var(--tc-warn)}.tc-seg-todo{background:var(--tc-border)}",
			".tc-goalcard-foot{font-size:11px;color:var(--tc-faint);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}",
			".tc-tablist{display:flex;gap:4px;border-bottom:1px solid var(--tc-border);padding:0 2px;flex:0 0 auto}",
			".tc-tabbtn{font:inherit;font-size:12.5px;font-weight:500;padding:7px 14px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--tc-muted);cursor:pointer;margin-bottom:-1px}",
			".tc-tabbtn[aria-selected=true]{color:var(--tc-text);font-weight:700;border-bottom-color:var(--tc-accent)}",
			".tc-tasks-body{display:flex;flex-direction:column;gap:10px}",
			".tc-tasks-filters{display:flex;gap:5px;flex-wrap:nowrap;overflow-x:auto;align-items:center;padding-bottom:2px}",
			".tc-filter-btn{font:inherit;font-size:11.5px;padding:3px 10px;border-radius:999px;border:1px solid var(--tc-border);background:transparent;color:var(--tc-muted);cursor:pointer;white-space:nowrap;flex:0 0 auto}",
			".tc-filter-btn.active{background:var(--tc-accent-weak);color:var(--tc-accent);border-color:transparent;font-weight:600}",
			".tc-tasks-row{display:flex;flex-direction:column;background:var(--tc-surface);border:1px solid var(--tc-border);border-radius:14px;overflow:hidden}",
			".tc-tasks-row.done{opacity:.72;background:var(--tc-surface-weak)}",
			// t-53：在做行左侧强调条 + 边框高亮；编号常显；状态统一胶囊，仅「在做」实心强调，其余低饱和。
			".tc-tasks-row.is-doing{border-color:color-mix(in srgb,var(--tc-accent) 48%,var(--tc-border));box-shadow:inset 3px 0 0 var(--tc-accent);background:color-mix(in srgb,var(--tc-accent) 6%,var(--tc-surface))}",
			".tc-tasks-id{flex:0 0 auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;font-weight:600;line-height:1.4;color:var(--tc-muted);background:var(--tc-surface-weak);border:1px solid var(--tc-border);border-radius:5px;padding:1px 5px;white-space:nowrap}",
			".tc-tasks-status{flex:0 0 auto;display:inline-flex;align-items:center;font-size:10.5px;font-weight:600;line-height:1.4;padding:1px 7px;border-radius:999px;border:1px solid var(--tc-border);background:var(--tc-surface-weak);color:var(--tc-muted);white-space:nowrap}",
			".tc-tasks-status.is-claim{color:var(--tc-accent);background:var(--tc-accent-weak);border-color:transparent}",
			".tc-tasks-status.is-block{color:var(--tc-warn);background:color-mix(in srgb,var(--tc-warn) 14%,transparent);border-color:transparent}",
			".tc-tasks-status.is-done{color:var(--tc-success);background:color-mix(in srgb,var(--tc-success) 12%,transparent);border-color:transparent}",
			".tc-tasks-status.is-doing{background:var(--tc-accent);border-color:transparent;color:light-dark(#ffffff,#0d1117);font-weight:700;box-shadow:0 0 0 2px color-mix(in srgb,var(--tc-accent) 20%,transparent)}",
			".tc-tasks-goal{flex:0 0 auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10px;font-weight:600;line-height:1.4;padding:1px 5px;border-radius:5px;border:1px solid var(--tc-border);background:var(--tc-surface-weak);color:var(--tc-muted);white-space:nowrap}",
			// t-56：全部目标视图/目标菜单标注目标归属（本会话 vs 其他会话）。
			".tc-tasks-goal-own,.tc-goalitem-own{flex:0 0 auto;font-size:10px;font-weight:600;line-height:1.4;padding:1px 5px;border-radius:5px;white-space:nowrap;border:1px solid var(--tc-border);background:var(--tc-surface-weak);color:var(--tc-muted)}",
			".tc-tasks-goal-own.own,.tc-goalitem-own.own{color:var(--tc-accent);border-color:color-mix(in srgb,var(--tc-accent) 40%,var(--tc-border));background:var(--tc-accent-weak)}",
			".tc-goalcard-caption{border-left:2px solid var(--tc-accent);padding-left:7px;color:var(--tc-muted)}",
			".tc-tasks-rowhead{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0;font:inherit;color:inherit;background:transparent;border:0;padding:9px 10px;cursor:pointer;text-align:left;overflow:hidden}",
			".tc-tasks-rowhead:hover .tc-tasks-name{text-decoration:underline}",
			".tc-tasks-name{min-width:60px;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:500}",
			".tc-tasks-meta{font-size:11px;color:var(--tc-muted);white-space:nowrap;font-variant-numeric:tabular-nums}",
			".tc-tasks-units{font-size:11px;color:var(--tc-faint);white-space:nowrap;font-variant-numeric:tabular-nums}",
			".tc-minibar{display:inline-block;width:42px;height:5px;border-radius:999px;background:var(--tc-surface-weak);overflow:hidden;flex:0 0 auto}",
			".tc-minibar-fill{display:block;height:100%;background:var(--tc-accent)}",
			".tc-tasks-pct{font-size:11.5px;font-weight:600;min-width:32px;text-align:right;font-variant-numeric:tabular-nums;color:var(--tc-text)}",
			".tc-row-actions{display:flex;gap:4px;align-items:center;padding:0 8px 6px 8px;flex:0 0 auto}",
			".tc-tasks-claim-compact{padding:2px 9px;font-size:11px}",
			".tc-tasks-detail{display:flex;flex-direction:column;gap:8px;padding:2px 12px 12px 12px;border-top:1px solid var(--tc-border);font-size:12px}",
			".tc-detail-label{font-size:11px;font-weight:600;color:var(--tc-muted);letter-spacing:.02em}",
			".tc-detail-check{color:var(--tc-text);word-break:break-word}",
			".tc-workstrip{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:var(--tc-surface-weak);border:1px solid var(--tc-border);border-radius:10px;padding:7px 9px;font-size:11.5px;color:var(--tc-muted);font-variant-numeric:tabular-nums}",
			".tc-workstrip b{color:var(--tc-text)}",
			".tc-progress-item{display:flex;gap:8px;align-items:baseline;font-size:11.5px;color:var(--tc-muted);padding:3px 0;border-bottom:1px dashed var(--tc-border)}",
			".tc-progress-item .time{flex:0 0 auto;color:var(--tc-faint);font-variant-numeric:tabular-nums}",
			".tc-progress-item .body{min-width:0;color:var(--tc-text);word-break:break-word}",
			".tc-formgrid{display:flex;gap:6px;flex-wrap:wrap;align-items:center}",
			".tc-input{font:inherit;font-size:11.5px;padding:4px 7px;border-radius:8px;border:1px solid var(--tc-border);background:var(--tc-surface);color:var(--tc-text);min-width:0}",
			".tc-input-num{width:58px}",
			".tc-input-note{flex:1 1 160px;min-width:120px}",
			".tc-btn{font:inherit;font-size:11.5px;padding:4px 10px;border-radius:8px;border:1px solid var(--tc-border);background:var(--tc-surface);color:var(--tc-text);cursor:pointer}",
			".tc-btn.primary{background:var(--tc-accent);border-color:transparent;color:light-dark(#ffffff,#0d1117);font-weight:600}",
			".tc-btn.danger{color:var(--tc-danger)}",
			".tc-btn:disabled{opacity:.5;cursor:not-allowed}",
			".tc-tasks-group{display:flex;flex-direction:column;gap:6px}",
			".tc-tasks-group-toggle{display:flex;align-items:center;gap:6px;width:100%;font:inherit;font-size:11.5px;font-weight:600;color:var(--tc-muted);background:transparent;border:0;padding:4px 2px;cursor:pointer;text-align:left}",
			".tc-tasks-empty{font-size:12px;color:var(--tc-muted);padding:10px 4px}",
			".tc-tasks-note{font-size:11px;color:var(--tc-faint);line-height:1.5}",
			".tc-tasks-gap{font-size:11px;color:var(--tc-faint);padding:4px 0 4px 58px;font-variant-numeric:tabular-nums}",
			".tc-timeline-day{display:flex;flex-direction:column;gap:2px}",
			".tc-timeline-day-title{font-size:11.5px;font-weight:700;color:var(--tc-muted);padding:4px 0}",
			".tc-timeline-row{display:flex;gap:10px;align-items:flex-start;padding:3px 0}",
			".tc-timeline-time{flex:0 0 44px;font-size:11px;color:var(--tc-faint);font-variant-numeric:tabular-nums;padding-top:2px}",
			".tc-timeline-rail{flex:0 0 8px;display:flex;flex-direction:column;align-items:center;padding-top:5px}",
			".tc-timeline-dot{width:7px;height:7px;border-radius:50%;background:var(--tc-accent);flex:0 0 auto}",
			".tc-timeline-card{flex:1 1 auto;min-width:0;background:var(--tc-surface);border:1px solid var(--tc-border);border-radius:10px;padding:7px 9px;display:flex;flex-direction:column;gap:2px}",
			".tc-timeline-type{font-size:11px;font-weight:600;color:var(--tc-muted)}",
			".tc-timeline-title{font-size:12px;color:var(--tc-text);word-break:break-word}",
			".tc-timeline-note{font-size:11.5px;color:var(--tc-muted);word-break:break-word}",
			".tc-report{display:flex;flex-direction:column;gap:10px}",
			".tc-report-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}",
			".tc-report-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}",
			".tc-kpi{background:var(--tc-surface);border:1px solid var(--tc-border);border-radius:12px;padding:9px 10px;display:flex;flex-direction:column;gap:2px}",
			".tc-kpi-value{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--tc-text)}",
			".tc-kpi-label{font-size:11px;color:var(--tc-muted)}",
			".tc-report-sec{background:var(--tc-surface);border:1px solid var(--tc-border);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:4px}",
			".tc-report-sec h3{margin:0;font-size:12.5px;font-weight:700;color:var(--tc-text)}",
			".tc-report-item{font-size:11.5px;color:var(--tc-text);word-break:break-word}",
			".tc-report-item .sub{color:var(--tc-muted)}",
			".tc-tasks-manual{display:flex;flex-direction:column;gap:6px}",
			".tc-tasks-drift{background:var(--tc-surface);border:1px solid var(--tc-border);border-radius:12px;padding:7px 10px;display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:var(--tc-muted)}",
			".tc-tasks-kv{font-size:11px;color:var(--tc-muted);word-break:break-word}",
			".tc-msg{padding:7px 10px;border-radius:10px;font-size:12px;white-space:pre-wrap;border:1px solid var(--tc-border);color:var(--tc-text);background:var(--tc-surface)}",
			".tc-msg.error{border-color:var(--tc-danger);color:var(--tc-danger)}",
			".tc-msg.ok{border-color:var(--tc-success);color:var(--tc-success)}",
		].join("\n");

		function ensureStyle() {
			if (typeof document === "undefined") return null;
			var old = document.getElementById(STYLE_ID);
			// ★★ 2026-10-17 **实证出来的 bug**：原来这里写 `if (old) return old;` —— **只复用标签、从不更新内容**。
			//   后果：插件模块重载了（JS 是新的）而 `<style>` 还是旧的 ⇒ 用户实测「按钮变了、底色没变」。
			//   ⇒ 存在即**用新 CSS 覆盖**（幂等，代价是一次字符串赋值）。
			if (old) { old.textContent = STYLE_CSS; return old; }
			var tag = document.createElement("style");
			tag.id = STYLE_ID;
			tag.dataset.plugin = "@dsh-external/dsh-thincoder-suite";
			tag.textContent = STYLE_CSS;
			document.head.appendChild(tag);
			return tag;
		}

		//#region v3 工作台账工作台（目标卡 + 任务 / 时间脉络 / 报告；原生右栏与 better-sidebar 共用）
		//
		// 纪律：
		//   ① 可选依赖只经 ctx.get 运行时探测，绝不进 inject（betterSidebar / sidebarRightTabs 缺席不能拖垮客户端）；
		//   ② 数据只来自 host HTTP（/tasks、/tasks/report、/tasks/action、/tasks/claim），组件零状态机、零自解析；
		//   ③ 所有 UI 状态只在内存 useState：不写 localStorage / sessionStorage；报告不落盘；
		//   ④ 原生右栏：sidebarRightTabs.register + sidebar.right.pane.tab 槽位（key = 同一 tab id），与 Timeline 同路。

		var TASKS_TAB_ID = "thincoder:tasks";
		var NATIVE_TAB_ID = "@dsh-external/dsh-thincoder-suite";
		var NATIVE_TAB_KIND = "thincoder-tasks";
		var UNASSIGNED_GOAL = "__unassigned__";
		var ALL_GOALS = "__all_goals__"; // t-55：默认「全部目标」视图（跨目标 + 未归属），可按目标继续聚焦
		var TASKS_POLL_MS = 15000;
		var TAB_RETRY_MAX = 24;
		var TAB_RETRY_MS = 250;
		var tasksAutoOpened = false;
		var tasksSidebar = null;

		var TASKS_STATUS_FILTERS = [
			{ key: "all", label: "全部" }, { key: "open", label: "未完成" }, { key: "decision", label: "待决策" },
			{ key: "todo", label: "待办" }, { key: "claimable", label: "待接手" }, { key: "doing", label: "在做" },
			{ key: "blocked", label: "卡住" }, { key: "done", label: "完成" },
		];
		var TASKS_GOAL_GROUPS = ["进行中", "已暂停", "已完成", "已归档"]; // t-56：已暂停 = 宿主 goal pause 自动回写
		var TASKS_EVENT_LABELS = {
			goal_created: "新建目标", goal_updated: "更新目标", goal_status_changed: "目标状态",
			task_created: "新建任务", task_updated: "更新任务", task_progress: "进度更新", task_note: "备注",
			task_status_changed: "状态变更", task_claimed: "接手", work_started: "开始计时", work_stopped: "停止计时",
		};

		function pad2(n) { return (n < 10 ? "0" : "") + n; }
		function fmtDur(ms) {
			var n = Number(ms); if (!isFinite(n) || n < 0) n = 0;
			if (n < 1000) return Math.round(n) + "ms";
			var s = Math.floor(n / 1000); var hh = Math.floor(s / 3600); var mm = Math.floor((s % 3600) / 60);
			if (hh > 0) return hh + "h " + mm + "m";
			if (mm > 0) return mm + "m";
			return (s % 60) + "s";
		}
		function localDateKey(ms) {
			var d = ms instanceof Date ? ms : new Date(ms);
			if (!isFinite(d.getTime())) return "unknown";
			return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
		}
		function clockOf(iso) {
			var d = new Date(iso); if (!isFinite(d.getTime())) return "--:--";
			return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
		}
		function stampOf(iso) {
			var d = new Date(iso); if (!isFinite(d.getTime())) return String(iso || "");
			return localDateKey(d) + " " + clockOf(iso);
		}
		function dateTitle(key) {
			var now = new Date(); var today = localDateKey(now);
			var y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
			if (key === today) return "今天 · " + key;
			if (key === localDateKey(y)) return "昨天 · " + key;
			return key;
		}
		function statusSlug(status) {
			return status === "完成" ? "done" : status === "卡住" ? "block" : status === "在做" ? "doing" : status === "已接手" ? "claim" : "todo";
		}
		function eventLabel(type) { return TASKS_EVENT_LABELS[type] || String(type || ""); }
		function progressPairText(before, after) {
			var a = before && typeof before === "object" ? (before.done + "/" + before.total) : (typeof before === "number" ? before + "%" : "");
			var b = after && typeof after === "object" ? (after.done + "/" + after.total) : (typeof after === "number" ? after + "%" : "");
			if (a && b) return a + " → " + b;
			if (b) return "→ " + b;
			return a;
		}

		function openSideChatTab() {
			try {
				if (tasksSidebar && typeof tasksSidebar.openTab === "function") {
					tasksSidebar.openTab({ type: "sidechat" });
					return true;
				}
			} catch (e0) { /* 打开失败 ⇒ 如实降级成"只复制" */ }
			return false;
		}
		function fetchTasks(sessionId) { return apiCall("GET", "/tasks?sessionId=" + encodeURIComponent(sessionId || "") + "&compact=1"); }
		function claimTask(sessionId, id) { return apiCall("POST", "/tasks/claim", { sessionId: sessionId || "", id: String(id || ""), compact: true }); }
		function postTaskAction(sessionId, payload) {
			var body = { sessionId: sessionId || "", compact: true };
			for (var k in payload) { if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k]; }
			return apiCall("POST", "/tasks/action", body);
		}
		function copyOrShow(text, setManual) {
			if (copyText(text)) return true;
			setManual(text);
			return false;
		}
		function tasksOf(data) {
			if (!data || typeof data !== "object") return [];
			if (Array.isArray(data.tasks)) return data.tasks.filter(function (t) { return t && typeof t === "object"; });
			var out = [], seen = {};
			var views = data.views && typeof data.views === "object" ? data.views : {};
			for (var vk in views) {
				if (!Object.prototype.hasOwnProperty.call(views, vk)) continue;
				var secs = views[vk] && Array.isArray(views[vk].sections) ? views[vk].sections : [];
				for (var i = 0; i < secs.length; i++) {
					var arr = Array.isArray(secs[i].tasks) ? secs[i].tasks : [];
					for (var j = 0; j < arr.length; j++) {
						if (arr[j] && arr[j].id && !seen[arr[j].id]) { seen[arr[j].id] = true; out.push(arr[j]); }
					}
				}
			}
			return out;
		}
		function goalsOf(data) {
			return data && Array.isArray(data.goals) ? data.goals.filter(function (g) { return g && typeof g === "object"; }) : [];
		}
		function canClaimTask(t, sid) {
			if (!t || !sid) return false;
			return t.status !== "完成" && !(t.owner && t.owner === sid);
		}
		function taskInScope(t, scopeKey, sid) {
			if (scopeKey === "mine") return !!(sid && t.owner === sid);
			if (scopeKey === "claimable") return canClaimTask(t, sid);
			return true;
		}
		function taskMatchesFilter(t, filterKey, sid) {
			if (filterKey === "all") return true;
			if (filterKey === "open") return t.status !== "完成";
			if (filterKey === "decision") return t.kind === "decision" && t.status !== "完成";
			if (filterKey === "todo") return t.status === "待办";
			if (filterKey === "claimable") return canClaimTask(t, sid);
			if (filterKey === "doing") return t.status === "在做";
			if (filterKey === "blocked") return t.status === "卡住";
			if (filterKey === "done") return t.status === "完成";
			return true;
		}
		// 在办口径（与 lib/tasks.mjs formatActiveBreakdown 同步）：在办=待办+已接手+在做；在做仅 status 在做。
		// 明细必须从 active 数组按 status 派生，不能拿筛选项计数（待办 chip 会含 decision）。
		function activeBreakdownText(tasks) {
			var arr = Array.isArray(tasks) ? tasks : [];
			var todo = 0, claimed = 0, doing = 0;
			for (var i = 0; i < arr.length; i++) {
				var t = arr[i]; if (!t) continue;
				if (t.status === "待办") todo++; else if (t.status === "已接手") claimed++; else if (t.status === "在做") doing++;
			}
			var other = arr.length - todo - claimed - doing;
			return "在办 " + arr.length + "（待办 " + todo + "·已接手 " + claimed + "·在做 " + doing + (other > 0 ? "·其他 " + other : "") + "）";
		}
		// t-55：会话归属判定（自动同步目标带 sessionId；人工旧目标只有 createdBy）。优先 sessionId，缺省回落 createdBy。
		function goalBelongsToSession(g, sid) {
			if (!g || !sid) return false;
			return g.sessionId ? g.sessionId === sid : g.createdBy === sid;
		}
		function goalMatchesHostGoal(g, hostGoalId, sid) {
			if (!g || !hostGoalId || String(g.sessionGoalId || "") !== String(hostGoalId)) return false;
			if (sid && g.sessionId && g.sessionId !== sid) return false;
			return true;
		}
		function defaultGoalId(data, sid) {
			var gs = goalsOf(data);
			var active = gs.filter(function (g) { return g.status === "进行中"; });
			if (sid) { var own = active.filter(function (g) { return goalBelongsToSession(g, sid); }); if (own.length > 0) active = own; }
			if (active.length > 0) {
				active.sort(function (a, b) { return String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")); });
				return active[0].id;
			}
			if (gs.length > 0) return gs[0].id;
			return UNASSIGNED_GOAL;
		}
		// t-55：卡片主目标 = 与防漂移当前宿主目标配对（sessionGoalId）的台账目标；无配对则本会话最近更新的进行中目标；
		// 无会话时退回既有 defaultGoalId。用于「全部目标」默认视图的卡片对齐与说明。
		function primarySessionGoal(data, sid) {
			var gs = goalsOf(data);
			var hostGoalId = data && data.drift && data.drift.goal && data.drift.goal.id ? String(data.drift.goal.id) : null;
			if (hostGoalId) {
				var linked = gs.filter(function (g) { return goalMatchesHostGoal(g, hostGoalId, sid); });
				if (linked.length > 0) {
					var activeLinked = linked.filter(function (g) { return g.status === "进行中"; });
					return { goal: activeLinked[0] || linked[0], via: "host" };
				}
			}
			if (sid) {
				var own = gs.filter(function (g) { return g.status === "进行中" && goalBelongsToSession(g, sid); });
				if (own.length > 0) {
					own.sort(function (a, b) { return String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")); });
					return { goal: own[0], via: "own" };
				}
				return { goal: null, via: "none" };
			}
			var did = defaultGoalId(data);
			if (did !== UNASSIGNED_GOAL) {
				var g0 = gs.filter(function (g) { return g.id === did; })[0];
				if (g0) return { goal: g0, via: "default" };
			}
			return { goal: null, via: "none" };
		}
		// t-53：侧栏任务列表的「时间线顺序」= 最近活动在前（与时间脉络 tab 同向）。
		// 取任务最近时间戳 updatedAt（没有则回落到 doneAt / startedAt / createdAt），同刻按 t-编号数值降序。
		// 不改服务端 compareTasks（摘要 Top-N / task_list 文本仍按既有优先级全序）。
		function taskTimelineMs(t) {
			if (!t || typeof t !== "object") return 0;
			var keys = ["updatedAt", "doneAt", "startedAt", "createdAt"];
			for (var i = 0; i < keys.length; i++) {
				var raw = t[keys[i]];
				if (raw) { var ms = Date.parse(raw); if (isFinite(ms)) return ms; }
			}
			return 0;
		}
		function taskIdNum(t) {
			var m = /(\d+)$/.exec(String(t && t.id || ""));
			return m ? Number(m[1]) : -1;
		}
		function compareTasksByTimeline(a, b) {
			var ta = taskTimelineMs(a), tb = taskTimelineMs(b);
			if (tb !== ta) return tb - ta;
			var na = taskIdNum(a), nb = taskIdNum(b);
			if (nb !== na) return nb - na;
			return String(b && b.id || "").localeCompare(String(a && a.id || ""), "en", { numeric: true });
		}
		function sortTasksByTimeline(list) {
			return (Array.isArray(list) ? list : []).slice().sort(compareTasksByTimeline);
		}
		function orderTasksTree(list) {
			var ids = {};
			for (var i = 0; i < list.length; i++) ids[list[i].id] = true;
			var children = {};
			var roots = [];
			for (var j = 0; j < list.length; j++) {
				var t = list[j];
				if (t.parentId && ids[t.parentId] && t.parentId !== t.id) {
					if (!children[t.parentId]) children[t.parentId] = [];
					children[t.parentId].push(t);
				} else roots.push(t);
			}
			var out = [], seen = {};
			function walk(node, depth) {
				if (!node || seen[node.id] || depth > 32) return;
				seen[node.id] = true;
				out.push({ task: node, depth: depth });
				var kids = children[node.id] || [];
				kids.sort(compareTasksByTimeline);
				for (var k = 0; k < kids.length; k++) walk(kids[k], depth + 1);
			}
			for (var r = 0; r < roots.length; r++) walk(roots[r], 0);
			for (var o = 0; o < list.length; o++) if (!seen[list[o].id]) walk(list[o], 0);
			return out;
		}
		function taskEventsOf(data, t) {
			var all = data && Array.isArray(data.events) ? data.events : [];
			var evs = all.filter(function (e) { return e && e.taskId === t.id; }).slice();
			if (evs.length === 0) {
				if (t.createdAt) evs.push({ id: "inferred-created-" + t.id, at: t.createdAt, type: "task_created", taskId: t.id, goalId: t.goalId || null, inferred: true });
				if (t.status === "完成" && t.doneAt) evs.push({ id: "inferred-done-" + t.id, at: t.doneAt, type: "task_status_changed", taskId: t.id, goalId: t.goalId || null, statusAfter: "完成", progressAfter: 100, inferred: true });
			}
			evs.sort(function (a, b) { return String(b.at || "").localeCompare(String(a.at || "")); });
			return evs;
		}
		function buildPromptFor(t) {
			var lines = [
				"要问的这一项：" + t.id + " " + String(t.title || ""),
				"当前状态：" + (t.statusTag || t.status || "未知"),
				"怎么算完成：" + String(t.check || "（未写）"),
				"进度：" + (Number.isFinite(t.percent) ? t.percent : 0) + "%" + (t.progress ? "（" + t.progress.done + "/" + t.progress.total + "）" : ""),
				"挂钟：" + fmtDur(t.wallMs) + " · 有效工时：" + fmtDur(t.effectiveMs),
			];
			if (t.goalId) lines.push("目标：" + t.goalId);
			if (t.blockedReason) lines.push("卡在哪：" + t.blockedReason);
			if (t.evidence) lines.push("已有凭据：" + t.evidence);
			lines.push("", "请按上面这条的实际情况回答：现在进度到哪了、卡在哪、下一步是什么。");
			return lines.join("\n");
		}
		function exportMarkdownFile(md, filename) {
			try {
				if (typeof Blob === "undefined" || typeof document === "undefined" || !document.body) return false;
				var blob = new Blob([String(md || "")], { type: "text/markdown;charset=utf-8" });
				var U = (typeof window !== "undefined" && (window.URL || window.webkitURL)) || (typeof URL !== "undefined" ? URL : null);
				if (!U || typeof U.createObjectURL !== "function") return false;
				var url = U.createObjectURL(blob);
				var a = document.createElement("a");
				a.href = url; a.download = filename || "report.md"; a.style.display = "none";
				document.body.appendChild(a);
				a.click();
				if (a.parentNode) a.parentNode.removeChild(a);
				try { setTimeout(function () { if (U.revokeObjectURL) U.revokeObjectURL(url); }, 0); } catch (e0) {}
				return true;
			} catch (e) { return false; }
		}

		// t-51：工作台账目标只读投影（与会话执行目标分开显示；仅列进行中的目标，最多 2 个）。
		function ledgerGoalBrief(goals, sid) {
			var gs = Array.isArray(goals) ? goals.filter(function (g) { return g && g.status === "进行中"; }) : [];
			// t-55：底栏只投影当前会话自己的台账目标，避免把别会话最新目标排在当前目标前面。
			if (sid) gs = gs.filter(function (g) { return goalBelongsToSession(g, sid); });
			if (gs.length === 0) return sid ? "本会话无进行中目标" : "无进行中目标";
			gs = gs.slice().sort(function (a, b) { return String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")); });
			var parts = [];
			for (var i = 0; i < gs.length && i < 2; i++) {
				var title = String(gs[i].title || "").replace(/\s+/g, " ").trim();
				if (title.length > 40) title = title.slice(0, 39) + "…";
				parts.push(gs[i].id + "「" + title + "」进行中");
			}
			return parts.join("；") + (gs.length > 2 ? "；等共 " + gs.length + " 个进行中" : "");
		}
		function DriftLine(props) {
			var text = String(props.text == null ? "" : props.text);
			return h("div", { className: "tc-tasks-kv", title: props.label + "：" + text }, props.label + "：" + text);
		}
		function DriftBlock(props) {
			var d = props.drift; var expanded = props.expanded === true;
			if (!d) return null;
			var goalText = (d.goal && d.goal.objective) || "（无会话执行目标）";
			var critText = (d.criteria && d.criteria.check) || "（无判据记录）";
			var ledgerText = ledgerGoalBrief(props.goals, props.sessionId);
			var debtText = (d.debts && d.debts.length) ? d.debts.join(" · ") : "无";
			var pushText = String(d.pushback || 0);
			return h("div", { className: "tc-tasks-drift" },
				h("div", { style: { display: "flex", alignItems: "center", gap: "6px" } },
					h("span", { style: { flex: "1 1 auto", fontSize: "11px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
						"防漂移状态区 · 会话执行目标：" + goalText + " ｜ 工作台账目标：" + ledgerText + " · 欠账：" + debtText + " · 推回 " + pushText),
					h("button", { type: "button", className: "tc-btn", "aria-expanded": expanded ? "true" : "false", onClick: props.onToggle }, expanded ? "收起" : "摘要")),
				expanded ? h("div", null,
					h(DriftLine, { label: "会话执行目标", text: goalText }),
					h(DriftLine, { label: "判据", text: critText }),
					h(DriftLine, { label: "工作台账目标", text: ledgerText }),
					h(DriftLine, { label: "欠账", text: debtText })) : null);
		}

		function GoalCard(props) {
			var goal = props.goal;
			if (!goal) {
				return h("div", { className: "tc-goalcard" },
					h("div", { className: "tc-goalcard-eyebrow" }, "当前目标"),
					h("h2", { className: "tc-goalcard-title" }, "尚无目标"),
					h("div", { className: "tc-tasks-empty" }, "还没有目标：新建一个目标，或让模型用 goal_add 创建。"),
					h("div", null, h("button", { type: "button", className: "tc-btn primary", onClick: props.onNew }, "新建目标")));
			}
			var prog = goal.progress || {};
			var percent = prog.percent;
			var hasPct = percent !== null && percent !== undefined && isFinite(percent);
			var pctText = hasPct ? percent + "%" : "尚无任务";
			var tasks = Array.isArray(props.goalTasks) ? props.goalTasks : [];
			var counts = { done: 0, doing: 0, block: 0, todo: 0 };
			for (var i = 0; i < tasks.length; i++) {
				var sl = statusSlug(tasks[i].status);
				if (sl === "done") counts.done++; else if (sl === "block") counts.block++; else if (sl === "doing" || sl === "claim") counts.doing++; else counts.todo++;
			}
			var total = tasks.length;
			var segs = [];
			if (total > 0) {
				var defs = [["done", "tc-seg-done"], ["doing", "tc-seg-doing"], ["block", "tc-seg-block"], ["todo", "tc-seg-todo"]];
				for (var d = 0; d < defs.length; d++) {
					if (counts[defs[d][0]] > 0) segs.push(h("span", { key: defs[d][0], className: defs[d][1], style: { width: (counts[defs[d][0]] / total * 100) + "%" } }));
				}
			}
			var isReal = goal.id !== UNASSIGNED_GOAL && goal.status && goal.status !== "未归属";
			var doneTasks = prog.doneTasks !== undefined ? prog.doneTasks : counts.done;
			var totalTasks = prog.totalTasks !== undefined ? prog.totalTasks : total;
			return h("div", { className: "tc-goalcard" },
				h("div", { className: "tc-goalcard-top" },
					h("span", { className: "tc-goalcard-eyebrow" }, "当前目标"),
					h("span", { style: { display: "inline-flex", gap: "6px", alignItems: "center" } },
						h("span", { className: "tc-status-pill" }, h("span", { className: "tc-status-dot tc-dot-" + (goal.status === "已完成" ? "done" : goal.status === "进行中" ? "doing" : "todo") }), goal.status || "未归属"),
						isReal ? h("button", { type: "button", className: "tc-btn", onClick: props.onEdit }, "编辑目标") : h("button", { type: "button", className: "tc-btn primary", onClick: props.onNew }, "新建目标"))),
				h("h2", { className: "tc-goalcard-title" }, goal.title || "未命名目标"),
				goal.description ? h("div", { className: "tc-tasks-note" }, goal.description) : null,
				props.caption ? h("div", { className: "tc-tasks-note", "data-testid": "goal-card-caption" }, props.caption) : null,
				h("div", { className: "tc-goalcard-main" },
					h("span", { className: "tc-goalcard-percent", "data-testid": "goal-percent" }, pctText),
					h("div", { className: "tc-goalcard-counts" }, h("span", null, doneTasks + "/" + totalTasks + " 项完成"), total > 0 ? h("span", null, "· " + total + " 项任务") : null)),
				h("div", { className: "tc-segbar", role: "img", "aria-label": "目标分段进度" }, segs),
				h("div", { className: "tc-goalcard-stats" },
					h("span", null, "挂钟跨度 ", h("b", null, fmtDur(goal.wallSpanMs || 0))),
					h("span", null, "有效工时合计 ", h("b", null, fmtDur(goal.effectiveMsTotal || 0)))),
				h("div", { className: "tc-tasks-note" }, "有效工时合计为各任务有效工时之和：并行任务各自计，可能重叠；挂钟跨度为最早开始到最晚完成/现在的跨度，不求和。"),
				h("div", { className: "tc-goalcard-foot" },
					h("span", null, goal.updatedAt ? "最近更新 " + stampOf(goal.updatedAt) : ""),
					h("span", null, isReal ? (goal.source === "agent" ? "来源：模型" : "来源：人工") : "")));
		}

		function GoalForm(props) {
			var g = props.goal || null;
			var isNew = !g;
			var t1 = useState(g ? g.title || "" : ""); var title = t1[0], setTitle = t1[1];
			var d1 = useState(g ? g.description || "" : ""); var description = d1[0], setDescription = d1[1];
			var s1 = useState(g ? g.status || "进行中" : "进行中"); var status = s1[0], setStatus = s1[1];
			var onSubmit = function () {
				var payload = isNew
					? { action: "goal_create", title: title, description: description, status: status }
					: { action: "goal_update", id: g.id, title: title, description: description, status: status };
				props.onSubmit(payload, isNew);
			};
			return h("div", { className: "tc-report-sec", "data-testid": "goal-form" },
				h("h3", null, isNew ? "新建目标" : "编辑目标"),
				h("div", { className: "tc-formgrid" },
					h("input", { className: "tc-input", "aria-label": "目标标题", placeholder: "目标标题", value: title, onChange: function (e) { setTitle(e.target.value); } }),
					h("select", { className: "tc-input", "aria-label": "目标状态", value: status, onChange: function (e) { setStatus(e.target.value); } },
						h("option", { value: "进行中" }, "进行中"), h("option", { value: "已暂停" }, "已暂停"), h("option", { value: "已完成" }, "已完成"), h("option", { value: "已归档" }, "已归档"))),
				h("div", { className: "tc-formgrid" },
					h("input", { className: "tc-input tc-input-note", "aria-label": "目标说明", placeholder: "目标说明（可选）", value: description, onChange: function (e) { setDescription(e.target.value); } })),
				h("div", { className: "tc-tasks-actions" },
					h("button", { type: "button", className: "tc-btn primary", onClick: onSubmit }, isNew ? "创建目标" : "保存目标"),
					h("button", { type: "button", className: "tc-btn", onClick: props.onCancel }, "取消")));
		}

		function TaskEditForm(props) {
			var t = props.task;
			var lp = t.leafProgress || t.progress || { done: 0, total: 1 };
			var a = useState(String(lp.done)); var done = a[0], setDone = a[1];
			var b = useState(String(lp.total)); var total = b[0], setTotal = b[1];
			var c = useState(""); var note = c[0], setNote = c[1];
			var e = useState(t.goalId || ""); var goalId = e[0], setGoalId = e[1];
			var f = useState(t.parentId || ""); var parentId = f[0], setParentId = f[1];
			var w = useState(String(Number.isFinite(t.weight) ? t.weight : 1)); var weight = w[0], setWeight = w[1];
			var onAction = props.onAction;
			var parentOptions = [];
			var ts = tasksOf(props.data);
			for (var i = 0; i < ts.length; i++) {
				if (ts[i].id === t.id) continue;
				if (goalId && ts[i].goalId !== goalId) continue;
				parentOptions.push(ts[i]);
			}
			var goals = goalsOf(props.data);
			return h("div", { className: "tc-formgrid", "data-testid": "task-edit-form", style: { flexDirection: "column", alignItems: "stretch" } },
				h("div", { className: "tc-detail-label" }, "记录进展 / 备注"),
				h("div", { className: "tc-formgrid" },
					h("input", { className: "tc-input tc-input-num", type: "number", min: "0", "aria-label": "已完成单位", value: done, onChange: function (ev) { setDone(ev.target.value); } }),
					h("span", { className: "tc-tasks-meta" }, "/"),
					h("input", { className: "tc-input tc-input-num", type: "number", min: "1", "aria-label": "总单位", value: total, onChange: function (ev) { setTotal(ev.target.value); } }),
					h("button", { type: "button", className: "tc-btn", onClick: function () { onAction({ action: "task_progress", id: t.id, progress: { done: Number(done), total: Number(total) }, note: note.trim() ? note : undefined }); } }, "记录进展"),
					h("input", { className: "tc-input tc-input-note", "aria-label": "进展备注", placeholder: "进展 / 备注（≤2000 字）", value: note, onChange: function (ev) { setNote(ev.target.value); } }),
					h("button", { type: "button", className: "tc-btn", onClick: function () { onAction({ action: "task_note", id: t.id, note: note }); } }, "记备注")),
				h("div", { className: "tc-detail-label" }, "目标 / 父任务 / 权重"),
				h("div", { className: "tc-formgrid" },
					h("select", { className: "tc-input", "aria-label": "任务所属目标", value: goalId, onChange: function (ev) { setGoalId(ev.target.value); } },
						h("option", { value: "" }, "未归属"),
						goals.map(function (g) { return h("option", { key: g.id, value: g.id }, g.title); })),
					h("select", { className: "tc-input", "aria-label": "父任务", value: parentId, onChange: function (ev) { setParentId(ev.target.value); } },
						h("option", { value: "" }, "无父任务"),
						parentOptions.map(function (p) { return h("option", { key: p.id, value: p.id }, p.id + " " + p.title); })),
					h("input", { className: "tc-input tc-input-num", type: "number", step: "0.1", min: "0.1", "aria-label": "权重", value: weight, onChange: function (ev) { setWeight(ev.target.value); } }),
					h("button", { type: "button", className: "tc-btn", onClick: function () { onAction({ action: "task_update", id: t.id, goalId: goalId || null, parentId: parentId || null, weight: Number(weight) }); } }, "保存归属")));
		}

		function TaskRow(props) {
			var t = props.task;
			// t-56：全部目标视图下标注该任务所属目标是否属于当前会话（本会话 / 其他会话）。
			var taskGoalOwn = false;
			if (props.showGoal && t.goalId) {
				var taskGoalRow = goalsOf(props.data).filter(function (g) { return g.id === t.goalId; })[0] || null;
				taskGoalOwn = !!(props.sessionId && goalBelongsToSession(taskGoalRow, props.sessionId));
			}
			var expanded = props.expanded === true;
			var slug = statusSlug(t.status);
			var percent = Number.isFinite(t.percent) ? t.percent : (t.progress && Number.isFinite(t.progress.percent) ? t.progress.percent : 0);
			var units = t.progress && Number.isFinite(t.progress.done) && Number.isFinite(t.progress.total) ? t.progress.done + "/" + t.progress.total : "";
			var detailChildren = [];
			if (expanded) {
				detailChildren.push(h("div", { key: "check" },
					h("div", { className: "tc-detail-label" }, "验收标准"),
					h("div", { className: "tc-detail-check" }, t.check || "（未写）")));
				detailChildren.push(h("div", { key: "work", className: "tc-workstrip" },
					h("span", null, "有效累计 ", h("b", null, fmtDur(t.effectiveMs))),
					h("span", null, t.workOpen ? "当前工作段进行中" : (t.status === "在做" ? "已暂停（不计有效工时）" : "未计时")),
					t.status === "在做" ? h("button", { type: "button", className: "tc-btn", onClick: function () { props.onAction({ action: "task_work", id: t.id, workAction: t.workOpen ? "pause" : "resume" }); } }, t.workOpen ? "暂停计时" : "继续计时") : null,
					h("span", { className: "tc-tasks-note" }, "挂钟 " + fmtDur(t.wallMs))));
				var evs = taskEventsOf(props.data, t);
				var evNodes = evs.slice(0, 8).map(function (ev, idx) {
					var bodyParts = [];
					if (ev.type === "task_progress" || ev.progressBefore || ev.progressAfter) bodyParts.push(progressPairText(ev.progressBefore, ev.progressAfter));
					if (ev.statusBefore || ev.statusAfter) bodyParts.push((ev.statusBefore || "?") + " → " + (ev.statusAfter || "?"));
					if (ev.note) bodyParts.push(ev.note);
					if (ev.type === "work_stopped" && Number.isFinite(ev.durationMs)) bodyParts.push(fmtDur(ev.durationMs));
					if (ev.evidence) bodyParts.push("凭据：" + ev.evidence);
					if (ev.inferred) bodyParts.push("旧记录·推断");
					return h("div", { key: ev.id || ("ev-" + idx), className: "tc-progress-item" },
						h("span", { className: "time" }, stampOf(ev.at)),
						h("span", { className: "body" }, eventLabel(ev.type) + (bodyParts.length ? "：" + bodyParts.join(" · ") : "")));
				});
				detailChildren.push(h("div", { key: "progress" },
					h("div", { className: "tc-detail-label" }, "进展备注"),
					evNodes.length > 0 ? h("div", null, evNodes) : h("div", { className: "tc-tasks-note" }, "暂无进展记录。")));
				detailChildren.push(h(TaskEditForm, { key: "edit", task: t, data: props.data, onAction: props.onAction }));
				detailChildren.push(h("div", { key: "actions", className: "tc-tasks-actions" },
					h("button", { type: "button", className: "tc-btn", onClick: function () { props.onCopy(buildPromptFor(t)); } }, "复制话术"),
					h("button", { type: "button", className: "tc-btn", onClick: function () { props.onSideChat(t); } }, "在侧边聊")));
				if (props.detailOpen) detailChildren.push(h("div", { key: "detail", className: "tc-tasks-note" }, "详情已定位到 " + t.id + "；写入失败会在面板顶部行内提示。"));
			}
			var rowClass = "tc-tasks-row" + (slug === "done" ? " done" : "") + (slug === "doing" ? " is-doing" : "");
			return h("div", { key: t.id, className: rowClass, "data-task-id": t.id, "data-status": slug },
				h("div", { style: { display: "flex", alignItems: "center" } },
					h("button", {
						type: "button", className: "tc-tasks-rowhead", "aria-expanded": expanded ? "true" : "false",
						onClick: function () { props.onToggle(t.id); },
					},
						h("span", { className: "tc-status-dot tc-dot-" + slug, "aria-hidden": "true" }),
						h("span", { className: "tc-tasks-id", title: "任务编号" }, t.id),
						h("span", { className: "tc-tasks-name", title: t.title, style: props.depth > 0 ? { paddingLeft: (props.depth * 14) + "px" } : null }, t.title),
						h("span", { className: "tc-minibar", "aria-hidden": "true" }, h("span", { className: "tc-minibar-fill", style: { width: Math.max(0, Math.min(100, percent)) + "%" } })),
						h("span", { className: "tc-tasks-pct" }, percent + "%"),
						h("span", { className: "tc-tasks-status is-" + slug, title: "任务状态：" + (t.statusTag || t.status) }, t.statusTag || t.status),
						props.showGoal ? h("span", { className: "tc-tasks-goal", title: "所属目标" }, t.goalId || "未归属") : null,
						props.showGoal && t.goalId ? h("span", { className: "tc-tasks-goal-own " + (taskGoalOwn ? "own" : "other"), title: taskGoalOwn ? "本会话的目标" : "其他会话的目标" }, taskGoalOwn ? "本会话" : "其他会话") : null,
						units ? h("span", { className: "tc-tasks-units" }, units) : null,
						h("span", { className: "tc-tasks-meta", title: "挂钟时长" }, "挂钟 " + fmtDur(t.wallMs)),
						h("span", { className: "tc-tasks-meta", title: "有效工时" }, "有效 " + fmtDur(t.effectiveMs))),
					canClaimTask(t, props.sessionId) ? h("div", { className: "tc-row-actions" },
						h("button", { type: "button", className: "tc-btn primary tc-tasks-claim-compact", onClick: function () { props.onClaim(t); } }, "接手")) : null),
				expanded ? h("div", { className: "tc-tasks-detail" }, detailChildren) : null);
		}

		function TimelineView(props) {
			var data = props.data;
			var tasks = tasksOf(data);
			var byId = {}; var goalsById = {};
			for (var i = 0; i < tasks.length; i++) byId[tasks[i].id] = tasks[i];
			var gs = goalsOf(data);
			for (var gi = 0; gi < gs.length; gi++) goalsById[gs[gi].id] = gs[gi];
			var raw = (data && Array.isArray(data.events) ? data.events : []).slice();
			var withEvents = {};
			for (var e = 0; e < raw.length; e++) { if (raw[e] && raw[e].taskId) withEvents[raw[e].taskId] = true; }
			for (var ti = 0; ti < tasks.length; ti++) {
				var t = tasks[ti];
				if (withEvents[t.id]) continue;
				if (t.createdAt) raw.push({ id: "inferred-created-" + t.id, at: t.createdAt, type: "task_created", taskId: t.id, goalId: t.goalId || null, inferred: true });
				if (t.status === "完成" && t.doneAt) raw.push({ id: "inferred-done-" + t.id, at: t.doneAt, type: "task_status_changed", taskId: t.id, goalId: t.goalId || null, statusAfter: "完成", progressAfter: 100, inferred: true });
			}
			raw = raw.filter(function (ev) { return ev && isFinite(new Date(ev.at).getTime()); });
			if (raw.length === 0) {
				return h("div", { className: "tc-tasks-empty" }, "暂无时间脉络：任务开始、进度、备注、工作段与完成都会按时间出现在这里。");
			}
			raw.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
			var groups = []; var groupMap = {};
			for (var r = 0; r < raw.length; r++) {
				var key = localDateKey(raw[r].at);
				if (!groupMap[key]) { groupMap[key] = { key: key, items: [] }; groups.push(groupMap[key]); }
				groupMap[key].items.push(raw[r]);
			}
			groups.sort(function (a, b) { return b.key.localeCompare(a.key); });
			var nodes = [];
			for (var g = 0; g < groups.length; g++) {
				var grp = groups[g]; var dayNodes = [h("div", { key: "dt-" + grp.key, className: "tc-timeline-day-title" }, dateTitle(grp.key))];
				for (var k = 0; k < grp.items.length; k++) {
					var ev = grp.items[k];
					if (k > 0) {
						var newer = new Date(grp.items[k - 1].at).getTime(), older = new Date(ev.at).getTime();
						var gap = newer - older;
						if (gap >= 15 * 60000) dayNodes.push(h("div", { key: "gap-" + k, className: "tc-tasks-gap" }, "休止 " + fmtDur(gap)));
					}
					var task = ev.taskId ? byId[ev.taskId] : null;
					var title = task ? task.title : (ev.taskId ? ev.taskId : (ev.goalId ? ((goalsById[ev.goalId] && goalsById[ev.goalId].title) || ev.goalId) : "—"));
					var parts = [];
					if (ev.progressBefore || ev.progressAfter) parts.push(progressPairText(ev.progressBefore, ev.progressAfter));
					if (ev.type === "task_status_changed") parts.push((ev.statusBefore || "?") + " → " + (ev.statusAfter || "?"));
					if (ev.type === "work_stopped" && Number.isFinite(ev.durationMs)) parts.push(fmtDur(ev.durationMs));
					if (ev.type === "goal_status_changed") parts.push((ev.statusBefore || "?") + " → " + (ev.statusAfter || "?"));
					if (ev.note) parts.push(ev.note);
					if (ev.evidence) parts.push("凭据：" + ev.evidence);
					if (ev.inferred) parts.push("旧记录·推断");
					dayNodes.push(h("div", { key: ev.id || ("ev-" + k), className: "tc-timeline-row" },
						h("span", { className: "tc-timeline-time" }, clockOf(ev.at)),
						h("span", { className: "tc-timeline-rail", "aria-hidden": "true" }, h("span", { className: "tc-timeline-dot" })),
						h("div", { className: "tc-timeline-card" },
							h("div", { className: "tc-timeline-type" }, eventLabel(ev.type)),
							h("div", { className: "tc-timeline-title" }, title),
							parts.length > 0 ? h("div", { className: "tc-timeline-note" }, parts.join(" · ")) : null)));
				}
				nodes.push(h("div", { key: grp.key, className: "tc-timeline-day" }, dayNodes));
			}
			return h("div", { className: "tc-timeline" }, nodes);
		}

		function ReportView(props) {
			var rep = props.report;
			var period = props.period || "day";
			var head = h("div", { className: "tc-report-head" },
				h("button", { type: "button", className: "tc-btn" + (period === "day" ? " primary" : ""), "aria-pressed": period === "day" ? "true" : "false", onClick: function () { props.onPeriod("day"); } }, "日报"),
				h("button", { type: "button", className: "tc-btn" + (period === "week" ? " primary" : ""), "aria-pressed": period === "week" ? "true" : "false", onClick: function () { props.onPeriod("week"); } }, "周报"),
				h("input", { className: "tc-input", type: "date", "aria-label": "报告日期", value: props.anchor || "", onChange: function (e) { props.onAnchor(e.target.value); } }),
				h("button", { type: "button", className: "tc-btn", onClick: props.onRefresh }, "刷新"));
			if (props.loading && !rep) return h("div", { className: "tc-report" }, head, h("div", { className: "tc-tasks-empty" }, "正在生成本地报告…"));
			if (!rep) return h("div", { className: "tc-report" }, head, h("div", { className: "tc-msg error" }, "报告不可得：" + String(props.error || "尚未加载")));
			if (rep.ok === false) return h("div", { className: "tc-report" }, head, h("div", { className: "tc-msg error" }, "报告失败：" + String(rep.error || "参数非法")));
			var s = rep.summary || {}; var sec = rep.sections || {}; var rng = rep.range || {};
			var completed = Array.isArray(sec.completed) ? sec.completed : [];
			var progressed = Array.isArray(sec.progressed) ? sec.progressed : [];
			var blocked = Array.isArray(sec.blocked) ? sec.blocked : [];
			var decisions = Array.isArray(sec.decisions) ? sec.decisions : [];
			var next = Array.isArray(sec.next) ? sec.next : [];
			var goals = Array.isArray(rep.goals) ? rep.goals : [];
			var empty = (s.completedCount || 0) === 0 && (s.progressedCount || 0) === 0 && (s.blockedCount || 0) === 0 && (s.effectiveMs || 0) === 0;
			return h("div", { className: "tc-report" },
				head,
				h("div", { className: "tc-tasks-note" }, rng.label + " · " + (rng.from || "?") + " ~ " + (rng.to || "?") + "（本地时区自然日/周）"),
				empty ? h("div", { className: "tc-tasks-empty", "data-testid": "report-empty" }, "本期无活动（空时间窗）：没有事件、没有工作段、没有里程碑——不编造活动。") : null,
				h("div", { className: "tc-report-kpis" },
					h("div", { className: "tc-kpi" }, h("span", { className: "tc-kpi-value" }, String(s.completedCount || 0)), h("span", { className: "tc-kpi-label" }, "完成")),
					h("div", { className: "tc-kpi" }, h("span", { className: "tc-kpi-value" }, String(s.progressedCount || 0)), h("span", { className: "tc-kpi-label" }, "有进展")),
					h("div", { className: "tc-kpi" }, h("span", { className: "tc-kpi-value" }, String(s.blockedCount || 0)), h("span", { className: "tc-kpi-label" }, "卡住")),
					h("div", { className: "tc-kpi" }, h("span", { className: "tc-kpi-value" }, fmtDur(s.effectiveMs || 0)), h("span", { className: "tc-kpi-label" }, "有效工时"))),
				h("div", { className: "tc-report-sec" },
					h("h3", null, "完成了"),
					completed.length === 0 ? h("div", { className: "tc-report-item sub" }, "（无）") : completed.map(function (c, i) {
						return h("div", { key: "c-" + i, className: "tc-report-item" }, "〔" + (c.goalTitle || "未归属") + "〕" + c.taskId + " " + c.title + (c.inferred ? "（旧记录·推断）" : "") + (c.evidence ? " — 凭据：" + c.evidence : ""));
					})),
				h("div", { className: "tc-report-sec" },
					h("h3", null, "有进展"),
					progressed.length === 0 ? h("div", { className: "tc-report-item sub" }, "（无）") : progressed.map(function (p, i) {
						var a = p.before ? p.before.done + "/" + p.before.total : "?";
						var b = p.after ? p.after.done + "/" + p.after.total : "?";
						return h("div", { key: "p-" + i, className: "tc-report-item" }, "〔" + (p.goalTitle || "未归属") + "〕" + p.taskId + " " + p.title + "：" + a + " → " + b + "（" + p.count + " 次记录）" + (p.notes && p.notes.length ? " — " + p.notes.join("；") : ""));
					})),
				h("div", { className: "tc-report-sec" },
					h("h3", null, "卡住 · 待决策"),
					blocked.length === 0 && decisions.length === 0 ? h("div", { className: "tc-report-item sub" }, "（无）") : null,
					blocked.map(function (bl, i) { return h("div", { key: "b-" + i, className: "tc-report-item" }, "卡住 " + bl.taskId + " " + bl.title + (bl.reason ? "：" + bl.reason : "") + (bl.current ? "（当前仍卡住）" : "")); }),
					decisions.map(function (d, i) { return h("div", { key: "d-" + i, className: "tc-report-item" }, "待决策 " + d.taskId + " " + d.title + "（" + d.status + "）"); })),
				h("div", { className: "tc-report-sec" },
					h("h3", null, "下一步"),
					next.length === 0 ? h("div", { className: "tc-report-item sub" }, "（无）") : next.map(function (n, i) {
						return h("div", { key: "n-" + i, className: "tc-report-item" }, "〔" + (n.goalTitle || "未归属") + "〕" + n.taskId + " " + n.title + "（" + n.status + "，" + (n.percent || 0) + "%）" + (n.blockedReason ? " — 卡在：" + n.blockedReason : ""));
					})),
				h("div", { className: "tc-report-sec" },
					h("h3", null, "按目标汇总"),
					goals.length === 0 ? h("div", { className: "tc-report-item sub" }, "（无目标）") : goals.map(function (g, i) {
						var pct = g.percent === null || g.percent === undefined ? "尚无任务" : g.percent + "%";
						var pp = g.periodProgress && typeof g.periodProgress === "object" ? g.periodProgress : null;
						var ppText = "";
						if (pp && pp.count > 0) {
							ppText = pp.before && pp.after && typeof pp.delta === "number"
								? "；本期进展 " + pp.before.done + "/" + pp.before.total + " → " + pp.after.done + "/" + pp.after.total + "（" + (pp.delta > 0 ? "+" : "") + pp.delta + " 个百分点，" + pp.count + " 次记录）"
								: "；本期进展记录 " + pp.count + " 次";
						}
						return h("div", { key: "g-" + i, className: "tc-report-item" }, g.title + "（" + g.status + "）：" + pct + "，" + g.doneTasks + "/" + g.totalTasks + " 项完成；挂钟跨度 " + fmtDur(g.wallSpanMs) + "；有效工时合计 " + fmtDur(g.effectiveMsTotal) + "（并行任务各自计，可能重叠）" + ppText);
					})),
				h("div", { className: "tc-tasks-actions" },
					h("button", { type: "button", className: "tc-btn primary", onClick: function () { props.onCopy(rep.markdown || ""); } }, "复制 Markdown"),
					h("button", { type: "button", className: "tc-btn", onClick: function () { props.onExport(rep.markdown || ""); } }, "导出 .md")),
				h("div", { className: "tc-tasks-note" }, "事实由台账事件即时计算，不存文件；模型可读取同源事实来写总结；导出后无后台任务。"));
		}

		function resolvePaneSessionId(props) {
			if (!props || typeof props !== "object") return null;
			var cand = props.sessionId || (props.scope && props.scope.sessionId) || (props.hookContext && props.hookContext.sessionId) || (props.session && props.session.id) || null;
			if (cand) return String(cand);
			try {
				var hc = props.hookContext;
				if (hc && typeof hc.useStore === "function") {
					var st = hc.useStore();
					var snap = st && typeof st.getSnapshot === "function" ? st.getSnapshot() : st;
					if (snap && typeof snap === "object") return snap.sessionId || snap.activeSessionId || (snap.selected && snap.selected.sessionId) || null;
				}
			} catch (e) {}
			return null;
		}

		function TasksPanel(props) {
			var pp = props || {};
			var sessionId = (pp.sessionId || (pp.scope && pp.scope.sessionId) || resolvePaneSessionId(pp) || null);
			var visible = !(pp && pp.visible === false);
			var st = useState({ loading: true, data: null, error: null }); var state = st[0], setState = st[1];
			var nt = useState(null); var notice = nt[0], setNotice = nt[1];
			var mn = useState(""); var manual = mn[0], setManual = mn[1];
			var sc = useState(null); var scopeKey = sc[0], setScopeKey = sc[1];
			var sg = useState(null); var selectedGoalId = sg[0], setSelectedGoalId = sg[1];
			var gm = useState(false); var goalMenuOpen = gm[0], setGoalMenuOpen = gm[1];
			var gc = useState(new Set(["已完成", "已归档"])); var goalGroupsCollapsed = gc[0], setGoalGroupsCollapsed = gc[1];
			var at = useState("tasks"); var activeTab = at[0], setActiveTab = at[1];
			var af = useState("all"); var activeFilter = af[0], setActiveFilter = af[1];
			var er = useState(new Set()); var expandedRowIds = er[0], setExpandedRowIds = er[1];
			var di = useState(null); var detailId = di[0], setDetailId = di[1];
			var cg = useState(new Set(["done"])); var collapsedGroups = cg[0], setCollapsedGroups = cg[1];
			var ed = useState(null); var editingGoal = ed[0], setEditingGoal = ed[1];
			var rp = useState("day"); var reportPeriod = rp[0], setReportPeriod = rp[1];
			var ra = useState(""); var reportAnchor = ra[0], setReportAnchor = ra[1];
			var rd = useState({ loading: false, data: null, error: null }); var reportState = rd[0], setReportState = rd[1];
			var dx = useState(false); var driftExpanded = dx[0], setDriftExpanded = dx[1];
			// t-55：刷新/轮询共用请求序号（旧慢响应不覆盖新响应）；刷新中给按钮可见反馈并禁用重复点击。
			var rf = useState(false); var refreshing = rf[0], setRefreshing = rf[1];
			var reqSeqRef = useRef(0);

			var load = useCallback(function () {
				var seq = ++reqSeqRef.current;
				setRefreshing(true);
				fetchTasks(sessionId).then(function (d) {
					if (seq !== reqSeqRef.current) return; // 过期响应丢弃
					setRefreshing(false);
					if (d && d.ok !== false) setState({ loading: false, data: d, error: null });
					else setState({ loading: false, data: null, error: (d && d.error) || "配置 API 不可用" });
				}, function (e) {
					if (seq !== reqSeqRef.current) return;
					setRefreshing(false);
					setState({ loading: false, data: null, error: String((e && e.message) || e) });
				});
			}, [sessionId]);
			var loadReport = function (period, anchor) {
				if (!sessionId) { setReportState({ loading: false, data: null, error: "缺少会话 id" }); return; }
				setReportState(function (prev) { return { loading: true, data: prev && prev.data ? prev.data : null, error: null }; });
				var path = "/tasks/report?sessionId=" + encodeURIComponent(sessionId) + "&period=" + encodeURIComponent(period || reportPeriod || "day");
				if (anchor) path += "&anchor=" + encodeURIComponent(anchor);
				apiCall("GET", path).then(function (d) {
					if (d && d.ok !== false) setReportState({ loading: false, data: d, error: null });
					else setReportState({ loading: false, data: null, error: (d && d.error) || "报告不可得" });
				}, function (e) { setReportState({ loading: false, data: null, error: String((e && e.message) || e) }); });
			};
			useEffect(function () { if (visible) load(); }, [visible, sessionId]);
			useEffect(function () {
				if (!visible) return undefined;
				var t = setInterval(load, TASKS_POLL_MS);
				return function () { clearInterval(t); };
			}, [visible, sessionId]);

			var data = state.data;
			var applyPayload = function (resp) {
				if (resp && resp.ok !== false && resp.generatedFrom === "readTasksView") {
					setState({ loading: false, data: resp, error: null });
					setNotice(null);
					return true;
				}
				// 没有实际字段变化（例如编辑目标后原样保存）：写门以 no-fields 拒绝且零写入是正确的；
				// 对用户是中性提示（不是红色拒写错误）。写门行为不变。
				if (resp && resp.ok === false && resp.code === "no-fields") {
					setNotice({ kind: "info", text: "没有任何变化，已跳过写入" });
					return false;
				}
				var why = String((resp && (resp.text || resp.error)) || "写入失败");
				setNotice({ kind: "error", text: "写入被拒（未改变台账）：" + why });
				load();
				return false;
			};
			var onAction = function (payload) {
				var body = { sessionId: sessionId || "" };
				for (var k in payload) { if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k]; }
				if (data && body.expectedRev === undefined) body.expectedRev = data.rev;
				return postTaskAction(sessionId, body).then(function (resp) { applyPayload(resp); return resp; });
			};
			var onClaim = function (t) {
				if (!t || !t.id) return;
				claimTask(sessionId, t.id).then(function (resp) {
					if (!applyPayload(resp)) {
						var why = String((resp && (resp.text || resp.error)) || "接手失败");
						copyOrShow("/task_claim " + t.id + " —— " + why, setManual);
					}
				}, function (e) { setNotice({ kind: "error", text: "接手被拒：" + String((e && e.message) || e) }); load(); });
			};
			var onGoalSubmit = function (payload, isNew) {
				var body = {};
				for (var k in payload) { if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k]; }
				if (data && body.expectedRev === undefined) body.expectedRev = data.rev;
				postTaskAction(sessionId, body).then(function (resp) {
					if (applyPayload(resp)) {
						setEditingGoal(null);
						if (isNew && resp.result && resp.result.id) setSelectedGoalId(resp.result.id);
					}
				});
			};
			var onCopy = useCallback(function (text) { copyOrShow(String(text || ""), setManual); }, []);
			var onSideChat = function (t) {
				onCopy(buildPromptFor(t));
				setDetailId(t.id);
				var opened = openSideChatTab();
				setNotice({ kind: "error", text: opened ? "已打开侧边会话并复制话术，可粘贴发送。" : "当前没有 better-sidebar 侧边会话：已复制话术，请手动打开侧边对话粘贴。" });
			};
			var onExport = function (md) {
				var fname = "thincoder-report-" + (reportPeriod || "day") + "-" + localDateKey(Date.now()) + ".md";
				if (!exportMarkdownFile(md, fname)) setNotice({ kind: "error", text: "导出失败：当前环境不支持浏览器 Blob 下载。" });
			};
			var onPeriod = function (p) { setReportPeriod(p); loadReport(p, reportAnchor); };
			var onAnchor = function (v) { setReportAnchor(v); if (v) loadReport(reportPeriod, v); };
			var onScope = function (k) {
				setScopeKey(k); setActiveFilter("all"); setExpandedRowIds(new Set()); setDetailId(null); setCollapsedGroups(new Set(["done"]));
			};
			var toggleRow = function (id) { var n = new Set(expandedRowIds); if (n.has(id)) n.delete(id); else n.add(id); setExpandedRowIds(n); };
			var toggleGroup = function (key) { var n = new Set(collapsedGroups); if (n.has(key)) n.delete(key); else n.add(key); setCollapsedGroups(n); };
			var toggleGoalGroup = function (status) { var n = new Set(goalGroupsCollapsed); if (n.has(status)) n.delete(status); else n.add(status); setGoalGroupsCollapsed(n); };

			var rootHead = h("div", { className: "tc-tasks-head" },
				h("div", { className: "tc-tasks-titlebar" },
					h("span", { className: "tc-tasks-brand" }, "工作台账"),
					data ? h("span", { className: "tc-tasks-rev" }, "rev " + String(data.rev || 0)) : null),
				h("div", { className: "tc-tasks-actions" },
					data && data.mode !== "off" ? h("div", { className: "tc-tasks-scopes", role: "group", "aria-label": "范围切换" },
						[{ key: "all", title: "全部" }, { key: "mine", title: "本会话" }, { key: "claimable", title: "待接手" }].map(function (s) {
							var activeScopeNow = scopeKey || (data && data.defaultScope) || (sessionId ? "mine" : "all");
							var scArr = Array.isArray(data.scopes) ? data.scopes : []; var scCount = null; for (var sci = 0; sci < scArr.length; sci++) { if (scArr[sci] && scArr[sci].key === s.key && Number.isFinite(scArr[sci].count)) scCount = scArr[sci].count; } return h("button", { key: s.key, type: "button", className: "tc-scope-btn" + (activeScopeNow === s.key ? " active" : ""), "aria-pressed": activeScopeNow === s.key ? "true" : "false", onClick: function () { onScope(s.key); } }, s.title + (scCount === null ? "" : "（共 " + scCount + " 条）"));
						})) : null,
					h("button", { type: "button", className: "tc-btn", "data-testid": "tasks-refresh", disabled: refreshing, onClick: function () { load(); } }, refreshing ? "刷新中…" : "刷新")));
			if (!data) {
				return h("div", { className: "tc-tasks" }, rootHead,
					state.error ? h("div", { className: "tc-msg error" }, "工作台账数据不可得：" + state.error) : h("div", { className: "tc-tasks-empty" }, "加载中…"));
			}
			if (data.mode === "off") {
				return h("div", { className: "tc-tasks" }, rootHead, h("div", { className: "tc-msg" }, data.offNote || "个人任务台账已关闭（ledger.mode=off）"),
					h("div", { className: "tc-tasks-body" }, h(DriftBlock, { drift: data.drift, goals: data.goals, sessionId: sessionId, expanded: driftExpanded, onToggle: function () { setDriftExpanded(!driftExpanded); } })));
			}
			var activeScope = scopeKey || data.defaultScope || (sessionId ? "mine" : "all");
			var allTasks = tasksOf(data);
			var allGoals = goalsOf(data);
			// t-55：默认视图改为「全部目标」——本会话默认直接看到自己名下跨目标 + 未归属的全部任务；
			// 待接手/全部 scope 同类。目标降级为可选聚焦筛选（仍保留目标卡片与目标管理）。
			var selected = selectedGoalId;
			if (selected === null || selected === undefined || selected === "") selected = ALL_GOALS;
			if (selected !== ALL_GOALS && selected !== UNASSIGNED_GOAL && !allGoals.some(function (g) { return g.id === selected; })) selected = ALL_GOALS;
			var selectedIsAll = selected === ALL_GOALS;
			var primaryInfo = selectedIsAll ? primarySessionGoal(data, sessionId) : { goal: null, via: "specific" };
			var cardGoalId = selectedIsAll ? (primaryInfo.goal ? primaryInfo.goal.id : UNASSIGNED_GOAL) : selected;
			var selectedGoal = cardGoalId === UNASSIGNED_GOAL ? null : (allGoals.filter(function (g) { return g.id === cardGoalId; })[0] || null);
			var goalTasksAll = cardGoalId === UNASSIGNED_GOAL ? allTasks.filter(function (t) { return !t.goalId; }) : allTasks.filter(function (t) { return t.goalId === cardGoalId; });
			var pseudoGoal = null;
			if (cardGoalId === UNASSIGNED_GOAL) {
				var roots = goalTasksAll.filter(function (t) { return !t.parentId; });
				// 挂钟跨度（spanMs）与根任务权重和（sumW）是两种量：分开累计，绝不互相污染。
				var wp = 0, spanMs = 0, sumW = 0; var starts = [], ends = [], eff = 0, anyOpen = false;
				for (var i = 0; i < goalTasksAll.length; i++) {
					var tt = goalTasksAll[i];
					eff += Number(tt.effectiveMs) || 0;
					if (tt.startedAt && isFinite(new Date(tt.startedAt).getTime())) starts.push(new Date(tt.startedAt).getTime());
					if (tt.status === "完成" && tt.doneAt && isFinite(new Date(tt.doneAt).getTime())) ends.push(new Date(tt.doneAt).getTime());
					if (tt.startedAt && tt.status !== "完成") anyOpen = true;
				}
				if (starts.length > 0) {
					var minS = Math.min.apply(null, starts);
					var maxE = anyOpen ? Date.now() : (ends.length > 0 ? Math.max.apply(null, ends) : minS);
					spanMs = Math.max(0, maxE - minS);
				}
				for (var rI = 0; rI < roots.length; rI++) {
					var w = Number.isFinite(roots[rI].weight) && roots[rI].weight > 0 ? roots[rI].weight : 1;
					wp += w * ((Number.isFinite(roots[rI].percent) ? roots[rI].percent : 0) / 100); sumW += w;
				}
				var pseudoPct = roots.length === 0 ? null : (roots.every(function (x) { return x.status === "完成"; }) ? 100 : Math.min(99, Math.round((wp / sumW) * 100)));
				if (pseudoPct === 100 && !roots.every(function (x) { return x.status === "完成"; })) pseudoPct = 99;
				pseudoGoal = {
					id: UNASSIGNED_GOAL, title: "未归属", description: "尚未挂靠到目标的任务。", status: "未归属",
					progress: { percent: pseudoPct, doneTasks: goalTasksAll.filter(function (x) { return x.status === "完成"; }).length, totalTasks: goalTasksAll.length },
					wallSpanMs: spanMs, effectiveMsTotal: eff, updatedAt: null, source: null,
				};
			}
			var goalForCard = cardGoalId === UNASSIGNED_GOAL ? pseudoGoal : (selectedGoal || null);
			var cardCaption = null;
			if (selectedIsAll) {
				if (primaryInfo.via === "host" && primaryInfo.goal) cardCaption = "全部目标视图：下方列出当前范围所有目标与未归属的任务；本会话的目标以「本会话」徽标标注；卡片显示与防漂移状态区对齐的当前会话执行目标（" + primaryInfo.goal.id + "）。";
				else if (primaryInfo.via === "own" && primaryInfo.goal) cardCaption = "全部目标视图：下方列出当前范围所有目标与未归属的任务；本会话的目标以「本会话」徽标标注；卡片显示当前会话最近更新的进行中目标（" + primaryInfo.goal.id + "）。";
				else cardCaption = "全部目标视图：下方列出当前范围所有任务（含未归属与跨目标）；本会话的目标以「本会话」徽标标注。";
			}
			var scoped = allTasks.filter(function (t) {
				var goalOk = selectedIsAll ? true : (selected === UNASSIGNED_GOAL ? !t.goalId : t.goalId === selected);
				return goalOk && taskInScope(t, activeScope, sessionId);
			});
			// v3 筛选 chips 计数（US-2 / 设计 §6.2）：每次渲染从当前目标 + 当前范围的 scoped 快照按**同一筛选谓词**派生；
			// 不用后端 statusCounts（粒度不同，且交叉筛选可重叠）；all = scoped.length；不新增持久字段。
			var filterCounts = {};
			TASKS_STATUS_FILTERS.forEach(function (f) {
				filterCounts[f.key] = f.key === "all" ? scoped.length : scoped.filter(function (t) { return taskMatchesFilter(t, f.key, sessionId); }).length;
			});
			var filtered = scoped.filter(function (t) { return taskMatchesFilter(t, activeFilter, sessionId); });
			var activeFiltered = filtered.filter(function (t) { return t.status !== "完成"; });
			var doneFiltered = filtered.filter(function (t) { return t.status === "完成"; });
			var orderedActive = orderTasksTree(sortTasksByTimeline(activeFiltered));
			var orderedDone = orderTasksTree(sortTasksByTimeline(doneFiltered));

			// t-54：目标菜单计数 = 当前 scope（全部/本会话/待接手）下各目标与未归属的任务数；独立于状态筛选。
			var scopeTasksAll = allTasks.filter(function (t) { return taskInScope(t, activeScope, sessionId); });
			var goalTaskCounts = {};
			var unassignedScopedAll = [];
			for (var sti = 0; sti < scopeTasksAll.length; sti++) {
				var stt = scopeTasksAll[sti];
				if (stt && stt.goalId) goalTaskCounts[stt.goalId] = (goalTaskCounts[stt.goalId] || 0) + 1;
				else if (stt) unassignedScopedAll.push(stt);
			}

			var goalPickerNodes = [];
			goalPickerNodes.push(h("button", {
				key: "pick-toggle", type: "button", className: "tc-goalpick-btn", "aria-haspopup": "listbox", "aria-expanded": goalMenuOpen ? "true" : "false",
				onClick: function () { setGoalMenuOpen(!goalMenuOpen); },
			}, h("span", null, "目标：" + (selectedIsAll ? "全部目标" : (selected === UNASSIGNED_GOAL ? "未归属" : (goalForCard ? goalForCard.title : "未归属")))), h("span", { className: "meta" }, goalMenuOpen ? "▾" : "▸")));
			if (goalMenuOpen) {
				var menuNodes = [];
				menuNodes.push(h("button", {
					key: "all-goals", type: "button", role: "option", "aria-selected": selectedIsAll ? "true" : "false",
					className: "tc-goalitem" + (selectedIsAll ? " active" : ""),
					onClick: function () { setSelectedGoalId(ALL_GOALS); setGoalMenuOpen(false); setEditingGoal(null); },
				},
					h("span", { className: "tc-goalitem-title", title: "当前范围内的全部目标与未归属任务" }, "全部目标"),
					h("span", { className: "tc-goalitem-count", title: "当前范围的任务数" }, scopeTasksAll.length + " 条")));
				for (var ggi = 0; ggi < TASKS_GOAL_GROUPS.length; ggi++) {
					var stName = TASKS_GOAL_GROUPS[ggi];
					var arr = allGoals.filter(function (g) { return g.status === stName; });
					var collapsedG = goalGroupsCollapsed.has(stName);
					menuNodes.push(h("button", {
						key: "ggh-" + stName, type: "button", className: "tc-goalgroup-head", "aria-expanded": collapsedG ? "false" : "true",
						onClick: function () { toggleGoalGroup(stName); },
					}, h("span", null, stName + "（" + arr.length + "）"), h("span", null, collapsedG ? "▸" : "▾")));
					if (!collapsedG) {
						for (var gi2 = 0; gi2 < arr.length; gi2++) {
							(function (g) {
								var ownNow = !!sessionId && goalBelongsToSession(g, sessionId);
								menuNodes.push(h("button", {
									key: "goal-" + g.id, type: "button", role: "option", "aria-selected": selected === g.id ? "true" : "false",
									className: "tc-goalitem" + (selected === g.id ? " active" : ""),
									onClick: function () { setSelectedGoalId(g.id); setGoalMenuOpen(false); setEditingGoal(null); },
								},
									h("span", { className: "tc-goalitem-title", title: g.title }, g.title),
									sessionId ? h("span", { className: "tc-goalitem-own " + (ownNow ? "own" : "other"), title: ownNow ? "本会话的目标" : "其他会话的目标" }, ownNow ? "本会话" : "其他会话") : null,
									h("span", { className: "tc-goalitem-count", title: "当前范围的任务数" }, String(goalTaskCounts[g.id] || 0) + " 条")));
							})(arr[gi2]);
						}
					}
				}
				menuNodes.push(h("button", { key: "unassigned", type: "button", className: "tc-goalitem" + (selected === UNASSIGNED_GOAL ? " active" : ""), onClick: function () { setSelectedGoalId(UNASSIGNED_GOAL); setGoalMenuOpen(false); setEditingGoal(null); } },
					h("span", { className: "tc-goalitem-title" }, "未归属"),
					h("span", { className: "tc-goalitem-count", title: "当前范围的任务数" }, unassignedScopedAll.length + " 条")));
				menuNodes.push(h("button", { key: "new-goal", type: "button", className: "tc-goalitem", onClick: function () { setGoalMenuOpen(false); setEditingGoal({ mode: "new" }); } }, "＋ 新建目标"));
				goalPickerNodes.push(h("div", { key: "menu", className: "tc-goalmenu", role: "listbox", "aria-label": "目标列表" }, menuNodes));
			}

			var tabDefs = [{ key: "tasks", label: "任务" }, { key: "timeline", label: "时间脉络" }, { key: "report", label: "报告" }];
			var tabNodes = tabDefs.map(function (td) {
				return h("button", {
					key: td.key, type: "button", role: "tab", id: "tc-tab-" + td.key, className: "tc-tabbtn",
					"aria-selected": activeTab === td.key ? "true" : "false", "aria-controls": "tc-tabpanel-" + td.key,
					onClick: function () {
						setActiveTab(td.key);
						if (td.key === "report") loadReport(reportPeriod, reportAnchor);
					},
				}, td.label);
			});

			var panelNodes = [];
			if (activeTab === "tasks") {
				var filterNodes = TASKS_STATUS_FILTERS.map(function (f) {
					return h("button", {
						key: f.key, type: "button", className: "tc-filter-btn" + (activeFilter === f.key ? " active" : ""),
						"aria-pressed": activeFilter === f.key ? "true" : "false",
						onClick: function () {
							setActiveFilter(f.key);
							// 点任一 chip（含「全部」）都展开已完成组 ⇒ 点后渲染的任务行数恒等于该 chip 显示的计数（默认渲染仍折叠已完成组）。
							var n = new Set(collapsedGroups); n.delete("done"); setCollapsedGroups(n);
						},
					}, f.label + "（" + filterCounts[f.key] + "）");
				});
				panelNodes.push(h("div", { key: "filters", className: "tc-tasks-filters", role: "group", "aria-label": "按状态筛选" }, filterNodes));
				var scopedActiveWork = scoped.filter(function (t) { return t && t.status !== "完成" && t.kind === "work" && t.status !== "卡住"; });
				panelNodes.push(h("div", { key: "active-summary", className: "tc-tasks-note", "data-testid": "active-summary" }, activeBreakdownText(scopedActiveWork)));
				var unassignedMatching = unassignedScopedAll.filter(function (t) { return taskMatchesFilter(t, activeFilter, sessionId); });
				var showUnassignedHint = selected !== ALL_GOALS && selected !== UNASSIGNED_GOAL && scoped.length === 0 && unassignedMatching.length > 0;
				var bodyNodes = [];
				if (allTasks.length === 0) {
					// 读失败降级（malformed:true）时任务为空不代表账本为空：上方已给出带 trace 的警告，不再误报空账本。
					if (data.malformed !== true) {
						bodyNodes.push(h("div", { key: "empty-ledger", className: "tc-tasks-empty" }, "台账还是空的：让模型用 task_add 记一条，或新建目标后把任务挂上来。"));
					}
				} else if (filtered.length === 0) {
					if (scoped.length === 0) bodyNodes.push(h("div", { key: "empty-goal", className: "tc-tasks-empty" }, "这个范围下还没有任务。"));
					else {
						var flabel = (TASKS_STATUS_FILTERS.filter(function (f) { return f.key === activeFilter; })[0] || {}).label || activeFilter;
						bodyNodes.push(h("div", { key: "empty-filter", className: "tc-tasks-empty" }, "当前筛选无匹配：没有符合「" + flabel + "」的任务。"));
					}
				} else {
					for (var ai = 0; ai < orderedActive.length; ai++) {
						var row = orderedActive[ai];
						bodyNodes.push(h(TaskRow, {
							key: row.task.id, task: row.task, depth: row.depth, data: data, sessionId: sessionId,
							showGoal: selectedIsAll,
							expanded: expandedRowIds.has(row.task.id), detailOpen: detailId === row.task.id,
							onToggle: toggleRow, onClaim: onClaim, onAction: onAction, onCopy: onCopy, onSideChat: onSideChat,
						}));
					}
					if (orderedDone.length > 0) {
						var doneCollapsed = collapsedGroups.has("done") && activeFilter !== "done";
						var doneChildren = [h("button", {
							key: "done-toggle", type: "button", className: "tc-tasks-group-toggle", "aria-expanded": doneCollapsed ? "false" : "true",
							onClick: function () { toggleGroup("done"); },
						}, h("span", null, (doneCollapsed ? "▸ " : "▾ ") + "已完成（" + orderedDone.length + "）"))];
						if (!doneCollapsed) {
							for (var di2 = 0; di2 < orderedDone.length; di2++) {
								var dr = orderedDone[di2];
								doneChildren.push(h(TaskRow, {
									key: dr.task.id, task: dr.task, depth: dr.depth, data: data, sessionId: sessionId,
									showGoal: selectedIsAll,
									expanded: expandedRowIds.has(dr.task.id), detailOpen: detailId === dr.task.id,
									onToggle: toggleRow, onClaim: onClaim, onAction: onAction, onCopy: onCopy, onSideChat: onSideChat,
								}));
							}
						}
						bodyNodes.push(h("div", { key: "done-group", className: "tc-tasks-group" }, doneChildren));
					}
				}
				if (showUnassignedHint) {
					bodyNodes.push(h("div", { key: "unassigned-hint", className: "tc-unassigned-hint", "data-testid": "unassigned-hint", role: "status" },
						h("span", { className: "tc-unassigned-hint-text" }, "当前目标在当前范围下暂无任务；另有 " + unassignedMatching.length + " 条未归属任务。"),
						h("button", {
							type: "button", className: "tc-btn tc-unassigned-hint-btn",
							onClick: function () { setSelectedGoalId(UNASSIGNED_GOAL); setGoalMenuOpen(false); setEditingGoal(null); },
						}, "查看未归属")));
				}
				panelNodes.push(h("div", { key: "body", className: "tc-tasks-body" }, bodyNodes));
			} else if (activeTab === "timeline") {
				panelNodes.push(h(TimelineView, { key: "timeline", data: data }));
			} else {
				panelNodes.push(h(ReportView, {
					key: "report", report: reportState.data, loading: reportState.loading, error: reportState.error,
					period: reportPeriod, anchor: reportAnchor,
					onPeriod: onPeriod, onAnchor: onAnchor, onRefresh: function () { loadReport(reportPeriod, reportAnchor); },
					onCopy: onCopy, onExport: onExport,
				}));
			}

			var editingNodes = null;
			if (editingGoal) {
				editingNodes = h(GoalForm, {
					key: "goal-form", goal: editingGoal.mode === "edit" ? selectedGoal : null,
					onSubmit: onGoalSubmit, onCancel: function () { setEditingGoal(null); },
				});
			}

			var malformedNode = data.malformed === true
				? h("div", { key: "malformed-warning", className: "tc-msg error", role: "alert", "data-testid": "malformed-warning" },
					"台账读取降级：" + String(data.trace || "原因未知"))
				: null;
			return h("div", { className: "tc-tasks" },
				rootHead,
				malformedNode,
				notice ? h("div", { className: "tc-msg " + notice.kind, role: notice.kind === "error" ? "alert" : "status" }, notice.text) : null,
				state.error ? h("div", { className: "tc-msg error" }, "工作台账刷新失败：" + state.error) : null,
				h("div", { className: "tc-tasks-scroll" },
					h("div", { className: "tc-goalpick" }, goalPickerNodes),
					h(GoalCard, {
						goal: goalForCard, goalTasks: goalTasksAll, caption: cardCaption,
						onNew: function () { setEditingGoal({ mode: "new" }); },
						onEdit: function () { if (selectedGoal) setEditingGoal({ mode: "edit", id: selectedGoal.id }); },
					}),
					editingNodes,
					h("div", { className: "tc-tablist", role: "tablist", "aria-label": "工作台账视图" }, tabNodes),
					h("div", { className: "tc-tasks-panel", role: "tabpanel", id: "tc-tabpanel-" + activeTab, "aria-labelledby": "tc-tab-" + activeTab }, panelNodes),
					h(DriftBlock, { drift: data.drift, goals: data.goals, sessionId: sessionId, expanded: driftExpanded, onToggle: function () { setDriftExpanded(!driftExpanded); } }),
					manual ? h("div", { className: "tc-tasks-manual" },
						h("div", { className: "tc-tasks-note" }, "剪贴板不可用：下面是可选中文本，请手动复制。"),
						h("pre", { className: "tc-cmd" }, manual),
						h("button", { type: "button", className: "tc-btn", onClick: function () { setManual(""); } }, "知道了")) : null));
		}

		/** 原生右栏槽位包装：把宿主/槽位 props 里的 session id 归一后交给同一个 TasksPanel。 */
		function NativeTasksPane(props) {
			var sid = resolvePaneSessionId(props);
			return h(TasksPanel, { sessionId: sid, scope: { sessionId: sid }, visible: true });
		}
		//#endregion


		var inject = ["slots", "connection"];

		function apply(ctx) {
			// 评审 #9：style 生命周期跟踪——effect dispose 时移除（注释与实现一致）
			var styleTag = ensureStyle();
			var connection = null;
			try { connection = ctx.get("connection"); } catch (e) { connection = null; }
			var api = (connection && connection.api) || null;
			ctx.effect(function () {
				var disposeSlot = ctx.slots.inject("settings.section", function () {
					return ctx.slots.register({
						name: "settings.section",
						id: "thincoder",
						order: 40,
						label: function () { return "Thincoder"; },
						inject: function () { return { api: api }; },
					}, ThincoderPage);
				});
				// —— v3 双挂载器：原生右栏 sidebarRightTabs + sidebar.right.pane.tab；better-sidebar 默认兼容 ——
				// ★ 可选服务一律 ctx.get（绝不进 inject）；有界窗口（24×250ms）内先观察 better-sidebar；
				//   窗口结束一次性定案：有 betterSidebar 只挂 better；否则原生服务+槽位可用只挂原生；都无则保留
				//   会话内 task_list view=board 降级。窗口后迟到服务不改挂，直到插件重载/页面重开；清理走同一 disposer。
				var tabRetryTimer = null;
				var tabRetries = 0;
				var mountKind = null;
				var disposeBetterTab = null;
				var disposeNativeSlot = null;
				var disposeNativeReg = null;
				function tryMountBetter() {
					var betterSidebar = null;
					try { betterSidebar = ctx.get("betterSidebar"); } catch (e2) { betterSidebar = null; }
					if (!betterSidebar || typeof betterSidebar.registerTab !== "function") return false;
					tasksSidebar = betterSidebar;
					disposeBetterTab = betterSidebar.registerTab({
						id: TASKS_TAB_ID,
						title: function () { return "工作台账"; },
						description: function () { return "目标工作台 · 进度 · 时间脉络 · 按需报告"; },
						order: 55,
						single: true,
						component: TasksPanel,
					});
					mountKind = "better";
					try {
						if (typeof betterSidebar.openTab === "function" && !tasksAutoOpened) {
							tasksAutoOpened = true;
							betterSidebar.openTab({ type: TASKS_TAB_ID });
						}
					} catch (e6) {
						try { console.warn("[thincoder-suite] 任务看板 openTab 失败（tab 类型仍已注册，可由侧栏手动打开）：" + (e6 && e6.message ? e6.message : e6)); } catch (e7) { /* noop */ }
					}
					return true;
				}
				function tryMountNative() {
					var svc = null;
					try { svc = ctx.get("sidebarRightTabs"); } catch (eN) { svc = null; }
					if (!svc || typeof svc.register !== "function" || !ctx.slots || typeof ctx.slots.inject !== "function") return false;
					var slotDisp = null;
					try {
						slotDisp = ctx.slots.inject("sidebar.right.pane.tab", function () {
							return ctx.slots.register({
								name: "sidebar.right.pane.tab",
								key: NATIVE_TAB_ID,
								inject: function () { return {}; },
							}, NativeTasksPane);
						});
						var regDisp = svc.register({
							id: NATIVE_TAB_ID,
							kind: NATIVE_TAB_KIND,
							priority: "extension",
							title: function () { return "工作台账"; },
							guide: [{ id: "thincoder-tasks", title: function () { return "工作台账"; }, description: function () { return "目标、进度、时间脉络与按需报告"; }, order: 55 }],
						});
						disposeNativeSlot = slotDisp;
						disposeNativeReg = regDisp;
						mountKind = "native";
						return true;
					} catch (eM) {
						try { if (typeof slotDisp === "function") slotDisp(); } catch (eM2) { /* noop */ }
						disposeNativeSlot = null;
						disposeNativeReg = null;
						try { console.warn("[thincoder-suite] 原生右栏挂载失败（按不可用处理）：" + (eM && eM.message ? eM.message : eM)); } catch (eM3) { /* noop */ }
						return false;
					}
				}
				function finalizeMountDecision() {
					if (mountKind) return;
					if (tryMountNative()) return;
					mountKind = "fallback";
					try { console.warn("[thincoder-suite] better-sidebar 与原生 sidebarRightTabs 均不可用 ⇒ 工作台账保留会话内 task_list view=board 降级"); } catch (eF) { /* noop */ }
				}
				try {
					if (!tryMountBetter()) {
						// better-sidebar 可能比插件晚 provide：在有界窗口内继续观察；窗口结束才一次性定案
						tabRetryTimer = setInterval(function () {
							tabRetries += 1;
							var okNow = false;
							try { okNow = mountKind === "better" || (mountKind === null && tryMountBetter()); } catch (e8) { okNow = false; }
							if (okNow) {
								if (tabRetryTimer) { clearInterval(tabRetryTimer); tabRetryTimer = null; }
								return;
							}
							if (mountKind === null && tabRetries >= TAB_RETRY_MAX) {
								if (tabRetryTimer) { clearInterval(tabRetryTimer); tabRetryTimer = null; }
								finalizeMountDecision();
							}
						}, TAB_RETRY_MS);
					}
				} catch (e3) {
					disposeBetterTab = null;
					tasksSidebar = null;
					try { console.warn("[thincoder-suite] better-sidebar tab 注册失败（继续按原生/降级）：" + (e3 && e3.message ? e3.message : e3)); } catch (e4) { /* noop */ }
					if (!mountKind) finalizeMountDecision();
				}
				return function () {
					try { if (tabRetryTimer) { clearInterval(tabRetryTimer); tabRetryTimer = null; } } catch (e0) { /* noop */ }
					try { if (typeof disposeBetterTab === "function") disposeBetterTab(); } catch (e5) { /* already disposed */ }
					try { if (typeof disposeNativeReg === "function") disposeNativeReg(); } catch (eNR) { /* already disposed */ }
					try { if (typeof disposeNativeSlot === "function") disposeNativeSlot(); } catch (eNS) { /* already disposed */ }
					disposeBetterTab = null; disposeNativeReg = null; disposeNativeSlot = null; tasksSidebar = null; tasksAutoOpened = false;
					try { disposeSlot(); } catch (e) { /* already disposed */ }
					if (styleTag && styleTag.parentNode) styleTag.parentNode.removeChild(styleTag);
				};

			}, "thincoder-suite: settings page");
		}
		//#endregion

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
