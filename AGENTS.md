# AGENTS.md

dsh-ui-appearance 的项目宪法。动手前先读。

## What this is

DeepSeek Harness WebUI 的外观自定义插件：主题色板、壁纸/视频背景、毛玻璃与半透明、背景氛围，
全部实时预览、自动持久化。**零核心代码改动**——完全通过官方插件机制实现
（`ctx.theme.overrideTokens()` 主题扩展点 + `settings.section`（兼容旧宿主 `settings.general.item` 回退）插槽），卸载后界面完整恢复默认。

## Start

- 包管理：pnpm（`packageManager: pnpm@10.34.5`，`type: module`）。
- 依赖安装会触发构建（`postinstall`/`prepare` 自动编译 `src/` → `lib/`）。
- 修改代码后：重新 `pnpm install && pnpm prepare`，再重启 dsh web。
- 安装验证：`dsh plugin --profile <name> add dsh-ui-appearance`（npm 或 `file:` 源码直装均支持）。

## Architecture map

- **入口** `src/index.ts`：插件装配——导出 Host 半部（零运行时依赖）。
- **配置模型** `src/appearance-settings.ts`：外观设置 Schema、默认值、数值边界（`NUMERIC_BOUNDS` / `clampZeroSafe`）与持久化清洗校验（`sanitizeSettings`）。
- **客户端运行时** `src/client/`（注入 Host 浏览器侧）：
  - `index.ts`：`apply()` 注册 `settings.section`（兼容旧宿主 `settings.general.item` 回退）、`localStorage` 持久化、跨标签同步与延迟媒体 GC。
  - `AppearanceCustomizerRow.tsx` + `.module.css`：设置面板 UI。
  - `tokens.ts`：`--dsw-*` token 系统覆写（颜色/透明/毛玻璃的核心）。
  - `applier.ts`：把设置应用到 CSS 变量与局部作用域样式。
  - `composer-cutoff.ts`：在活跃会话中按粘性输入区（composer seat）顶沿对 `[data-chat-flow]` 做叶级 `mask-image` 渐隐裁切，防止聊天记录透出输入框与统计行（保护 `backdrop-filter`，滚到底/禁用/卸载时恢复）。
  - `host-selectors.ts`：宿主与兼容第三方皮肤 DOM 选择器清单。
  - `color.ts` / `color-scheme.ts`：OKLCH 感知色域转换、颜色角计算、深浅色模式适配、v1/v2 配置快照与材质预设。
  - `blob-db.ts` / `image-store.ts` / `video-store.ts`：图片与视频背景 IndexedDB Blob 存储（上限 200MB，避开 localStorage 配额）。
  - `image.ts` / `url-load.ts`：图片上传预处理、URL 加载分流（按扩展名）。
  - `settings-store.ts` / `saved-presets.ts`：设置持久化、状态同步与本地命名预设（localStorage）。
  - `locales.ts`：多语言文案。
- **invariant** `src/invariant.ts`：插件前置条件/一致性检查（运行时断言）。
- **工程脚本** `scripts/`：`verify-pack.ts`（发布包/ESM/CJS 校验，通过 `unrun` 运行，未纳入 `tsconfig.scripts.json`）、`check-host-drift.ts`（DSH 宿主 CSS 模块后缀、`data-*` 属性与插槽契约漂移巡检）、`node-types.d.ts`；`tsconfig.scripts.json` 仅对 `scripts/check-host-drift.ts`、`scripts/node-types.d.ts` 与 `tests/check-host-drift.spec.ts` 做 Node 类型检查。
- **测试** `tests/`：Vitest 单元/组件测试 + `tests/browser/css-regression.browser.spec.ts`（Playwright Chromium 级联与对比度回归）。
- **构建产物** `lib/`：编译输出（`lib/index.js` + `.d.ts`，`files` 字段只发布 `lib/`、`assets/icon.svg` 与 `cordis.patch.yml`）。
- **宿主注入声明**：`package.json` 的 `dsh.client.inject` 列出所需 `@deepseek-ai/dsh-client-*` 运行时。
- **文档** `docs/`：截图演示；`CHANGELOG.md`：版本演进；`CONTRIBUTING.md`：贡献指南与反 AI Slop 规范；`SECURITY.md`：漏洞披露策略。

