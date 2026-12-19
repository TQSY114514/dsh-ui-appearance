# 安全策略 / Security Policy

[English](#english) · [简体中文](#简体中文)

---

<a id="简体中文"></a>

## 简体中文

### 报告漏洞

请通过 **GitHub 私有漏洞披露（Security Advisory）** 报告，不要公开发 Issue：

仓库主页 → Security → **Report a vulnerability**

或直接访问：https://github.com/TQSY114514/dsh-ui-appearance/security/advisories/new

### 响应承诺

- 1 个工作日内确认收到报告
- 7 天内给出影响评估与修复时间表

### 安全范围

以下问题属于本仓库的安全范围：

- 插件代码自身：主题色与 CSS Token 覆写、DOM / 局部样式注入、图片与视频处理（类型/扩展名与 200MB 大小上限检查；图片解码失败时仍会回退保存原 Blob，视频编解码支持由浏览器在播放时判定而非保存前预校验）、远程 URL 背景加载（受浏览器 CORS 限制与 MIME / 大小校验）
- 客户端持久化：`localStorage`（`dsh-ui-appearance.settings` 与 `dsh-ui-appearance.saved-presets`）与 IndexedDB `dsh-ui-appearance`（对象存储 `images` 与 `videos`）读写与延迟垃圾回收
- 配置导入与预设校验：v1 / v2 快照 JSON 解析、数值边界清洗与原型键过滤（`__proto__`、`constructor`、`prototype`）
- 插件与宿主（DeepSeek Harness）扩展点交互边界上的问题

**不在范围内**：宿主本身的问题，请向 [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 报告；第三方依赖（含仅用于本地测试与构建的 `devDependencies`）的已知漏洞，请通过 Dependabot 告警跟踪。

### 处理流程

1. 确认漏洞、评估影响范围
2. 编写修复与回归测试
3. 发布修复版本，并在 Security Advisory 中披露
4. 涉及敏感信息（密钥、用户数据）的问题优先修复后公开

### 说明

本插件纯客户端运行，不收集任何遥测数据，也不涉及服务端存储：设置与本地命名预设保存在浏览器 `localStorage`，图片与视频 Blob 保存在 IndexedDB `dsh-ui-appearance` 的 `images` 与 `videos` 对象存储中（可解码且最长边超过 4096 像素的图片可能经重采样后保存；若旧版 `data:` URL 图片迁移至 IndexedDB 失败，旧设置会保留且该图片仍可能继续从 `localStorage` 读取，仅检查或清理 IndexedDB 不足以发现或移除它；从 URL 加载时由浏览器直接请求目标地址，并受 CORS 策略约束）。报告问题时请附上复现步骤、插件版本与浏览器 / 桌面端版本，便于定位。

---

<a id="english"></a>

## English

### Reporting a Vulnerability

Please report vulnerabilities privately via **GitHub Security Advisories** — do not open a public Issue:

Repository → Security → **Report a vulnerability**

Or visit directly: https://github.com/TQSY114514/dsh-ui-appearance/security/advisories/new

### Response Commitment

- Acknowledge receipt within 1 business day
- Provide an impact assessment and remediation timeline within 7 days

### Scope

The following areas are in scope for this repository:

- Plugin code itself: theme token and CSS overrides, DOM / scoped stylesheet injection, image and video processing (MIME/extension and 200MB cap checks; images that fail decoding still fall back to saving the original Blob, and video codec support is determined by the browser at playback rather than pre-validated before saving), and remote URL background loading (CORS-bound, MIME/size checked)
- Client-side persistence: `localStorage` (`dsh-ui-appearance.settings`, `dsh-ui-appearance.saved-presets`), IndexedDB `dsh-ui-appearance` (`images` and `videos` object stores), and deferred media garbage collection
- Snapshot and preset validation: v1 / v2 JSON parsing, numeric bounds clamping, and prototype-key filtering (`__proto__`, `constructor`, `prototype`)
- Plugin-to-host (DeepSeek Harness) extension point boundaries

**Out of scope**: Issues in the DeepSeek Harness host itself should be reported to [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness). Known advisories in third-party dependencies (including local test/build `devDependencies`) are tracked via Dependabot alerts.

### Remediation Process

1. Confirm the issue and assess impact
2. Author the fix and regression tests
3. Publish a patched release and disclose via Security Advisory
4. Prioritize private fixes for any issue involving sensitive data or credentials

### Notes

This plugin runs strictly client-side with zero telemetry and no server-side storage: settings and local named presets reside in browser `localStorage`, and media Blobs reside in IndexedDB `dsh-ui-appearance` (`images` and `videos` object stores; decodable images whose longest edge exceeds 4096px may be resampled before saving; if legacy `data:` URL image migration to IndexedDB fails, the old setting is retained and the image may still be read from `localStorage`, so inspecting or clearing IndexedDB alone may miss it; URL loads fetch directly from the browser under CORS rules). When reporting an issue, please include reproduction steps, plugin version, and browser or Desktop client version.
