# dsh-ui-appearance

[English](README.en.md) · 中文 · [参与贡献](CONTRIBUTING.md)

DeepSeek Harness 精细化外观自定义插件 —— 不局限于固定预设，支持双模式 6 角色调色、6 路独立组件透明度、组件级毛玻璃、图片/视频背景与色板自动衍生；WebUI 与 DSH Desktop 均可使用。

[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com/zh/p/TQSY114514/dsh-ui-appearance/)
[![npm version](https://img.shields.io/npm/v/dsh-ui-appearance.svg?style=flat-square&color=cb3837&labelColor=161b22&logo=npm&logoColor=white)](https://www.npmjs.com/package/dsh-ui-appearance)
[![downloads](https://img.shields.io/npm/dt/dsh-ui-appearance.svg?style=flat-square&color=3fb950&labelColor=161b22&label=downloads)](https://www.npmjs.com/package/dsh-ui-appearance)
[![CI](https://img.shields.io/github/actions/workflow/status/TQSY114514/dsh-ui-appearance/build.yml?style=flat-square&label=ci&labelColor=161b22&logo=githubactions&logoColor=white)](https://github.com/TQSY114514/dsh-ui-appearance/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/TQSY114514/dsh-ui-appearance.svg?style=flat-square&color=8250df&labelColor=161b22&label=release)](https://github.com/TQSY114514/dsh-ui-appearance/releases)
[![license](https://img.shields.io/npm/l/dsh-ui-appearance.svg?style=flat-square&color=8b949e&labelColor=161b22)](./LICENSE)

> 零核心代码改动:完全通过官方插件机制(`ctx.theme.overrideTokens()` 主题扩展点与 `settings.section` 独立设置分区插槽,兼容旧宿主 `settings.general.item` 回退)实现;卸载后界面完整恢复默认。

## 界面

![dsh-ui-appearance 实时演示](docs/demo.webp)

> [观看 60 秒 1080p60 完整演示视频（B 站）](https://www.bilibili.com/video/BV1CjUVzUEuK/)

| 浅色壁纸 + 磨砂 | 深色 0% 面板 + `/` 斜杠浮层 |
|---|---|
| ![浅色壁纸磨砂](docs/screenshot-wallpaper.png) | ![深色斜杠浮层](docs/screenshot-slash-dark.webp) |

| 全透 `0%` + 轻毛玻璃（`5px`） | 设置面板（v0.2.0 全量控件总览） |
|---|---|
| ![全透轻毛玻璃](docs/screenshot-ultra-glass.webp) | ![设置面板](docs/screenshot-settings.png) |

| 高模糊壁纸氛围预览（壁纸 © MadYY） |
|---|
| ![高模糊壁纸氛围预览](docs/screenshot-wallpaper-madyy.png) |

在 **[DSH Desktop](https://github.com/anywhere-labs/deepseek-harness-desktop)**（桌面客户端）中同样开箱即用（装入 `desktop` profile 即可，内建 Windows 自定义标题栏透明打孔兼容）。

> 演示素材说明：浅色演示壁纸的角色原型 © 上善无形（溟月）/ 女仆装设计 © ZipZipPipe（CC BY-NC-SA 4.0，仅作非商用演示，不纳入本插件 MIT 许可；原图未提交至本仓库）；高模糊壁纸氛围预览图中的壁纸素材 © MadYY（[原图](docs/wallpaper-madYY.png)），同样仅作演示，用户可上传任意自有图片或视频。

## 功能

**深浅双模式独立外观** —— 设置面板顶部提供「浅色模式 / 深色模式」独立分段卡，分别配置双模式下的 6 种颜色角色与预设，实时跟随宿主状态与系统 `prefers-color-scheme` 自适应切换。接入 WCAG 2.1 动态反解算法（次级文字 $\ge 7:1$、三级说明字 $\ge 4.5:1$），彻底杜绝浅色模式“白底淡字”或深色模式图标隐形。

**主题颜色** —— 6 个核心颜色角色：主色、背景色、面板色、输入框色、文字色、边框色。每个角色支持原生取色器与 HEX 精确输入，全局色彩严格遵循**所见即所得**（不隐式篡改你手选的文字色）；主操作按钮、文字选区高亮、键盘焦点环跟随主色，用户消息气泡跟随面板色，并在局部实心/半透明表面自动做可读性对比度兜底。

**壁纸与视频背景（最高 200MB）** —— 支持上传或拖拽图片（JPG / PNG / WebP / GIF / AVIF），或**粘贴 URL 一键加载**（自动按扩展名分流，支持 CORS 友好直链）。原画质通过 IndexedDB Blob 存储（零额外堆内存复制，不占 localStorage 配额；超 4096px 等比缩边，限内 GIF 保留动效）。上传时自动采样平均亮度，并基于 **OKLCH 感知色彩空间**智能提取主色与衍生协调色阶（`sampleAccentColor` / `derivePalette`），跨色相感知亮度一致。支持原生流式硬解**动态视频背景**（MP4 / WebM，静音循环播放，最高 200MB），并提供**壁纸适配（铺满裁剪 `cover` / 完整显示 `contain`）与 3×3 九宫格焦点定位**，防止人物或主体被边缘裁剪。

**毛玻璃与多维独立半透明机制** —— **主面板、侧边栏、设置与弹窗、菜单与浮层、输入框、代码块**均拥有独立的 0%~100% 连续不透明度滑块，互不干扰（彻底解决主面板全透时设置弹窗或下拉菜单/浮窗看不清字的问题）；内置 **4 款表面材质快捷预设（实底 / 磨砂 / 清透 / 全透）** 一键切换透明度与毛玻璃组合（其中「全透」将 6 路不透明度全部设为 `0%` 并保留 `5px` 轻毛玻璃）。**毛玻璃强度（`glassBlur`）与背景模糊（`backgroundBlur`）完全解耦**：背景模糊仅作用于底层壁纸/视频，而毛玻璃精准作用于侧边栏、输入框、斜杠命令（`/`）浮层、下拉菜单与浮窗、消息气泡、代码块、设置弹窗及弹窗外围遮罩。支持**低功耗模式（自动 / 开启 / 关闭）**，开启后一键关闭毛玻璃与背景模糊并定格视频首帧。行内代码等强调字保留低透明度主色相，配合「强调字浓度」滑块精细微调；中性控件与菜单项 hover / 选中状态同步烘焙对应透明度，鼠标悬停平滑自然，绝不闪现死白/死黑的实心水泥块（解决 `hover snapped opaque`）。

**背景三层架构与双向遮罩** —— 独创三层渲染架构：底层基础画布（承载自定义纯色背景）、中层媒体层（承载壁纸/视频的独立不透明度、模糊与适配焦点）、顶层**双向背景遮罩（`-100%` 压暗 / `0%` 关闭 / `+100%` 提亮）**。调低壁纸不透明度时平滑融入自定义背景底色，消除白斑；双向遮罩既能压暗亮图也能提亮暗图，确保任何背景之上文字都清晰易读。

**双模式专属预设** —— 浅色 5 款专属预设（晨曦、云天、薄荷、樱粉、雅灰）+ 深色 6 款经典预设（默认、午夜、海洋、森林、玫瑰、单色），一键应用并支持自由微调。

**v2 完整配置快照与本地命名预设** —— 支持一键导出 **v2 完整视觉快照 JSON**（含双模式调色盘、双向遮罩、壁纸适配/焦点、6 路表面透明度、毛玻璃与低功耗模式；自动兼容早期 v1 配色方案，不含本地媒体与总开关状态）至剪贴板分享；并内置**本地命名预设**（保存于浏览器 `localStorage`，最多 20 套，支持保存、覆盖更新、删除与跨标签页同步，满额时拒绝新建而不会静默淘汰已有预设，切换时保留当前壁纸/视频与总开关）。

所有修改实时生效，无需刷新，无需保存。

## 安装

### 方式一：npm 一行命令（推荐）

```sh
dsh plugin --profile <name> add dsh-ui-appearance
```

### 方式二：一键脚本（Windows，无需 npm 账号与 git）

```powershell
powershell -ExecutionPolicy Bypass -Command "Invoke-WebRequest 'https://raw.githubusercontent.com/TQSY114514/dsh-ui-appearance/main/install.ps1' -OutFile install.ps1; .\install.ps1"
```

脚本直接从 npm registry 拉取已构建的发布包（`lib/` 预构建产物随包分发），链接进 profile 自己的 `node_modules` 并在该 profile 的 `package.json` 中注册（`dependencies` 条目 + `dsh.profile.bundles`，与 `dsh plugin add` 的产物一致）——幂等，可重复执行。可选参数：

```powershell
.\install.ps1 -Version '0.2.1'     # 固定版本（默认装最新发布版）
.\install.ps1 -DshHome 'D:\.dsh'    # 自定义 DSH 主目录（默认 %DSH_HOME% 或 %USERPROFILE%\.dsh）
.\install.ps1 -ProfileName 'web'    # 目标 profile（默认 web；profile 需已初始化）
```

### 方式三：源码安装（已验证端到端）

```sh
git clone https://github.com/TQSY114514/dsh-ui-appearance.git
dsh plugin --profile <name> add file:<克隆到的本地路径>
```

卸载：`dsh plugin --profile <name> remove dsh-ui-appearance`（脚本安装则删除 profile `node_modules` 下的 junction 与 `package.json` 中对应的 `dependencies`/`bundles` 条目）。

**更新**：新版本发布后，重新执行 `add` 命令或安装脚本即可升级到最新版。

> **DSH Desktop 用户**：Desktop 的 profile 与 Web 版相互独立——三种方式都可用，但要把插件装进 Desktop 实际激活的 profile（默认名为 `desktop`；Desktop 内置终端里直接跑 `dsh plugin` 即可，默认作用于当前激活的 profile）。

> 安装流程已验证端到端:npm registry 与 `file:` 源码直装两种方式均实测可用(host 半部零 `@deepseek-ai` 运行时依赖,浏览器与 Host 均能正确加载)。克隆后 `pnpm install` 会自动构建;修改代码后重新执行 `pnpm install && pnpm prepare` 并重启 dsh web。
> 版本演进见 [CHANGELOG.md](CHANGELOG.md)。

## 使用

1. 打开 WebUI,进入侧栏「设置」→「外观定制」（旧版宿主若未提供独立分区，则会回退显示在「通用 → 外观」下方）
2. 点预设快速换肤 → 用取色器或 HEX 微调 6 个颜色角色 → 上传或拖入壁纸/视频 → 拖动氛围与界面滑块（顶部提供「启用外观定制」总开关，可一键暂停外观定制并保留全部设置）
3. 完成。所有调整实时生效,无需刷新、无需保存

设置面板内容一览:

| 区块 | 控件 |
|---|---|
| 顶部开关 | **启用外观定制**总开关（关闭后立即暂停外观定制并恢复原生默认，已保存的配色、透明度与壁纸仍完整保留） |
| 模式与预设 | 浅色模式（默认 / 晨曦 / 云天 / 薄荷 / 樱粉 / 雅灰）与深色模式（默认 / 午夜 / 海洋 / 森林 / 玫瑰 / 单色）独立切换，一键应用后可继续微调 |
| 主题颜色 | 6 个角色 × (取色器 + HEX 输入)：主色、背景色、面板色、输入框色、文字色、边框色（全局所见即所得，气泡/按钮/选区内置智能对比度兜底；壁纸上传自动基于 OKLCH 衍生色板） |
| 背景 | 图片上传/更换/删除、视频上传/删除、**URL 加载(图片/视频)**、背景不透明度、背景模糊、**双向背景遮罩（`-100%` 压暗 / `0%` 关闭 / `+100%` 提亮）**、**壁纸适配（铺满裁剪 / 完整显示）与 3×3 焦点定位** |
| 界面 | **材质预设（实底 / 磨砂 / 清透 / 全透）**、**低功耗模式**（自动 / 开启 / 关闭，关闭毛玻璃与背景模糊并定格视频首帧）、面板不透明度、侧边栏不透明度、设置与弹窗不透明度、菜单与浮层不透明度、输入框不透明度、代码块不透明度、强调字浓度、毛玻璃强度 |
| 配置方案与预设 | **导出完整配置 / 导入配置**（JSON 文本，v2 完整快照兼容 v1 配色）、**本地命名预设**（保存 / 应用 / 覆盖 / 删除，最多 20 套，跨标签页同步） |

## 持久化与恢复

- 设置保存在浏览器 localStorage(键 `dsh-ui-appearance.settings`),本地命名预设保存在 `dsh-ui-appearance.saved-presets`,刷新与重启后保留,多标签页自动同步
- 从 profile 移除插件后界面恢复默认:卸载时自动回收所有覆写 token、样式表与背景图层
- 注意:设置跟随浏览器,换浏览器或清除站点数据会丢失;壁纸原图存 IndexedDB(localStorage 只存记录键),不受 localStorage 配额约束,并已向浏览器申请持久化存储降低被清理概率

## 工作原理

| 能力 | 机制 |
|---|---|
| **颜色、OKLCH 色板与对比度** | `ctx.theme.overrideTokens()` 覆写 `--dsw-alias-*` 语义 Token，支持深浅双模式独立配置与所见即所得色彩还原。壁纸主色采样与协调色板衍生（`sampleAccentColor` / `derivePalette`）基于 **OKLCH 感知色彩空间**（`color.ts`），确保跨色相的感知亮度一致。内置 WCAG 2.1 动态反解算法（`a11yLabelStep`）保证次级文字 $\ge 7:1$、三级文字 $\ge 4.5:1$；针对用户消息气泡（`bubbleInk`，综合面板透明度与底层画布/壁纸合成色）、文字选区（`selectionColors`）及主色按钮提供局部对比度自动兜底，既保留自定义文字色又杜绝撞色隐形 |
| **背景三层架构与适配** | 自主研发三层独立图层（底层纯色画布 + 中层媒体层 + 顶层双向遮罩层），沉底在 `position: fixed; z-index: -1`。顶层遮罩根据 `scrim`（`-1..1`）自动渲染黑纱压暗或白纱提亮，媒体层同步将 `backgroundFit`（`cover`/`contain`）与 `backgroundPositionX/Y` 映射至背景图片与 `<video>` 的 `object-fit` / `object-position`。当壁纸/视频生效时，自动对宿主底座（`--dsw-alias-bg-base`）进行**透明打孔**，绝不给 `#root` 赋予 `position`/`z-index`，从原理上消除层叠上下文（Stacking Context）陷阱，保证宿主与设置弹窗永远位于最顶层 |
| **组件级毛玻璃与边缘抗虚** | 背景模糊采用底层画布 `filter: blur` 配合 `inset: -48px` 外扩延伸，彻底消除屏幕四周半透明羽化白边；毛玻璃强度（`glassBlur`）则解耦为组件级 `backdrop-filter`，并在侧边栏（`[class*="_sidebarCol"]::before`）与输入框卡片（`[data-composer-card]::before`）采用伪元素隔离技术，既不捕获 Windows 桌面端 `position: fixed` 标题栏按钮，也不形成 CSS Backdrop Root 裁剪斜杠命令（`/`）浮层 |
| **交互悬停闭环** | 中性控件与操作按钮的 Hover 态 Token（`--dsw-alias-interactive-bg-hover` 及 `-solid`）在半透明模式下同步烘焙当前透明度，保持悬停微调明暗（10%~15%）的同时严格透出背景，杜绝鼠标滑过按钮闪烁成实心水泥块（避免 `hover snapped opaque`） |
| **视频原生硬解** | 基于 Chromium 原生硬件加速流式解码，静音循环播放。视频文件通过 IndexedDB Blob 引用直存（最高 200MB），不经 Base64 编码，零额外堆内存复制 |
| **快照、本地预设与清理** | 外观配置存入 `localStorage`（`dsh-ui-appearance.settings`），本地命名预设以校验后的 v2 快照封包存入 `dsh-ui-appearance.saved-presets`（最多 20 套，满额拒绝新建不误删旧项，排除媒体键与总开关，并处理配额错误提示），二者均通过 `storage` 事件跨标签页实时同步；`color-scheme.ts` 支持 v2 完整快照导入导出及 v1 配色兼容。图片与视频存入 `IndexedDB`，更换、移除或“恢复全部默认”时由 `src/client/index.ts` 在设置成功持久化后再延迟回收旧 Blob（避免写库失败产生悬空引用） |

## 兼容性与限制

- **多端开箱即用**：完整支持 WebUI 与 [DSH Desktop](https://github.com/anywhere-labs/deepseek-harness-desktop)（高级模式与兼容模式均可正常使用）；内建针对 Windows 官方桌面端自定义标题栏框架（`.BynINW_frame`）的透明打孔补丁（[#31](https://github.com/TQSY114514/dsh-ui-appearance/issues/31)）。
- **深浅双模式独立配置**：支持浅色模式与深色模式各自保存一套独立的 6 色调色盘与专属预设，跟随系统或宿主深浅色无缝自适应切换。
- **宽/竖屏与低功耗适配**：支持 `cover` / `contain` 适配与 3×3 焦点对齐，适配超宽屏、竖屏与带鱼屏壁纸构图；半透明计算直接在 CSS 变量层面预烘焙为 `rgba()`，拖动滑块时自动冻结全局 CSS 过渡动画确保 60fps 丝滑跟手；低功耗设备可一键开启「低功耗模式」（或保持「自动」跟随系统辅助功能偏好）或切换「实底」材质预设以关闭所有实时模糊与动态视频循环。
- **大文件媒体支持**：图片不压缩、原图直存 IndexedDB（超 4096px 智能等比缩边为 WebP，限内 GIF 保留动效）；视频上限放宽至 200MB，支持拖拽上传与网络 URL 加载。
- **预设与快照安全边界**：v2 配置快照与本地命名预设仅包含双模式颜色与非媒体视觉参数（透明度、模糊、遮罩、适配/焦点、低功耗模式），导入或切换预设不会覆盖当前本地壁纸/视频或关闭插件总开关。
- **语法高亮与气泡**：代码块高亮（Shiki）遵循语法高亮独立配色规范；用户消息气泡跟随面板色与透明度（字色与选区高亮自适应对比度），AI 消息保持透明融入背景。

## 常见问题 (FAQ)

- **Q: 安装或更新后在 DSH 设置中没有看到「外观定制」分区？**
  - **检查 Profile**：确认插件装入了当前运行的 profile（DSH Desktop 默认 profile 为 `desktop`，Web 版通常为 `web`；可运行 `dsh plugin list` 检查）。
  - **编译与重启**：若克隆源码直装，请确保先执行了 `pnpm prepare` 生成 `lib/` 产物，并重启 DSH 服务（如 `dsh web`）。
  - **强制刷新**：按 `Ctrl + F5`（Mac 为 `Cmd + Shift + R`）强制刷新浏览器，清除前端旧缓存。

- **Q: 为什么上传壁纸或视频后，界面依然是一片实心底色，看不到背景？**
  - **打孔被遮挡**：我们的背景层沉底在 `z-index: -1`，并通过将官方底座 `--dsw-alias-bg-base` 设为 `transparent` 实现透光。若您同时启用了**第三方实心全量皮肤**（如部分强制给 `body` 或 `#root` 赋予了不透明背景色的主题插件），底部的天窗会被堵住。建议排查并停用全实心第三方皮肤，或在其设置中降低不透明度。
  - **Windows 桌面端标题栏**：请确保升级至本插件最新版本，已内置对 Windows 桌面端框架层的自动打孔修复（[#31](https://github.com/TQSY114514/dsh-ui-appearance/issues/31)）。

- **Q: 为什么拉大了「毛玻璃」滑块，侧边栏/输入框/设置面板却看不出毛玻璃效果？或者主界面调成全透明后怎么保证设置窗口看清字？**
  - **需配合半透明使用**：毛玻璃（`backdrop-filter`）需要组件底色处于半透明状态才能透出背后的磨砂画面。若对应的「侧边栏不透明度」「输入框不透明度」或「设置与弹窗不透明度」仍在 `100%`（纯实心），实心底色会遮住毛玻璃效果；只需将其调低至 `40%~80%`（或直接点击「磨砂 / 清透 / 全透」材质预设）即可呈现通透的磨砂玻璃质感。
  - **多路独立不透明度**：主聊天面板、侧边栏、设置与弹窗、菜单与浮层、输入框、代码块的不透明度彼此完全独立。你可以将「面板不透明度」设为 `0%` 让聊天区完整透出壁纸，同时将「设置与弹窗不透明度」和「菜单与浮层不透明度」保留在 `80%~100%` 并开启「毛玻璃」，兼顾全透壁纸与弹窗/菜单的高可读性。

- **Q: 为什么没有手动「反色」按钮？什么时候会触发自动反色，如何单独重置某一项颜色？**
  - **全局所见即所得**：只要你手动选择了「文字色」，聊天区、侧边栏、设置面板等全局表面 **100% 原样显示你选的颜色**，绝不自作主张将你的文字反成黑白。
  - **自动反色的 4 种场景**：
    1. **用户消息气泡**：当你未改文字色，或所选文字色与气泡实际底色（综合面板色、面板不透明度及底层壁纸/背景合成）对比度不足（$< 3.5:1$）看不清时，气泡内文字会自动反色为高对比黑白字。
    2. **主色实心按钮与徽标**：发送按钮、「当前」模式徽标等实心主色组件上的文字/图标，始终根据主色明暗自动匹配白字或黑字；左上角 `"harness"` 徽标字样始终与全局文字色反向对比。
    3. **鼠标划词选区（`::selection`）**：默认使用主色底 + 自动对比字色；若气泡色与主色相近导致选区隐形（$< 2.2:1$），气泡内选区会自动切换为反色高亮。
    4. **默认浅色模式 + 深色壁纸**：在未手动修改文字色的默认浅色模式下，上传深色壁纸时会自动将默认黑字翻转为浅色白字。
  - **单独重置某个颜色**：将对应颜色的 HEX 输入框清空后按回车（或失焦），即可将该颜色角色单独恢复为官方默认状态。

- **Q: 上传视频或输入视频 URL 后黑屏、无法播放或提示解码错误？**
  - **编码格式限制**：Chromium 内核原生硬解支持 **H.264 (MP4)** 和 **VP8 / VP9 (WebM)**。若视频采用了浏览器未原生支持的编码（例如 HEVC / H.265、部分 `.mov` 容器或特定音频轨），会导致解码失败。建议使用转码工具（如 HandBrake 或 FFmpeg）将其转码为标准的 H.264 MP4 格式后再次上传。

- **Q: 粘贴图片或视频 URL 提示加载失败？**
  - **跨域与防盗链（CORS）**：由于浏览器安全沙箱限制，粘贴的 URL 所属服务器必须允许跨域访问（携带 CORS 请求头）且未开启严格防盗链。若遇到受限链接，建议直接将图片或视频下载到本地后拖拽上传（本地文件直接走 IndexedDB，原画质存储且无网络依赖）。

- **Q: 重置设置或频繁更换视频，会不会导致磁盘空间被垃圾文件占满？**
  - **不会**。在更换新壁纸/视频、移除媒体或点击「恢复全部默认」时，插件会把旧记录加入待清理队列，并在新设置成功写入 `localStorage` 后统一调用 `deleteImage` / `deleteVideo` 清理 IndexedDB 中的旧 Blob 记录（写库失败时保留旧文件，避免产生悬空引用）。

- **Q: 我的外观配置保存在哪里？如何备份与跨设备迁移？**
  - 设置数据与本地命名预设保存在浏览器的 `localStorage` 中，图片与视频本体保存在 `IndexedDB` 中。
  - **一键备份与本地预设**：在设置面板底部的「配置方案与预设」区块可将当前方案保存为**本地命名预设**（最多 20 套，随时一键切换），或点击「导出完整配置」复制 v2 完整快照 JSON（自动兼容早期 v1 配色）；在其他浏览器或设备中粘贴并点击「导入配置 → 应用」即可瞬间还原整套色彩、透明度、毛玻璃与遮罩参数（不影响目标设备已上传的壁纸/视频）。欢迎在 GitHub Discussions 社区分享交流你的外观快照！

- **Q: 卸载插件后会残留样式或影响 DSH 界面吗？**
  - **绝对干净**。插件遵循“零核心代码改动、卸载必须可逆”的项目宪法。执行 `dsh plugin remove dsh-ui-appearance` 卸载后，插件会自动注销所有 Token 覆写、移除 `#dsw-appearance-bg` 图层与动态样式表，界面 100% 逐像素恢复 DSH 官方原生默认状态。

## 包结构

```
assets/
└── icon.svg                  # 插件图标（随包发布）
src/
├── index.ts                  # Host 半部(空 apply,零运行时依赖)
├── invariant.ts              # 运行时不变式伴生
├── appearance-settings.ts    # 设置类型、Schema 校验与默认值
└── client/
    ├── index.ts              # apply():localStorage 持久化、插槽注册
    ├── applier.ts            # DOM 应用器(token 覆写、三层背景、双向遮罩、毛玻璃)
    ├── composer-cutoff.ts    # 粘性输入区顶沿的聊天流渐隐裁切(叶级 mask, 保护 backdrop-filter)
    ├── host-selectors.ts     # 宿主与兼容第三方皮肤 DOM 选择器清单
    ├── tokens.ts             # 颜色角色 → token 映射、双模式预设、半透明烘焙
    ├── color.ts              # hex / rgba / WCAG 对比度 / OKLCH 感知色域转换
    ├── image.ts              # 图片预处理、OKLCH 主色采样与 derivePalette 衍生
    ├── url-load.ts           # URL 背景加载与图片/视频扩展名分流
    ├── blob-db.ts            # IndexedDB 底座(DB v2:图片+视频两 store)
    ├── image-store.ts        # IndexedDB 图片存储(键化引用与 GC)
    ├── video-store.ts        # IndexedDB 视频存储(200MB 上限与 GC)
    ├── color-scheme.ts       # v1/v2 配置快照导出/导入与材质预设(纯函数)
    ├── saved-presets.ts      # 本地命名预设 localStorage 存储与校验(最多 20 套)
    ├── settings-store.ts     # 设置镜像 store
    ├── locales.ts            # 中英文案
    └── AppearanceCustomizerRow.tsx + .module.css   # 设置行 UI
scripts/
├── verify-pack.ts            # 打包产物、ESM 导入与 CJS 沙箱导出校验
├── check-host-drift.ts       # DSH 宿主 CSS 模块后缀、data-* 属性与插槽契约巡检（不含第三方皮肤与 CSS 变量）
└── node-types.d.ts           # 工程脚本 Node 类型声明
tests/                        # 测试(`pnpm test` 独立运行,@deepseek-ai 运行时以 tests/stubs 桩替代)
└── browser/css-regression.browser.spec.ts  # Playwright Chromium CSS 级联与对比度回归
types/client.d.ts             # 手写 client 半部类型声明
cordis.patch.yml              # bundle patch
tsdown.standalone.config.ts   # 自包含构建
tsconfig.json                 # 源码与测试 TypeScript 配置(浏览器侧)
tsconfig.scripts.json         # check-host-drift 脚本与测试 TypeScript 配置(Node 侧隔离)
vitest.config.ts              # 独立测试配置(alias 指向 tests/stubs)
vitest.browser.config.ts      # Chromium 浏览器回归测试配置
lib/                          # 构建产物
```

`@deepseek-ai/*` 依赖全部为 optional peer，运行期由宿主提供；唯一运行时依赖是 `clsx`。`pnpm lint`、`pnpm typecheck`、`pnpm prepare`、`pnpm verify:pack`、`pnpm test` 与 `pnpm test:browser` 均在仓库内独立运行并通过（另提供可选的 `pnpm check:host-drift`）。

## License

MIT