## Hard rules

- **零核心改动**：只通过官方扩展点（`overrideTokens` / `settings.section`（兼容旧宿主 `settings.general.item` 回退）设置插槽）实现，禁止 patch dsh 本体逻辑。
  `cordis.patch.yml` 只做声明性接入，不做业务改动。
- **卸载必须可逆**：任何设置改动用完要能还原默认；持久化键与 CSS 变量不能污染宿主全局。
- **`lib/` 是产物，不手改**：源码在 `src/`，编译输出 `lib/` 由构建生成；新导出必须同步补 `.d.ts`。
- **CSS Modules**：组件样式用 `.module.css`，别用全局 class 名污染 Host 页面。
- **媒体走 IndexedDB**：图片与视频（上限 200MB）全走 IndexedDB Blob 存储，不许进 localStorage（配额不够）；旧记录统一在设置持久化成功后延迟清理，禁止在写库前提前删除。
- **实时性**：所有调整实时生效、无需刷新、无需保存按钮——新增设置项要保持这个交互契约。
- **UI 风格**：遵循 Host 的 `--dsw-*` 设计语言，视觉上融入而非突兀；见 `src/client/*.module.css` 既有写法。
- **PR-first 流程铁律**：所有源码、测试与 CI 改动默认必须从 `main` 切出特性分支并提交 Pull Request（严格保留 [`.github/PULL_REQUEST_TEMPLATE.md`](./.github/PULL_REQUEST_TEMPLATE.md) 全部段落并贴出本地验证输出）。CI（`test` / `build` / `lint` / `browser-css`）与 CodeRabbit 通过只是必要条件，不是合并依据：合并前维护者必须独立读 diff、复跑验证、检查是否还有更干净的实现与遗留问题，未验证项显式标注；以上全部满足且用户明确同意后才合并；**禁止在未经用户明确指示的情况下直接向 `main` 推送代码改动**。`protect-main` 规则集为 Repository Admin 保留 `bypass` 权限，仅限维护者直推纯文档微调与合并后的发版元数据提交（`chore(release): vX.Y.Z`）。
- **提交纪律**：改动后本地必须全部通过 `lint`、`typecheck`、`prepare`、`verify:pack`、`test` 与 `test:browser` 再提交 PR。

## Traps & hard-won lessons (踩坑备忘)

- **背景层沉底与宿主打孔（Issue #10, #22）**：
  - `#dsw-appearance-bg` 必须沉底在 `position: fixed; z-index: -1`，绝不能提升到 `z >= 0` 或对 `#root` 赋予 `position/z-index`（会导致宿主弹窗被第三方插件层级遮挡）。
  - DSH 0.1.5+ 宿主框架自带 `--dsw-alias-bg-base` 不透明底色；任何背景媒体（图片或视频）生效时，必须在 `tokens.ts` 中通过统一的 `hasBackgroundMedia` 将 `--dsw-alias-bg-base` 打孔为 `transparent`，否则会被外层框架遮挡得干干净净。
  - `transparent` 底色不能直接走 `withAlpha()`，必须前置短路返回 `transparent`，否则计算出 `rgba(NaN, NaN, NaN, a)` 会使 token 失效回落不透明。
- **视频解码与错误状态闭环（Issue #26）**：
  - 浏览器对不支持的编码（如 HEVC/H.265、部分 `.mov` 容器或特定音频轨）会触发 `<video>` 的 `onerror`，必须向上打通状态通道展示可自查提示，不可静默吞掉。
  - 清理视频（`key === ''`）时必须无条件重置错误状态（`reportVideoError(false)`），否则删除视频或切回壁纸后错误提示会永久常驻。
