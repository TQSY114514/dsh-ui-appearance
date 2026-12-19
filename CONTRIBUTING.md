# Contributing to dsh-ui-appearance / 参与贡献指南

[English](#english) · [简体中文](#简体中文)

---

<a id="简体中文"></a>

## 简体中文

感谢你对 **dsh-ui-appearance**（DeepSeek Harness WebUI & Desktop 外观深度自定义插件）的关注与贡献！在提交 Issue 或 Pull Request 之前，请先阅读本指南与项目根目录的 [`AGENTS.md`](./AGENTS.md)，以提高协作与审阅效率。

### 1. 架构概览与核心红线

动手修改代码前，请务必熟读 [`AGENTS.md`](./AGENTS.md) 中的架构图谱与踩坑备忘：

- **零核心代码改动（Zero Core Modification）**：完全通过官方扩展点（`ctx.theme.overrideTokens()` 主题扩展点 + `settings.section`（兼容旧宿主 `settings.general.item` 回退）设置插槽）实现，严禁侵入或 monkey-patch DSH 宿主本体逻辑。`cordis.patch.yml` 仅作声明式接入。
- **卸载必须 100% 可逆**：任何新增的 CSS 变量、DOM 节点或事件监听必须在 `applier.dispose()` 中完整回收，确保卸载插件后宿主界面逐像素恢复默认。
- **`lib/` 是构建产物，严禁手改**：所有源码均位于 `src/`，构建输出 `lib/` 由 `pnpm prepare` 自动编译生成；新增对外导出必须同步更新 `package.json` 的 `exports` 与类型声明（`src/index.ts` / `types/client.d.ts`）。`scripts/check-host-drift.ts`、`scripts/node-types.d.ts` 与 `tests/check-host-drift.spec.ts` 使用独立的 `tsconfig.scripts.json` 检查（`scripts/verify-pack.ts` 未纳入该配置，直接经 `unrun` 运行）。
- **实时预览契约**：所有设置项调整必须实时生效、无需刷新、无需保存按钮。
- **大文件媒体走 IndexedDB**：背景图片与视频（上限 200MB）统一存入 IndexedDB `dsh-ui-appearance`（对象存储 `images` / `videos`），严禁写入 `localStorage`；旧记录统一在 `src/client/index.ts` 的 `commit()` 成功持久化设置后延迟清理（`queueImageDelete` / `queueVideoDelete`），禁止在写库前提前删除或删除未持有的外部键。
- **深浅模式隔离与 CSS 特异性纪律**：
  - 浅色模式的局部选择器祖先限定必须使用零特异性的 `:where(#root, body)`（严禁使用含 ID 特异性的 `:is(#root, body)` 压过深色模式属性选择器）。
  - 半透明模式下，所有交互悬停态（`--dsw-alias-interactive-bg-hover` 及 `-solid`）必须同步烘焙对应透明度，严禁在半透明表面残留实心 HEX 导致悬停闪烁成实心色块（`hover snapped opaque`）。
  - 侧边栏与输入框卡片的毛玻璃（`backdrop-filter`）必须通过 `::before` 伪元素隔离承载，严禁直接挂载在容器本体上形成 CSS Backdrop Root 裁剪浮层或锁死桌面端 `position: fixed` 标题栏按钮。

### 2. 本地开发与验证流程

本项目使用 **pnpm**（`pnpm@10.34.5`，Node.js `>= 18`；Node 25/26 下运行 `vitest` 请挂 `NODE_OPTIONS=--no-experimental-webstorage`）：

```bash
# 1. 安装依赖（会自动触发 prepare 构建 src/ -> lib/）
pnpm install

# 2. Biome 静态检查（零警告门禁）
pnpm lint

# 3. 类型检查（覆盖 src/、tests/、types/ 与 scripts/check-host-drift.ts）
pnpm typecheck

# 4. 修改代码后重新编译构建产物并校验发布包（ESM 导入 + CJS 沙箱导出）
pnpm prepare && pnpm verify:pack

# 5. 运行单元测试套件（Vitest）与 Chromium 浏览器回归测试（首次需 playwright-core install chromium）
pnpm test && pnpm test:browser

# 6. 可选：检查本地 DSH 宿主 CSS 模块后缀、data-* 属性与插槽契约（不含第三方皮肤与 CSS 变量）
pnpm check:host-drift

# 7. 在本地 DSH 环境中端到端验证
dsh plugin --profile <name> add file:<本地仓库路径>
```

提交 PR 前，请确保以上 6 项 CI 门禁（`lint`、`typecheck`、`prepare`、`verify:pack`、`test`、`test:browser`）均在本地验证通过，且中英文界面文案（`src/client/locales.ts`）与文档（`README.md` / `README.en.md`）保持同步。**并把这六项命令的实际结尾输出贴进 PR 描述**（见第 3 节第 7 条）——没有可复现证据的自检视为未验证。

### 3. Pull Request 提交规范与纪律

为保障审阅质量与维护效率，所有 PR 需遵循以下原则：

1. **单 PR 单职责**：一个 PR 只解决一个问题或实现一个独立功能。请勿将无关的代码重构、格式化与新功能混在同一个 PR 中提交。
2. **控制变更粒度**：保持 PR 聚焦、清晰。若改动规模较大，建议拆分为多个逻辑独立的小 PR 渐进提交。
3. **新功能前置沟通**：在开发较大规模的新特性前，建议先通过 GitHub Issue 讨论设计方案与边界，避免因偏离插件定位而白费精力。
4. **谨慎引入外部依赖**：当前插件唯一的运行时依赖只有 `clsx`。引入任何新依赖前请三思：*能否用原生 Web / CSS API 实现？是否会增大客户端包体积？*
5. **Commit 规范**：遵循 [Conventional Commits](https://www.conventionalcommits.org/) 规范（如 `feat(surface): ...`、`fix(theme): ...`、`docs: ...`、`test: ...`、`chore: ...`），清晰描述改动意图，避免使用模糊的提交信息。
6. **理性看待评审与婉拒**：若您的 PR 未被合并，通常是因为边界情况未闭环、破坏了深浅模式/半透明不变式、性能考量或与项目规划不符。**这绝非否定您的付出，我们由衷感谢每一位贡献者的时间与热情。**
7. **附上可复现的验证证据**：PR 描述中必须贴出 `pnpm lint`、`pnpm typecheck`、`pnpm prepare`、`pnpm verify:pack`、`pnpm test` 与 `pnpm test:browser` 的实际结尾输出（或截图），并注明本次新增/修改的测试；只有勾选框、没有实际输出与证据的自检，视为未验证。

### 4. AI 辅助开发与反 AI Slop 规范

我们非常欢迎开发者使用现代 AI 编程工具（如 Claude、Cursor、GitHub Copilot、Gemini、Codex 等）提升开发效率。但我们**坚决抵制未经人工审查、缺乏上下文理解、甚至存在明显边界缺陷的“AI 垃圾代码倾倒”（Vibe Coding -> AI Slop）**。

在使用 AI 辅助开发并提交 PR 时，请严格遵守以下规则：

1. **如实声明 AI 工具与模型**：如果使用了 AI 辅助编写代码，必须在 PR 模板中勾选对应选项，并填写所使用的**具体工具与准确模型名称**（例如：`Claude 4.6 Opus`、`GPT-5.4`、`Gemini 3.1 Pro` 等）。
2. **100% 理解与答辩责任**：你必须亲自逐行审阅并完全理解 AI 生成的每一行代码及其对深浅模式、全透明（`0%`）、完全不透明（`100%`）、暗色壁纸翻转等边界状态的实际影响。当维护者询问某处改动的逻辑时，请勿以“这是 AI 写的，我也不清楚”作为回答。
3. **亲自撰写 PR 描述**：提交 PR 时请亲自梳理改动背景、实现思路与测试情况。可以使用 AI 辅助润色语句，但禁止直接让 AI 生成充斥套话、与实际代码逻辑脱节的长篇描述。
4. **严禁“报错 -> 让 AI 盲猜 -> 再提交”死循环**：请勿在未定位根因的情况下让 AI 反复堆砌补丁代码（如多余的全局 CSS 变量、破坏特异性的选择器或吞掉边界值的 fallback）并直接提交 PR。所有改动必须在本地完成构建、单测与真实交互验证后再提交。

> **制定本规范是为了保护开源维护者的精力与项目的代码质量。违反上述原则、将 AI 代码的除错与验证成本转嫁给维护者的 PR，可能会被延后处理或直接关闭。**

### 5. 高频 PR 翻车点自查表（提交前必读）

| 常见翻车写法 | 导致的真实 Bug | 正确做法 |
|---|---|---|
| 给局部透明度作用域加 `if (xxxAlpha < 1)` 门控 | 当主面板 `surfaceAlpha = 0%` 而子表面保持默认 `100%` 时，局部作用域被关闭，内部元素直接退化继承全局的 `0%` 全透明（悬停高亮/选中态全部隐形） | 局部作用域变量常驻写入（`100%` 时写入静态实心 HEX，`< 100%` 时写入 `rgba`），覆盖全局 `surfaceAlpha` |
| 在 `100%` 时隐式 fallback 到 `inputAlpha` 或 `glassBlur` | 用户把滑块从 `99%` 拖到 `100%` 时，组件不仅没变实心，反而突然跳变成全透明或 `68%` 半透明 | 独立滑块必须严格遵循 `0% ~ 100%` 线性所见即所得，互不串扰 |
| 浅色规则使用 `:is(#root, body)` 作为祖先限定 | `:is(#root, body)` 的特异性取决于最高的 `#root` `(1, 0, 0)`，直接压死深色模式的属性选择器 `(0, 1, 0)`，导致深色模式下弹窗变浅色白底 | 浅色规则祖先限定一律使用零特异性的 `:where(#root, body)` |
| 使用宽泛大小写不敏感子串（如 `[class*="menu" i]`、`[class*="panel" i]`） | 误匹配侧边栏按钮（`.hHd-Xa_moreMenu`）或弹窗内部子卡片（`.schemePanel`），导致按钮悬停错乱或半透明底色二次叠加 | 精确匹配语义属性（如 `[data-menu-material]`）与区分大小写的容器类名后缀/前缀（`[class$="_menu"]`、`[class*="_menu_"]`） |
| 在 `localStorage.setItem()` 之前立即删除旧壁纸/视频（或删除未持有的外部键） | 写库触发配额异常后，已保存设置仍引用旧键，但 IndexedDB 记录已被误删变成悬空死链 | 统一在 `src/client/index.ts` 的 `queueImageDelete`/`queueVideoDelete` 入队，待 `commit()` 持久化成功后再清理 |
| 不检查 `hasMedia` 直接用 `imageDark` 翻转浅色底色，或让插件控件读取被 `text` 改写的前景色 | 无壁纸时残留 `imageDark: true` 导致白底翻暗，或仅改文字色导致插件开关圆点/徽标对比度崩溃 | `defaultLightBase` 必须同时满足 `hasMedia && value.imageDark`；插件控件统一读取 `body` 上的 `--dsw-appearance-brand-on-ink` |
| 解析外部 JSON 时未过滤原型键/未归一 `-0`、或在预设满 20 条时直接 `.slice(0, 20)` | 存在原型键污染风险，或跨标签同时保存第 20/21 套预设时静默淘汰用户最旧预设 | 使用 `FORBIDDEN_KEYS` 过滤、`clampZeroSafe` 归一 `-0` → `0`，并在持久化层满额拒绝新名称而非静默丢弃 |

---

<a id="english"></a>

## English

Thank you for your interest in contributing to **dsh-ui-appearance** (the deep UI appearance customization plugin for DeepSeek Harness WebUI & Desktop)! Before opening an Issue or Pull Request, please read this guide and [`AGENTS.md`](./AGENTS.md) at the repository root.

### 1. Architecture Overview & Hard Rules

Before touching the codebase, read [`AGENTS.md`](./AGENTS.md) carefully:

- **Zero Core Modifications**: Everything must be implemented exclusively through official plugin extension points (`ctx.theme.overrideTokens()` and the `settings.section` slot, with `settings.general.item` fallback for older hosts). Never monkey-patch DSH host internals.
- **100% Reversible on Uninstall**: Every CSS variable, style tag, DOM node, or listener added by the plugin must be cleanly retracted in `applier.dispose()`.
- **Never Hand-Edit `lib/`**: Source files live in `src/`; `lib/` is generated by `pnpm prepare`. Public surface changes must keep `package.json` `exports` and `.d.ts` declarations (`src/index.ts` / `types/client.d.ts`) in sync. `scripts/check-host-drift.ts`, `scripts/node-types.d.ts`, and `tests/check-host-drift.spec.ts` are type-checked separately via `tsconfig.scripts.json` (`scripts/verify-pack.ts` is not included and runs via `unrun`).
- **Live Preview Contract**: Every setting adjustment must take effect immediately in real time without requiring a page reload or a Save button.
- **Media Storage in IndexedDB**: Wallpapers and background videos (up to 200MB) are stored as IndexedDB Blobs in `dsh-ui-appearance` (`images` / `videos` object stores), never in `localStorage`. Old records are garbage-collected centrally in `src/client/index.ts` (`queueImageDelete` / `queueVideoDelete`) only after `commit()` succeeds in persisting settings — never before persistence or on unowned incoming patch keys.
- **Light/Dark Mode Isolation & CSS Specificity Discipline**:
  - Ancestor scoping for light-mode rules in `applier.ts` must use zero-specificity `:where(#root, body)` (never `:is(#root, body)`, whose `#root` ID specificity overrides dark-mode attribute selectors).
  - Under translucency, all interactive hover tokens (`--dsw-alias-interactive-bg-hover` and `-solid`) must bake the corresponding alpha so hovering never snaps back to an opaque block (`hover snapped opaque`).
  - Sidebar and composer card `backdrop-filter` frosting must be isolated on `::before` pseudo-elements so they never form a CSS Backdrop Root that clips overflow popovers or traps Windows desktop `position: fixed` titlebar buttons.

### 2. Local Development & Verification

This project uses **pnpm** (`pnpm@10.34.5`, Node.js `>= 18`; on Node 25/26 run `vitest` with `NODE_OPTIONS=--no-experimental-webstorage`):

```bash
# 1. Install dependencies (automatically runs `prepare` to compile src/ -> lib/)
pnpm install

# 2. Biome lint check (zero warnings enforced)
pnpm lint

# 3. Type-check sources, tests, host type stubs, and scripts/check-host-drift.ts
pnpm typecheck

# 4. Rebuild lib/ and verify package tarball (ESM imports + CJS sandbox exports)
pnpm prepare && pnpm verify:pack

# 5. Run unit tests (Vitest) and Chromium CSS regression tests (first run: playwright-core install chromium)
pnpm test && pnpm test:browser

# 6. Optional: check local DSH host CSS module suffixes, data-* attributes & slot contracts (excludes third-party skins & CSS vars)
pnpm check:host-drift

# 7. End-to-end verification in a local DSH profile
dsh plugin --profile <name> add file:<path-to-local-repo>
```

Before opening a PR, verify all 6 CI gates (`lint`, `typecheck`, `prepare`, `verify:pack`, `test`, `test:browser`) pass locally, and keep bilingual locale strings (`src/client/locales.ts`) and docs (`README.md` / `README.en.md`) in lockstep. **Paste the actual tail output of all six commands into the PR description** (see §3 item 6) — checkboxes without reproducible evidence count as unverified.

### 3. Pull Request Discipline

1. **Single Responsibility**: One PR should solve one issue or add one focused feature. Do not bundle unrelated refactors or formatting changes.
2. **Reasonable Scope**: Keep PRs focused and easy to review. Decompose large changes into smaller, sequential PRs.
3. **Align New Features Upfront**: For significant new features, open an Issue first to align on design and scope before writing code.
4. **Dependency Defense**: `clsx` is our only runtime dependency. Think three times before proposing any new package: *Can this be done cleanly with standard Web/CSS APIs?*
5. **Conventional Commits**: Follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat(surface): ...`, `fix(theme): ...`, `docs: ...`, `test: ...`, `chore: ...`).
6. **Paste Reproducible Validation Evidence**: Include the actual tail output (or screenshots) of `pnpm lint`, `pnpm typecheck`, `pnpm prepare`, `pnpm verify:pack`, `pnpm test`, and `pnpm test:browser` in the PR description, plus the tests added/changed. Checked boxes without real output count as unverified.

### 4. AI-Assisted Development & Anti-Slop Policy

We welcome the use of AI coding assistants (Claude, Cursor, Copilot, Gemini, Codex, etc.) to boost productivity. However, we **strictly reject uninspected "Vibe Coding / AI Slop"** that shifts debugging and verification burdens onto maintainers:

1. **Disclose AI Usage & Exact Model**: If AI tools were used, check the corresponding box in the PR template and specify the **exact tool and model name** (e.g., `Claude 4.6 Opus`, `GPT-5.4`, `Gemini 3.1 Pro`).
2. **Full Ownership & Understanding**: You must read, understand, and verify every line of AI-generated code — including edge cases at `0%` opacity, `100%` opacity, light/dark mode switches, and dark wallpaper flips. Never answer review questions with *"the AI wrote this, I don't know why"*.
3. **Human-Written PR Descriptions**: Write your PR summary and rationale yourself. You may use AI to polish phrasing, but do not paste generic AI-generated boilerplate.
4. **No Blind Trial-and-Error Loops**: Do not submit PRs containing blind AI patch loops (`AI generates -> bug -> AI piles on workarounds -> repeat`). Diagnose the root cause and verify locally before submitting.

> **PRs that violate these rules or dump unverified AI-generated code may be deprioritized or closed directly.**

### 5. High-Frequency PR Pitfalls (Read Before Submitting)

| Common Pitfall | Real Bug Caused | Correct Approach |
|---|---|---|
| Gating scoped opacity rules behind `if (xxxAlpha < 1)` | When `surfaceAlpha = 0%` and sub-surfaces stay at default `100%`, inner elements fall through to global `0%` (hover/active highlights turn invisible) | Emit scoped surface variables unconditionally (static solid HEX at `100%`, `rgba` below `100%`) |
| Falling back to `inputAlpha` or `glassBlur` at `100%` | Dragging a slider from `99%` to `100%` jumps from nearly opaque to translucent (`68%` or `inputAlpha`) | Keep independent sliders strictly linear `0%–100%` WYSIWYG with no cross-talk |
| Using `:is(#root, body)` for light-mode ancestor scoping | `:is(#root, body)` inherits `#root` ID specificity `(1,0,0)` and overrides dark-mode attribute selectors `(0,1,0)` | Always use zero-specificity `:where(#root, body)` for light-mode scoping |
| Broad case-insensitive substrings like `[class*="menu" i]` or `[class*="panel" i]` | Matches sidebar trigger buttons (`.hHd-Xa_moreMenu`) or nested cards (`.schemePanel`), doubling translucency or breaking hover | Match semantic attributes (`[data-menu-material]`) and case-sensitive container suffixes/infixes (`[class$="_menu"]`, `[class*="_menu_"]`) |
| Deleting old IndexedDB blobs before `localStorage.setItem()` (or deleting unowned patch keys) | Quota errors leave saved settings pointing at a deleted blob (dangling key) | Queue deletes via `queueImageDelete`/`queueVideoDelete` in `src/client/index.ts` and flush only after `commit()` succeeds |
| Flipping light base on `imageDark` without checking `hasMedia`, or reading `label-primary-foreground` on plugin controls | Stale `imageDark: true` darkens stock light mode, or text-only customization flips switch thumbs/badges low-contrast | Gate `defaultLightBase` on `hasMedia && value.imageDark`; read `--dsw-appearance-brand-on-ink` on `body` for plugin controls |
| Skipping prototype-key / `-0` sanitization, or `.slice(0, 20)` evicting presets on save | Prototype-key injection risks or silent loss of the oldest preset during concurrent cross-tab saves | Filter `FORBIDDEN_KEYS`, normalize `-0` → `0` via `clampZeroSafe`, and refuse new names in `saveNamedPreset` when at `MAX_SAVED_PRESETS` (20) |

## License

By contributing to `dsh-ui-appearance`, you agree that your contributions will be licensed under the [MIT License](./LICENSE).
