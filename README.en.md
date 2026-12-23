# dsh-ui-appearance

[中文](README.md) · English · [Contributing](CONTRIBUTING.md)

A fine-grained appearance customization plugin for DeepSeek Harness — beyond fixed presets, featuring dual-mode 6-role palettes, 6-channel independent component opacity, component-level frosted glass, image/video backgrounds, and smart palette derivation; works on both WebUI and DSH Desktop.

[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com/p/TQSY114514/dsh-ui-appearance/)
[![npm version](https://img.shields.io/npm/v/dsh-ui-appearance.svg?style=flat-square&color=cb3837&labelColor=161b22&logo=npm&logoColor=white)](https://www.npmjs.com/package/dsh-ui-appearance)
[![downloads](https://img.shields.io/npm/dt/dsh-ui-appearance.svg?style=flat-square&color=3fb950&labelColor=161b22&label=downloads)](https://www.npmjs.com/package/dsh-ui-appearance)
[![CI](https://img.shields.io/github/actions/workflow/status/TQSY114514/dsh-ui-appearance/build.yml?style=flat-square&label=ci&labelColor=161b22&logo=githubactions&logoColor=white)](https://github.com/TQSY114514/dsh-ui-appearance/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/TQSY114514/dsh-ui-appearance.svg?style=flat-square&color=8250df&labelColor=161b22&label=release)](https://github.com/TQSY114514/dsh-ui-appearance/releases)
[![license](https://img.shields.io/npm/l/dsh-ui-appearance.svg?style=flat-square&color=8b949e&labelColor=161b22)](./LICENSE)

> Zero core-code changes: everything goes through the official plugin mechanism (`ctx.theme.overrideTokens()` theme extension point and the dedicated `settings.section` slot, with `settings.general.item` fallback on older hosts). Uninstalling restores the stock UI completely.

## Screenshots

![dsh-ui-appearance live demo](docs/demo.webp)

> [Watch the full 60s 1080p60 showcase video (Bilibili)](https://www.bilibili.com/video/BV1CjUVzUEuK/)

| Light wallpaper + frosted glass | Dark 0% panel + `/` slash menu |
|---|---|
| ![Light wallpaper frosted](docs/screenshot-wallpaper.png) | ![Dark slash overlay](docs/screenshot-slash-dark.webp) |

| 0% opacity + light blur (`5px`) | Settings panel (v0.2.0 controls overview) |
|---|---|
| ![Ultra-transparent glass](docs/screenshot-ultra-glass.webp) | ![Settings panel](docs/screenshot-settings.png) |

| High-blur wallpaper mood preview (wallpaper © MadYY) |
|---|
| ![High-blur wallpaper mood preview](docs/screenshot-wallpaper-madyy.png) |

It also works out of the box on **[DSH Desktop](https://github.com/anywhere-labs/deepseek-harness-desktop)** (install into the `desktop` profile; includes built-in punch-out compatibility for the custom Windows titlebar frame).

> Demo artwork notice: the light demo wallpaper depicts a character originally created by Shangshanwuxing (上善无形, Mingyue / 溟月) with maid outfit design by ZipZipPipe (CC BY-NC-SA 4.0, non-commercial demo only; excluded from this plugin's MIT license and not committed as raw artwork); the wallpaper in the high-blur mood preview is © MadYY ([source](docs/wallpaper-madYY.png)), shown for demonstration only. Users upload their own images or videos.

## Features

**Independent Dual-Mode Appearance** — Segmented tabs for "Light Mode" and "Dark Mode" at the top of the settings panel to configure 6 color roles and distinct presets independently. Dynamically adapts to host theme changes and the system `prefers-color-scheme`. Integrates a WCAG 2.1 auto-contrast algorithm (`a11yLabelStep`) to guarantee secondary text $\ge 7:1$ and tertiary text $\ge 4.5:1$, completely eliminating washed-out text on light mode and invisible icons on dark mode.

**Theme Colors** — 6 core color roles: accent, background, panel, input, text, border. Each role features a native color picker and precise HEX input with **WYSIWYG global color fidelity** (your chosen text color is never implicitly overwritten); primary action buttons, text selection highlights, and keyboard focus rings follow the accent color, while user message bubbles follow the panel color with smart local contrast guardrails.

**Wallpaper & Video Backgrounds (Up to 200MB)** — Upload or drag in images (JPG / PNG / WebP / GIF / AVIF), or **paste a URL to load in one click** (auto-routed by extension; works with CORS-friendly hosts). Stored directly as IndexedDB Blobs (zero heap memory duplication, free from localStorage quota; images over 4096px are proportionally downscaled, GIF animations preserved). Brightness is sampled on upload, and an **OKLCH perceptual palette** (`sampleAccentColor` / `derivePalette`) is derived automatically for uniform perceived lightness across hues. Supports hardware-accelerated **dynamic video backgrounds** (MP4 / WebM, muted loop playback, up to 200MB), along with **wallpaper fit (`cover` / `contain`) and a 3×3 focal point alignment grid** to keep subjects framed cleanly.

**Glassmorphism & Multi-Dimensional Independent Translucency** — **Main panels, sidebar, settings & modals, menus & popovers, composer input, and code blocks** each have independent 0%–100% continuous opacity sliders (keeping the settings dialog, dropdown menus, and popovers crisp and readable even when main chat surfaces are 100% transparent), plus **4 surface material quick-picks (Solid / Frosted / Translucent / Clear)** to switch translucency and blur presets in one click (`Clear` sets all 6 opacity channels to `0%` with `5px` light glass blur). **Frosted glass blur (`glassBlur`) is fully decoupled from background blur (`backgroundBlur`)**: background blur applies exclusively to the wallpaper/video canvas, while frosted glass targets UI surfaces (sidebar, composer input, `/` slash command menu, dropdown menus & popovers, message bubbles, code blocks, settings/modals, and modal backdrop masks). Includes **Low-power mode (Auto / On / Off)** to disable glass/background blur and freeze background video on its first frame. Inline code chips preserve a low-alpha accent tint with a dedicated "emphasis tint" slider; neutral interactive controls, buttons, and menu items bake alpha synchronously on hover, preventing sudden opaque snapping (`hover snapped opaque`).

**Three-Layer Background Architecture & Bidirectional Scrim** — An innovative 3-layer rendering system: canvas base layer (custom solid background color) + media layer (wallpaper/video with independent blur, opacity, fit, and focal point) + **bidirectional background scrim (`-100%` darken / `0%` off / `+100%` lighten)**. Lowering media opacity blends smoothly into your custom background color without white flash, while the bidirectional veil darkens bright wallpapers or lightens dark ones to preserve text contrast.

**Dedicated Dual-Mode Presets** — 5 curated light presets (Dawn, Sky, Mint, Sakura, Clay) + 6 classic dark presets (Default, Midnight, Ocean, Forest, Rose, Monochrome); apply with one click and fine-tune freely.

**v2 Complete Visual Snapshots & Local Named Presets** — Export a **v2 complete visual snapshot JSON** (dual-mode palettes, bidirectional scrim, wallpaper fit/focus, all 6 surface opacities, glass blur, and low-power mode — backwards-compatible with v1 color schemes, excluding local media and the master switch) straight to the clipboard; also save up to **20 local named presets** in browser `localStorage` (create, overwrite, delete, and sync across tabs; new names are refused once full rather than silently evicting older presets, while preserving your active wallpaper/video and master toggle).

Every change applies live — no refresh, no save button.

## Installation

### Option 1: npm one-liner (recommended)

```sh
dsh plugin --profile <name> add dsh-ui-appearance
```

### Option 2: one-command script (Windows, no npm account and no git needed)

```powershell
powershell -ExecutionPolicy Bypass -Command "Invoke-WebRequest 'https://raw.githubusercontent.com/TQSY114514/dsh-ui-appearance/main/install.ps1' -OutFile install.ps1; .\install.ps1"
```

The script pulls the pre-built package straight from the npm registry (the published tarball ships the built `lib/`), links it into the profile's own `node_modules` and registers it in that profile's `package.json` (a `dependencies` entry plus `dsh.profile.bundles`, matching what `dsh plugin add` produces) — idempotent, safe to re-run. Optional parameters:

```powershell
.\install.ps1 -Version '0.2.1'     # pin a version (default: latest release)
.\install.ps1 -DshHome 'D:\.dsh'    # custom DSH home (default %DSH_HOME% or %USERPROFILE%\.dsh)
.\install.ps1 -ProfileName 'web'    # target profile (default web; must be initialized)
```

### Option 3: from source (verified end to end)

```sh
git clone https://github.com/TQSY114514/dsh-ui-appearance.git
dsh plugin --profile <name> add file:<path-to-clone>
```

Uninstall: `dsh plugin --profile <name> remove dsh-ui-appearance` (for the script install, delete the junction under the profile's `node_modules` plus the `dependencies`/`bundles` entries it added to the profile's `package.json`).

**Updating**: after a new release, simply re-run `add` or the install script to upgrade to the latest version.

> **DSH Desktop users**: Desktop keeps its own profiles, independent from the WebUI. All three methods above work — just install into the profile Desktop actually activates (named `desktop` by default; inside the built-in Desktop terminal, a plain `dsh plugin` already targets the active profile).

> Both installation paths (npm registry and `file:` source install) are verified end to end: the host half has zero `@deepseek-ai` runtime dependencies, and both the browser and the Host load correctly. After cloning, `pnpm install` builds automatically; after code changes, re-run `pnpm install && pnpm prepare` and restart `dsh web`.
> Release history: [CHANGELOG.md](CHANGELOG.md).

## Usage

1. Open the WebUI and go directly to **Settings → Appearance** in the sidebar (on older hosts without dedicated section slots, it falls back under Settings → General).
2. Pick a preset for a quick skin, fine-tune the 6 color roles with pickers or HEX input, upload or drag in a wallpaper/video, and drag the ambience and interface sliders (use the **Enable appearance customization** toggle at the top to pause customization anytime without losing your saved settings).
3. Done. Everything applies live — no refresh, no save.

Settings panel at a glance:

| Section | Controls |
|---|---|
| Header toggle | **Enable appearance customization** master switch (disabling immediately pauses customization and restores the stock UI while keeping all saved colors, opacities, and backgrounds intact) |
| Mode & Presets | Independent Light Mode (Default / Dawn / Sky / Mint / Sakura / Clay) and Dark Mode (Default / Midnight / Ocean / Forest / Rose / Monochrome) presets; free to keep tuning after applying |
| Theme colors | 6 roles × (picker + HEX): accent, background, panel, input, text, border (WYSIWYG global fidelity with automatic contrast guardrails on bubbles, buttons, and selection; OKLCH auto-palette on wallpaper upload) |
| Background | Image upload/replace/remove, video upload/remove, **load from URL (image/video)**, image opacity, background blur, **bidirectional scrim (`-100%` darken / `0%` off / `+100%` lighten)**, **background fit (`Cover` / `Contain`) & 3×3 focal point alignment** |
| Interface | **Material presets (Solid / Frosted / Translucent / Clear)**, **Low-power mode** (Auto / On / Off — disables glass/background blur and pauses background video on its first frame), panel opacity, sidebar opacity, settings & modal opacity, menu & popover opacity, input opacity, code-block opacity, emphasis tint, glass blur |
| Snapshots & presets | **Export snapshot / Import snapshot** (JSON text — v2 complete visual snapshots, backwards-compatible with v1 color schemes), **Saved presets** (save / apply / overwrite / delete up to 20 local presets, synced across tabs) |

## Persistence & reset

- Settings live in browser localStorage (key `dsh-ui-appearance.settings`) and local named presets live in `dsh-ui-appearance.saved-presets`; both survive refresh and restart and sync across tabs.
- Removing the plugin from the profile restores the stock UI: disposal reclaims every overridden token, stylesheet and background layer.
- Note: settings follow the browser — switching browsers or clearing site data loses them; wallpapers are stored at original quality in IndexedDB (localStorage only carries the record key), free from the localStorage quota, and persistent storage is requested from the browser to lower eviction risk.

## How it works

| Capability | Mechanism |
|---|---|
| **Colors, OKLCH Palette & Contrast** | `ctx.theme.overrideTokens()` overrides `--dsw-alias-*` semantic tokens with dual-mode independence and WYSIWYG color fidelity. Wallpaper accent sampling and coordinated palette derivation (`sampleAccentColor` / `derivePalette`) operate in **perceptual OKLCH color space** (`color.ts`) for uniform perceived luminance across hues. Built-in WCAG 2.1 dynamic contrast algorithm (`a11yLabelStep`) guarantees secondary text $\ge 7:1$ and tertiary text $\ge 4.5:1$; local contrast guardrails (`bubbleInk` compositing panel opacity against canvas/wallpaper, `selectionColors`, and `onInk`) preserve custom text colors when readable and automatically prevent unreadable collisions |
| **Three-Layer Background & Framing** | Three decoupled layers (base canvas + media layer + bidirectional scrim), pushed to `position: fixed; z-index: -1`. The top scrim renders a dark or light readability veil based on `scrim` (`-1..1`), while `backgroundFit` (`cover`/`contain`) and `backgroundPositionX/Y` drive both the image layer and `<video>` `object-fit` / `object-position`. When wallpaper/video is active, the official host base (`--dsw-alias-bg-base`) is **punched to transparent**, leaving `#root` free of `position`/`z-index` to eliminate stacking context traps and keep dialogs always on top |
| **Component-Level Glass & Anti-Bleed** | Background blur uses a canvas `filter: blur` with `inset: -48px` extension to eliminate translucent vignetting at screen edges; frosted glass (`glassBlur`) is decoupled into component-level `backdrop-filter`, using `::before` pseudo-element isolation on the sidebar (`[class*="_sidebarCol"]::before`) and composer card (`[data-composer-card]::before`) so Windows desktop `position: fixed` titlebar buttons are never trapped and the `/` slash command overlay is never clipped by a CSS Backdrop Root |
| **Hover Feedback Closure** | Neutral control and button hover tokens (`--dsw-alias-interactive-bg-hover` and `-solid`) bake opacity synchronously under translucent mode, fine-tuning lightness (10%~15%) while strictly revealing background to prevent sudden opaque snapping (`hover snapped opaque`) |
| **Native Video Streaming** | Hardware-accelerated Chromium native streaming with muted loop playback. Videos are stored directly as IndexedDB Blobs (up to 200MB) without Base64 encoding and with zero extra heap duplication |
| **Snapshots, Saved Presets & GC** | Settings persist in `localStorage` (`dsh-ui-appearance.settings`), and local named presets persist as validated v2 snapshot envelopes in `dsh-ui-appearance.saved-presets` (up to 20 presets, refusing new names when full instead of evicting existing ones, excluding media keys and master toggle, with quota-error feedback), both synced across tabs via `storage` events; `color-scheme.ts` supports v2 snapshot export/import with v1 scheme compatibility. Media lives in `IndexedDB`, and `src/client/index.ts` queues old Blob deletions and flushes them only after settings persistence succeeds (preventing dangling keys on quota errors) |

## Compatibility & limitations

- **Works Across Platforms**: Full support for WebUI and [DSH Desktop](https://github.com/anywhere-labs/deepseek-harness-desktop) (both advanced and compatible modes); includes an automated punch-through patch for Windows custom titlebar frames (`.BynINW_frame`, [#31](https://github.com/TQSY114514/dsh-ui-appearance/issues/31)).
- **Dual-Mode Independent Palettes**: Saves two independent sets of 6-color palettes and presets for Light and Dark modes, smoothly adapting to system and host color schemes.
- **Aspect-Ratio Framing & Low-Power Mode**: Supports `cover` / `contain` fit and 3×3 focal positioning for ultrawide, portrait, and multi-monitor wallpapers; translucency is pre-baked as CSS `rgba()` with automatic transition freezing during active slider drags for 60fps responsiveness; low-end devices can switch on **Low-power mode** (or leave on **Auto** to follow system accessibility preferences) or pick the **Solid** material preset to disable all live blur and looping video playback.
- **Large Media Support**: Original images are stored losslessly in IndexedDB (auto-scaled proportionally above 4096px as WebP, GIF animations preserved within bounds); video ceiling expanded to 200MB with drag-and-drop and URL loading.
- **Snapshot & Preset Isolation**: v2 snapshots and local named presets only carry dual-mode palettes and non-media visual settings (opacities, blur, scrim, fit/focus, low-power mode) — importing or applying a preset never overwrites your active local wallpaper/video or disables the master toggle.
- **Syntax Highlighting & Bubbles**: Code syntax highlighting (Shiki) follows independent syntax language rules; user message bubbles follow panel color and opacity (with adaptive text and selection contrast) while AI responses remain transparent.

## FAQ

- **Q: The "Appearance" section does not appear in DSH settings after installation or update?**
  - **Check Profile**: Verify the plugin is installed to the active profile (DSH Desktop defaults to `desktop`, WebUI defaults to `web`; run `dsh plugin list` to check).
  - **Build & Restart**: When installing from source, ensure `pnpm prepare` was run to compile `lib/` before restarting DSH services (e.g. `dsh web`).
  - **Clear Cache**: Hard-refresh via `Ctrl + F5` (`Cmd + Shift + R` on macOS) to purge old bundle caches.

- **Q: Why does the UI still show a solid background with no wallpaper/video visible?**
  - **Punch-through Occlusion**: The background layer sits at `z-index: -1`, revealing itself by setting `--dsw-alias-bg-base` to `transparent`. If an opaque **third-party skin** is active (e.g. themes hardcoding solid colors onto `body` or `#root`), the transparent punch-hole is blocked. Deactivate third-party opaque skins or reduce their opacity.
  - **Windows Desktop Custom Frame**: Upgrade to the latest plugin version; automated punch-through for Windows desktop titlebar frames is built-in ([#31](https://github.com/TQSY114514/dsh-ui-appearance/issues/31)).

- **Q: Why doesn't the "Glass Blur" slider show a frosted effect on the sidebar/input/settings panel? And how do I keep the settings dialog readable when the main chat is 100% transparent?**
  - **Pair with Translucency**: Frosted glass (`backdrop-filter`) requires a translucent surface to reveal the blurred backdrop behind it. If "Sidebar Opacity", "Input Opacity", or "Settings & Modal Opacity" is left at `100%` (fully solid), the opaque fill hides the blur; lower the corresponding opacity slider to `40%–80%` (or click the **Frosted / Translucent / Clear** material preset) to let the frosted glass shine through.
  - **Independent Opacity Channels**: Main panels, sidebar, settings & modals, menus & popovers, composer input, and code blocks each have their own opacity slider. You can set "Panel Opacity" to `0%` for an unobstructed wallpaper in the chat view while keeping "Settings & Modal Opacity" and "Menu & Popover Opacity" at `80%–100%` with "Glass Blur" enabled for crisp readability.

- **Q: Why are there no manual "Invert" buttons? When does automatic color inversion trigger, and how do I reset a single color role?**
  - **Global WYSIWYG Fidelity**: Whenever you explicitly pick a "Text" color, global surfaces (chat area, sidebar, settings panel) **100% preserve your exact chosen color** without implicitly flipping it to black or white.
  - **4 Automatic Contrast / Inversion Scenarios**:
    1. **User Message Bubbles**: When "Text" is left at default, or when your custom text color has insufficient contrast ($< 3.5:1$) against the effective bubble backdrop (compositing panel color, panel opacity, and underlying background/wallpaper), bubble text automatically flips to high-contrast light or dark ink.
    2. **Solid Accent Buttons & Badges**: Text and icons on solid accent fills (Send button, "Active" mode badge) always auto-pair with light or dark ink based on accent luminance; the top-left `"harness"` badge letters always invert against the global text color.
    3. **Text Selection (`::selection`)**: Uses `accent` background + auto-contrasting text by default; if the bubble color is too close to the accent hue ($< 2.2:1$), selection inside the bubble automatically switches to an inverted high-contrast highlight.
    4. **Default Light Mode + Dark Wallpaper**: When "Text" is left at default in Light Mode, uploading a dark wallpaper automatically flips the default dark text to light ink.
  - **Resetting a Single Color Role**: Clear the HEX input box for that color role and press Enter (or click away) to restore that individual role back to its stock default.

- **Q: Video background shows black screen or fails to play?**
  - **Codec Compatibility**: Chromium natively supports hardware decoding for **H.264 (MP4)** and **VP8 / VP9 (WebM)**. If the video uses unsupported codecs (such as HEVC / H.265, certain `.mov` containers, or specific audio tracks), decoding will fail. Please re-encode with tools like HandBrake or FFmpeg to standard H.264 MP4 before uploading.

- **Q: Pasting an image or video URL fails to load?**
  - **CORS & Hotlink Protection**: Due to browser security sandboxes, remote URLs must allow cross-origin requests (CORS headers) without strict hotlink protection. For restricted links, download the file locally and drag it in (stored directly in IndexedDB with zero network dependency).

- **Q: Does resetting settings or frequently changing videos bloat the disk?**
  - **No**. When replacing or removing wallpaper/video or clicking "Reset all to default", the plugin queues superseded keys and calls `deleteImage` / `deleteVideo` to remove old Blobs from IndexedDB only after the updated settings persist to `localStorage` (avoiding dangling keys if storage writes fail).

- **Q: Where are my appearance configurations saved? How to backup and sync across devices?**
  - Settings and local named presets are saved in browser `localStorage`, while images and videos live in `IndexedDB`.
  - **Backup & Local Presets**: Under the "Snapshots & presets" section in the panel, save your current setup as a **Saved preset** (up to 20 presets for instant one-click switching) or click **Export snapshot** to copy a v2 snapshot JSON (backwards-compatible with v1 color schemes). Paste and click **Import snapshot → Apply** on any other device or browser to restore your complete palette, opacities, glass, and scrim settings (leaving local wallpapers/videos untouched). Share your snapshots in GitHub Discussions!

- **Q: Does uninstalling the plugin leave stale styles or break the stock DSH UI?**
  - **Completely clean**. The plugin adheres strictly to the "Zero core modification, 100% reversible" manifesto. Executing `dsh plugin remove dsh-ui-appearance` unregisters all token overrides, removes `#dsw-appearance-bg` and dynamic stylesheets, and restores the stock UI with pixel-perfect fidelity.

## Package layout

```
assets/
└── icon.svg                  # Plugin icon (shipped in package)
src/
├── index.ts                  # Host half (empty apply, zero runtime deps)
├── invariant.ts              # Runtime invariant companion
├── appearance-settings.ts    # Settings types, schema validation & defaults
└── client/
    ├── index.ts              # apply(): localStorage persistence, slot registration
    ├── applier.ts            # DOM applier (token overrides, 3-layer background, scrim, glass)
    ├── composer-cutoff.ts    # Transcript cutoff at the composer seat (leaf masks, preserves backdrop-filter)
    ├── host-selectors.ts     # Host & compatible third-party skin DOM selector registry
    ├── tokens.ts             # Color roles → token mapping, dual-mode presets, alpha baking
    ├── color.ts              # hex / rgba / WCAG contrast / OKLCH perceptual conversions
    ├── image.ts              # Image prep, OKLCH accent sampling & derivePalette derivation
    ├── url-load.ts           # URL background loader & image/video extension routing
    ├── blob-db.ts            # IndexedDB base (DB v2: image + video stores)
    ├── image-store.ts        # IndexedDB image storage (keyed reference & GC)
    ├── video-store.ts        # IndexedDB video storage (200MB cap & GC)
    ├── color-scheme.ts       # v1/v2 snapshot export/import & material presets (pure functions)
    ├── saved-presets.ts      # Local named presets in localStorage (validated, max 20)
    ├── settings-store.ts     # Settings mirror store
    ├── locales.ts            # zh/en copy
    └── AppearanceCustomizerRow.tsx + .module.css   # Settings row UI
scripts/
├── verify-pack.ts            # Package contents, ESM import & CJS sandbox verification
├── check-host-drift.ts       # DSH host CSS module suffix, data-* attribute & slot contract checker (excludes third-party skins & CSS vars)
└── node-types.d.ts           # Node type declarations for engineering scripts
tests/                        # Tests (`pnpm test` runs standalone; @deepseek-ai runtime replaced by tests/stubs)
└── browser/css-regression.browser.spec.ts  # Playwright Chromium CSS cascade & contrast regression
types/client.d.ts             # Hand-written client-half type declarations
cordis.patch.yml              # Bundle patch
tsdown.standalone.config.ts   # Self-contained build
tsconfig.json                 # Source & test TypeScript config (browser side)
tsconfig.scripts.json         # TypeScript config for check-host-drift script & test (isolated Node side)
vitest.config.ts              # Standalone test config (aliases to tests/stubs)
vitest.browser.config.ts      # Chromium browser regression test config
lib/                          # Build output
```

All `@deepseek-ai/*` dependencies are optional peers provided by the host at runtime; the only runtime dependency is `clsx`. `pnpm lint`, `pnpm typecheck`, `pnpm prepare`, `pnpm verify:pack`, `pnpm test`, and `pnpm test:browser` all run standalone and pass in this repo (with optional `pnpm check:host-drift`).

## License

MIT