- **大文件存储与延迟垃圾回收（PR #64）**：
  - 图片与视频上限均为 200MB，走 IndexedDB `dsh-ui-appearance`（对象存储 `images` / `videos`），零额外堆内存复制，播放由 Chromium 原生流式硬解。
  - 旧媒体删除统一集中到 `src/client/index.ts` 的 `queueImageDelete` / `queueVideoDelete` / `flushPendingMediaDeletes`：仅当 `commit()` 中 `localStorage.setItem()` 成功后才删除，避免配额失败时留下悬空键；`setVideo(null)` 负责回收旧视频（UI 层不直调 `deleteVideo`），`applyPatch` 不删除外部传入但未持有的新键。
- **设置分区回退、总开关与低功耗模式（PR #64）**：
  - 优先注册 `settings.section`，仅在旧宿主缺少该插槽时一次性回退到 `settings.general.item`；`ctx.locale.bind` 与翻译调用须包裹 `try/catch` 回退内置文案，避免宿主异常拖垮注册。
  - `lowPowerMode`（`auto` / `on` / `off`）关闭模糊并定格视频首帧，与 `document.hidden` 暂停逻辑正交；`defaultLightBase` 必须受 `hasMedia && value.imageDark` 约束，避免无壁纸时残留 `imageDark: true` 误翻浅色底色。
  - 当仅定制 `text` 而 `accent` 仍为宿主默认时，插件自身的开关滑块与徽标必须读取挂在 `body` 上的 `--dsw-appearance-brand-on-ink`，不能直接依赖会被覆写的 `--dsw-alias-label-primary-foreground`。
  - 工程脚本的 Node 类型声明集中在 `scripts/node-types.d.ts` + `tsconfig.scripts.json`，严禁混入浏览器侧 `tsconfig.json`。
- **交互悬停与半透明烘焙闭环（Hover 机制）**：
  - **不透明模式（`surfaceAlpha === 1`）**：组件悬停保持为静态 hex 色（如 `#f1f3f5` / `#353638` 或 panel 派生的轻微高亮阶），不引入 `rgba`，保持纯色界面的实心质感。
  - **半透明模式（`surfaceAlpha < 1`）**：所有交互悬停（`--dsw-alias-interactive-bg-hover`、`--dsw-alias-interactive-bg-hover-solid` 及按钮悬停）必须通过 `withAlpha(color, surfaceAlpha/inputAlpha)` 烘焙对应的 alpha。
  - **绝不能在半透明下留静态 hex**：若半透明下悬停态留有实心 hex，鼠标滑过按钮会瞬间闪烁成死白/死黑的实心水泥块（hover snapped opaque regression）。悬停只负责微调明暗（10%~15%），透明度必须严格继承以保证背景壁纸透出。
- **壁纸色板深浅模式自适应（`derivePalette`）**：
  - 自动提取壁纸主色派生周边角色（背景、面板、输入框、边框）时，必须传入壁纸明暗标志 `isDark`。
  - 校准后的 OKLCH 感知亮度阶梯为：暗色模式 `0.19` / `0.24` / `0.29` / `0.40`（`background` / `panel` / `input` / `border`）；浅色模式 `0.985` / `0.955` / `#ffffff` / `0.895`（替代旧 HSL 数值以保证跨色相感知亮度一致）。严禁把暗夜色板写入浅色模式导致黑底黑字对比度崩溃，也注意保持 `image.ts` 现有 OKLCH 阶梯不退回 `0.10` 以免暗成 `#030303`。
  - `applyWallpaperPalette` 跨 `await` 后必须读取实时 `settingsRef` 避免覆盖用户并行编辑，且存在 `setModeRole` 时不得再调用 `set('preset', 'custom')` 污染对侧模式。
- **双向遮罩、快照 v1/v2 与本地命名预设（PR #65）**：
  - `scrim` 为 `-1..1`（负值压暗、正值提亮），所有数值边界统一经 `NUMERIC_BOUNDS` 与 `clampZeroSafe` 归一 `-0` → `0`。
  - `applyPatch` 仅在显式把模式角色清空为 `''`（且未在顶层传入该角色）、且合并后双模式均为 `''` 时同步清空旧顶层镜像；导入逻辑向 `applySnapshotPayload` 透传 `version`，仅在 `light` 或 `dark` 之一缺失（`!(hasLight && hasDark)`）时为 v1 文件保留顶层 `colors` 回退（两个段同时存在时即使均为空也不回退），同时保持 v2 单模式隔离。
  - `saved-presets.ts` 对解析键执行 `FORBIDDEN_KEYS`（`__proto__`、`constructor`、`prototype`）过滤；持久化层在 `saveNamedPreset` 内强制校验 `MAX_SAVED_PRESETS`（20），满额拒绝新名称而绝不静默淘汰最旧预设（同名覆盖仍允许）；通过 `hasUnpersistedLocal` 让重挂载的 `loadSavedPresets()` 直接采用存储端状态，避免墓碑被 50 条窗口挤出后复活已删除预设。
- **组件级毛玻璃与 CSS Backdrop Root / SlotOutlet 陷阱（v0.1.24–v0.1.25）**：
  - **禁止直接给侧边栏容器或输入框卡片本体挂 `backdrop-filter`**：
    - 侧边栏（`[class*="_sidebarCol"]`）内含 Windows 桌面端的 `position: fixed` 标题栏按钮，直接挂 `backdrop-filter` 会生成 fixed 包含块把按钮锁死在侧边栏内；且宿主 `SlotOutlet` 会包裹一层 `<div data-slot="sidebar" style="display: contents">`，必须用 `[class*="_sidebarCol"]::before` 承载毛玻璃，并用 `> :not([data-slot]), > [data-slot] > *` 穿透 `display: contents` 提升内容层级并打孔 `SidebarRoot` 重复底色。
    - 输入框卡片（`[data-composer-card]`）内部挂载了向上溢出边界（`bottom: calc(100% + 4px)`）的斜杠命令浮层 `[data-composer-overlay]`。若直接给输入框卡片挂 `backdrop-filter`，该卡片会成为 CSS Backdrop Root，导致 Chromium 将超出卡片边界的斜杠菜单 `backdrop-filter` 裁剪为 `0px`。必须改用 `[data-composer-card]::before` 承载输入框毛玻璃。
- **深浅模式弹窗样式特异性隔离（Issue #38）**：
  - 浅色弹窗选择器祖先限定必须使用零特异性的 `:where(#root, body)`（绝不能用 `:is(#root, body)`，否则 `#root` 的 ID 特异性 `(1, 0, 0)` 会压过深色模式的属性选择器，导致深色模式下设置弹窗变成浅色白底）。
  - 弹窗选择器严禁使用宽泛的子串匹配（如 `[class*="panel" i]` 或 `[class*="dialog" i]`），否则会匹配弹窗内部的 `.schemePanel` 等子组件导致半透明底色二次叠加。
- **菜单与浮层独立不透明度（`popoverAlpha`，PR #48）**：
  - `--dsw-specific-menu` 与 `--dsw-menu-surface-fill` 必须完全由 `popoverAlpha`（`0..1`，默认 `1`）独立线性控制，严禁在 `popoverAlpha === 1` 时隐式回退 `inputAlpha` 或 `glassBlur (0.68)` 造成 `99% -> 100%` 跳变。
  - `applier.ts` 中的菜单/浮窗作用域规则必须常驻生效（绝不能加 `if (popoverAlpha < 1)` 门控），并完整映射 `--dsw-alias-bg-layer-1/2/3`、`--dsw-alias-fill-l1/l2` 及 `--dsw-alias-interactive-bg-hover` / `-solid`，确保当 `surfaceAlpha = 0%` 而 `popoverAlpha = 100%`（默认）时，` / ` 斜杠菜单选中项、下拉菜单悬停高亮与后台任务浮窗行不会变成全透明而隐形。
  - 菜单容器类名选择器必须区分大小写（`[class$="_menu"]`、`[class*="_menu "]`、`[class*="_menu_"]`、`[class*="_submenu"]`），严禁用 `[class*="_menu" i]` 误匹配侧边栏的 `.hHd-Xa_moreMenu` 等触发按钮。
- **右侧栏全屏底色黑屏与穿透重影（Issue #53）**：
  - 宿主在右侧栏全屏时仍保留 `_centerCol`（Web / macOS 非抽屉模式下还会覆盖 `_sidebarCol` 与 `_leadingSeat`），依赖 Dockkit `._tabHost` 的不透明 `--dsw-alias-bg-base` 遮挡；`dsh-skins` / `dsh-web-all` 对 `[data-sidebar-right-panel="fullscreen"][data-sidebar-right-open]` 注入 `rgb(from var(--dsw-alias-bg-base) r g b / 1) !important`，会将本插件打孔的 `transparent`（`rgba(0,0,0,0)`）提权成纯黑 `#000000` 遮盖壁纸且盖不住正 `z-index` 的中间栏标签/输入框。
  - `applier.ts` 需在启用背景媒体（`data-dsw-has-bg`）或 `surfaceAlpha < 1`（`data-dsw-translucent-surface`）时，用带 `#root` 的更高特异性覆写全屏壳层 `background: transparent !important`，并对 `[data-rightbar-fullscreen]` 下的被遮挡列施加 `opacity: 0; visibility: hidden; pointer-events: none`（绝不用 `display: none`，以免破坏 Grid 轨道或重置滚动位置），同时保留 Windows 标题栏下的 `_sidebarCol`（全屏止于左侧栏右缘）与窄屏抽屉 `[data-sidebar-drawer]`（`z-index: 71` 位于全屏之上）。
- **tsdown 0.23.4+ 客户端 CJS 构建配置**：
  - `tsdown 0.23.4+` 在 `format: 'cjs'` 时会忽略顶层 `platform: 'browser'` 并抛出警告；`tsdown.standalone.config.ts` 的 `clientConfig` 必须配置为 `platform: 'neutral'` + `inputOptions: { platform: 'browser' }`。
- **全局前景色与信息按钮 Token 作用域隔离（v0.1.30）**：
  - 全局 `--dsw-alias-label-primary-foreground` 是宿主用于反白 `--dsw-alias-label-primary`（如 `QuestionComposer` 复选框底色）的反色前景色，绝不能由 `accent` 覆写，必须严格跟随 `--dsw-alias-label-primary`；强调色实底控件的对比文字色须通过 `accentOnInk` + `data-dsw-accent-ink-{light,dark}` 局部作用域注入。
  - `--dsw-alias-button-info-fill` 与 `--dsw-alias-button-primary-fill` 同时被宿主组件用作文本/图标 `color`（如 `QuestionComposer` `.badge`「推荐」标签与 `DirectoryBrowser` `.rowIconSelected`），全局 token 必须保持不透明，仅通过 `composerButtonColors` + `data-dsw-translucent-input` 在输入框卡片内烘焙 `inputAlpha` 半透明。
- **粘性输入区渐变遮罩与聊天记录透出**：
  - 宿主用 `linear-gradient(transparent, --dsw-alias-bg-base)` 遮住滚到 composer seat 背后的正文；壁纸/半透明使该 token 失去不透明度后，不能给 dock/seat 补不透明底色（会盖住壁纸，也破坏输入框透明度），应在活跃会话中按 seat 顶沿对 `[data-chat-flow]` 做叶级 `mask-image` 渐隐裁切（`composer-cutoff.ts`）。
  - 绝不在 `[data-chat-flow]` 或任何玻璃气泡/代码块祖先上整体设置 `mask` / `clip-path`（会生成 Backdrop Root，使 `backdrop-filter` 采样不到壁纸）；应下降到叶级，mask 只落在玻璃表面自身（自身 mask 不影响自身 backdrop-filter）。滚到底、hero/settling、禁用/卸载时恢复原 inline mask。

## Before changing X, read Y

- 改颜色/主题 → `src/client/tokens.ts` + `color.ts` + `color-scheme.ts`。
- 改设置面板 UI → `AppearanceCustomizerRow.tsx` + `settings-store.ts` + `saved-presets.ts`。
- 改宿主选择器 / 兼容皮肤 → `src/client/host-selectors.ts`（`pnpm check:host-drift` 仅覆盖 `HOST_DRIFT_CONTRACTS` 中的宿主契约，不含第三方皮肤与 CSS 变量）。
- 改壁纸/视频 → `image.ts` + `url-load.ts` + `video-store.ts`。
- 改文案 → `locales.ts`。
- 改导出面 → `src/index.ts` + `package.json` `exports` + `lib/index.d.ts`。

## Verification

- `pnpm lint`（Biome 静态检查，已启用 `--error-on-warnings` 零警告门禁；升级 `@biomejs/biome` 后需同步更新 `biome.json` 的 `$schema`）、`pnpm typecheck` 零错误（同时检查 `tsconfig.json` 与 `tsconfig.scripts.json`）。
- `pnpm prepare && pnpm verify:pack` 构建并通过发布包产物、ESM 导入与 CJS 沙箱导出校验（`pnpm pack --dry-run`）。
- 首次运行浏览器测试前执行 `pnpm exec playwright-core install chromium`（Linux 缺少系统依赖时改用 `pnpm exec playwright-core install --with-deps chromium`）。
- `pnpm test` 全绿（Node 25/26 下需挂 `NODE_OPTIONS=--no-experimental-webstorage`），`pnpm test:browser` 在真实 Chromium 中通过 CSS 级联与对比度回归验证。
- 可选：`pnpm check:host-drift` 检查本地安装的 DSH 宿主 CSS 模块后缀、`data-*` 属性与插槽契约（`HOST_DRIFT_CONTRACTS`，不覆盖第三方皮肤选择器与 CSS 自定义属性）。
- `dsh plugin --profile <name> add .` 端到端安装可用（host 侧浏览器能加载）；卸载后界面完整恢复默认。

- **发版闭环（用户指示发版时）**：① 所有源码、测试与 CI 改动先通过特性分支提交 PR，CI（`test` / `build` / `lint` / `browser-css`）与 CodeRabbit 通过、且完成维护者独立评审（见「Review gate」）后再合并至 `main` → ② 版本号与发布文档变更（更新 `package.json` `version`、`CHANGELOG.md`、`README.md` / `README.en.md` 中 `.\install.ps1 -Version` 并验证 `lint` / `typecheck` / `verify:pack` / `test` / `test:browser` 全绿）由管理员通过 `bypass` 直接提交 `chore(release): vX.Y.Z` 推送至 `main`（或经 PR 合入） → ③ 基于 `main` 打 tag `vX.Y.Z` 并推送 tag → ④ `npm publish` 并校验线上 `dist-tags` → ⑤ 创建 GitHub Release 并回复/关闭关联 Issue。

## Review gate（维护者侧，合并前）

- 外部 PR 的自述、CI 绿、CodeRabbit 无报错都不是证据：核对 bot 跳过状态与 CI 原始日志中的非阻断告警/提示，修复类先复现原问题，再逐 hunk 读 diff，最后独立复跑 `lint` / `typecheck` / `prepare` / `verify:pack` / `test` / `test:browser`。
- 必须写出至少一个更干净的替代实现并比较；若替代方案明显更简单且不牺牲需求，结论是「要求修改」。
- 必须检查这批改动没解决的问题：浅/深色、`0%` / `100%`、半透明、卸载可逆、边界失败路径、只改一处的契约。
- 结论只能是「合并 / 要求修改 / 需验证」；未验证项明确写「未验证」，不允许因 CodeRabbit 没报错直接合并。
