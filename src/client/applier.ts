/**
 * DOM applier for appearance settings: owns one stylesheet and one fixed
 * background layer element. Forwards the active token overrides into
 * ctx.theme and exposes live CSS variables the stylesheet consumes. Every
 * write is retracted on dispose, so disabling the plugin restores the stock
 * UI exactly.
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the ctx.theme Context merge (client bundle purity gate).
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import type { AppearanceSettings } from '../appearance-settings.ts'
import { DEFAULT_SETTINGS } from '../appearance-settings.ts'
import { accentOnInk, buildTokenOverrides, bubbleInk, composerButtonColors, onInk, OVERRIDE_SOURCE, primaryButtonInk, selectionColors } from './tokens.ts'
import { mixHex, withAlpha } from './color.ts'
import { getImage } from './image-store.ts'
import { HOST_SELECTORS, THIRD_PARTY_SELECTORS } from './host-selectors.ts'
import { getVideo } from './video-store.ts'
import { createComposerCutoff, type ComposerCutoffHandle } from './composer-cutoff.ts'

/** Background layer element id (the stylesheet targets it). */
export const BG_LAYER_ID = 'dsw-appearance-bg'
/** Stylesheet element id owned by this plugin. */
export const STYLE_ID = 'dsw-appearance-styles'

/** CSS variables the applier writes on body, consumed by the stylesheet. */
const BODY_VARIABLES = [
  '--dsw-appearance-bg-image',
  '--dsw-appearance-bg-opacity',
  '--dsw-appearance-bg-size',
  '--dsw-appearance-bg-pos',
  '--dsw-appearance-bg-base-light',
  '--dsw-appearance-bg-base-dark',
  '--dsw-appearance-blur',
  '--dsw-appearance-glass-filter',
  '--dsw-appearance-scrim',
  '--dsw-appearance-scrim-fill',
  '--dsw-appearance-selection-bg-light',
  '--dsw-appearance-selection-fg-light',
  '--dsw-appearance-selection-bg-dark',
  '--dsw-appearance-selection-fg-dark',
  '--dsw-appearance-bubble-selection-bg-light',
  '--dsw-appearance-bubble-selection-fg-light',
  '--dsw-appearance-bubble-selection-bg-dark',
  '--dsw-appearance-bubble-selection-fg-dark',
  '--dsw-appearance-bubble-ink-light',
  '--dsw-appearance-bubble-ink-dark',
  '--dsw-appearance-bubble-ink-fg-light',
  '--dsw-appearance-bubble-ink-fg-dark',
  '--dsw-appearance-accent-ink-light',
  '--dsw-appearance-accent-ink-dark',
  '--dsw-appearance-primary-fill-ink-light',
  '--dsw-appearance-primary-fill-ink-dark',
  '--dsw-appearance-primary-hover-ink-light',
  '--dsw-appearance-primary-hover-ink-dark',
  '--dsw-appearance-composer-primary-fill-light',
  '--dsw-appearance-composer-primary-hover-light',
  '--dsw-appearance-composer-info-fill-light',
  '--dsw-appearance-composer-info-hover-light',
  '--dsw-appearance-composer-primary-fill-dark',
  '--dsw-appearance-composer-primary-hover-dark',
  '--dsw-appearance-composer-info-fill-dark',
  '--dsw-appearance-composer-info-hover-dark',
  '--dsw-appearance-modal-l1-light',
  '--dsw-appearance-modal-l1-dark',
  '--dsw-appearance-modal-l2-light',
  '--dsw-appearance-modal-l2-dark',
  '--dsw-appearance-modal-l3-light',
  '--dsw-appearance-modal-l3-dark',
  '--dsw-appearance-modal-overlay-light',
  '--dsw-appearance-modal-overlay-dark',
  '--dsw-appearance-modal-mod-light',
  '--dsw-appearance-modal-mod-dark',
  '--dsw-appearance-modal-nav-active-light',
  '--dsw-appearance-modal-nav-active-dark',
  '--dsw-appearance-modal-nav-hover-light',
  '--dsw-appearance-modal-nav-hover-dark',
  '--dsw-appearance-popover-l1-light',
  '--dsw-appearance-popover-l1-dark',
  '--dsw-appearance-popover-l2-light',
  '--dsw-appearance-popover-l2-dark',
  '--dsw-appearance-popover-l3-light',
  '--dsw-appearance-popover-l3-dark',
  '--dsw-appearance-popover-mod-light',
  '--dsw-appearance-popover-mod-dark',
  '--dsw-appearance-popover-hover-light',
  '--dsw-appearance-popover-hover-dark',
] as const

/**
 * Static sheet: the background layer is pushed to `z-index: -1` so it paints
 * below all content but above the body background — surfaces painted with
 * translucent tokens still show the image through, and no stacking context is
 * created on #root. `inset: -48px` gives the blur filter room so edges never
 * show transparent bleed.
 *
 * #root is deliberately left untouched: no `position`/`z-index`, no
 * `backdrop-filter`. A non-none backdrop-filter turns #root into the
 * containing block of every fixed-position descendant (menus, tooltips,
 * toasts), and any `z-index` traps those descendants in a stacking context
 * scoped to #root — whose own effective z then sits at the page level. Either
 * would let top-level third-party panels (e.g. dsh-better-sidebar's
 * `position: fixed; z-index: 40` panel) paint over the DSH settings dialog
 * (`position: fixed; z-index: 1000`, a descendant of #root). Pushing the
 * wallpaper layer to -1 instead of lifting #root keeps fixed overlays at the
 * top level, so the dialog always wins. Blurring the wallpaper directly is
 * visually equivalent here — the only thing behind #root is this layer — and
 * leaves fixed positioning alone.
 *
 * Three-layer composition:
 * 1. Base canvas: holds the user's customized background color (or mode fallback).
 * 2. Media layer (::before / video): paints wallpaper with opacity and blur.
 *    Lowering opacity smoothly blends the media into the base canvas color.
 * 3. Scrim layer (::after): applies the uniform readability veil on top of media.
 */
const SHEET = `
#${BG_LAYER_ID} {
  position: fixed;
  inset: -48px;
  z-index: -1;
  pointer-events: none;
  background-color: var(--dsw-appearance-bg-base-light, #ffffff);
}
#${BG_LAYER_ID}[data-bg-fit="contain"] {
  inset: 0;
}
${HOST_SELECTORS.darkModeRoot} #${BG_LAYER_ID} {
  background-color: var(--dsw-appearance-bg-base-dark, #151517);
}
#${BG_LAYER_ID}::before {
  content: "";
  position: absolute;
  inset: 0;
  background-repeat: no-repeat;
  background-position: var(--dsw-appearance-bg-pos, 50% 50%);
  background-size: var(--dsw-appearance-bg-size, cover);
  background-image: var(--dsw-appearance-bg-image, none);
  opacity: var(--dsw-appearance-bg-opacity, 1);
  filter: blur(var(--dsw-appearance-blur, 0px));
}
#${BG_LAYER_ID}[data-video]::before {
  display: none;
}
#${BG_LAYER_ID} video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: var(--dsw-appearance-bg-size, cover);
  object-position: var(--dsw-appearance-bg-pos, 50% 50%);
  display: none;
  opacity: var(--dsw-appearance-bg-opacity, 1);
  filter: blur(var(--dsw-appearance-blur, 0px));
}
#${BG_LAYER_ID}[data-video] video {
  display: block;
}
#${BG_LAYER_ID}::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: var(--dsw-appearance-scrim-fill, transparent);
}
/* Windows desktop host frame punch-out (Issue #31):
   In DSH 0.2.0 desktop on Windows, [data-windows-titlebar] adds an opaque
   "background: var(--dsw-specific-sidebar-fill)" to the three-column outer frame
   (.BynINW_frame) and its titlebar drag strip (:before). Because this outer frame
   encloses the entire viewport, its opaque sidebar-fill completely covers the
   #dsw-appearance-bg layer, preventing the wallpaper from showing on the main
   chat area until surfaceAlpha reduces the sidebar fill's opacity.
   On macOS the host natively sets "[data-platform=darwin] .BynINW_frame { background: 0 0 }".
   When background media is active (data-dsw-has-bg), punch out the Windows frame
   and its drag strip to transparent so the wallpaper reveals through the main canvas,
   aligning Windows desktop behavior with Web and macOS. */
${HOST_SELECTORS.windowsTitlebarFrame} {
  background: transparent !important;
}
${HOST_SELECTORS.windowsTitlebarFrameBefore} {
  background: transparent !important;
}
/* Right-sidebar fullscreen backdrop & occluded-column suppression (Issue #53):
   1. Third-party skin adapters (e.g. dsh-skins / dsh-web-all) paint an opaque
      'background-color: rgb(from var(--dsw-alias-bg-base) r g b / 1) !important'
      on [data-sidebar-right-panel="fullscreen"][data-sidebar-right-open].
      When dsh-ui-appearance punches out --dsw-alias-bg-base to transparent
      (rgba(0, 0, 0, 0)), CSS relative color elevates it to solid #000000,
      covering the wallpaper while leaving positive z-index center elements
      (tabs z:1, composer z:9) exposed. Override with higher (#root) specificity
      so the fullscreen panel shell stays transparent and shows the wallpaper.
   2. DSH keeps _centerCol (and on non-Windows non-drawer shells, _sidebarCol
      and _leadingSeat) mounted behind the fullscreen rightbar, relying on an
      opaque --dsw-alias-bg-base on Dockkit's ._tabHost to hide them. When
      background media or surfaceAlpha < 1 makes ._tabHost transparent or
      translucent, hide those occluded columns with opacity: 0 +
      visibility: hidden + pointer-events: none (preserving grid tracks and
      scroll position while ensuring descendants with visibility: visible
      cannot bleed through). On Windows desktop ([data-windows-titlebar]) the
      fullscreen panel stops at --dsh-windows-sidebar-width, so _sidebarCol
      stays visible; in narrow drawer mode ([data-sidebar-drawer]) the drawer
      sits at z-index 71 above fullscreen and stays interactive. */
${HOST_SELECTORS.rightbarFullscreenPanel} {
  background: transparent !important;
}
${HOST_SELECTORS.rightbarFullscreenCenterCol} {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
${HOST_SELECTORS.rightbarFullscreenSidebarCol} {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#root ::selection {
  background: var(--dsw-appearance-selection-bg-light, var(--dsw-alias-brand-primary));
  color: var(--dsw-appearance-selection-fg-light, var(--dsw-alias-label-primary-foreground));
}
#root ${HOST_SELECTORS.userBubble}::selection,
#root ${HOST_SELECTORS.userBubble} ::selection {
  background: var(--dsw-appearance-bubble-selection-bg-light, var(--dsw-alias-brand-primary));
  color: var(--dsw-appearance-bubble-selection-fg-light, var(--dsw-alias-label-primary-foreground));
}
${HOST_SELECTORS.darkModeRoot} #root ::selection {
  background: var(--dsw-appearance-selection-bg-dark, var(--dsw-alias-brand-primary));
  color: var(--dsw-appearance-selection-fg-dark, var(--dsw-alias-label-primary-foreground));
}
${HOST_SELECTORS.darkModeRoot} #root ${HOST_SELECTORS.userBubble}::selection,
${HOST_SELECTORS.darkModeRoot} #root ${HOST_SELECTORS.userBubble} ::selection {
  background: var(--dsw-appearance-bubble-selection-bg-dark, var(--dsw-alias-brand-primary));
  color: var(--dsw-appearance-bubble-selection-fg-dark, var(--dsw-alias-label-primary-foreground));
}
#root :focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}
/* Freeze transitions during active slider / color-picker drags so rapid
   token updates (like input opacity applied to the send button) render at
   60fps without jitter. data-dsw-sliding is set by the row's drag handlers;
   the :active color-input rule is a belt-and-suspenders for the native
   picker keeping focus without pointer events. */
body:has(input[type="range"]:active) *,
body:has(input[type="color"]:active) *,
body[data-dsw-sliding] * {
  transition-duration: 0s !important;
}
/* Bubble contrast fallback: user-message bubbles paint their background with
   --dsw-specific-bubble and their text with the global --dsw-alias-label-primary
   (there is no bubble foreground token). When the bubble text color lacks
   readable contrast (< 3.5:1) against the effective bubble surface, scope
   --dsw-alias-label-primary to the bubble subtree only — CSS custom
   properties inherit through its DOM, so markdown and links referencing the
   token follow too. Excludes tooltip bubbles ([data-side], [data-portal])
   which use --dsw-alias-tooltip-bg / --dsw-alias-tooltip-label. */
/* User-message bubble legibility (Issue #27): inside user bubbles, inline
   file/skill/session reference chips (.refChip in user-text.module.css) use
   color: var(--dsw-alias-state-business-primary). Pointing the business/brand
   foreground tokens at --dsw-alias-label-primary inside the bubble ensures
   reference chips always inherit the bubble's readable foreground ink, while a
   subtle translucent pill + underline preserves chip distinction. */
#root ${HOST_SELECTORS.userBubble} {
  --dsw-alias-state-business-primary: var(--dsw-alias-label-primary);
  --dsw-alias-brand-primary: var(--dsw-alias-label-primary);
  --dsw-alias-label-primary-foreground: var(--dsw-alias-label-primary-inverted);
}
#root ${HOST_SELECTORS.userBubble} ${HOST_SELECTORS.userBubbleRefChip} {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent);
  padding: 1px 6px;
  border-radius: 6px;
  text-decoration: underline;
  text-underline-offset: 2px;
}
${HOST_SELECTORS.lightModeRootGuard} body[data-dsw-bubble-ink-light]:not([data-ds-dark-theme]):not([data-theme="dark"]) #root ${HOST_SELECTORS.userBubble} {
  --dsw-alias-label-primary: var(--dsw-appearance-bubble-ink-light);
  --dsw-alias-label-secondary: var(--dsw-appearance-bubble-ink-light);
  --dsw-alias-state-business-primary: var(--dsw-appearance-bubble-ink-light);
  --dsw-alias-brand-primary: var(--dsw-appearance-bubble-ink-light);
  --dsw-alias-label-primary-inverted: var(--dsw-appearance-bubble-ink-fg-light);
  --dsw-alias-label-primary-foreground: var(--dsw-appearance-bubble-ink-fg-light);
}
${HOST_SELECTORS.lightModeRootGuard} body[data-dsw-bubble-ink-light]:not([data-ds-dark-theme]):not([data-theme="dark"]) #root ${HOST_SELECTORS.userBubble} a {
  color: inherit;
  text-decoration: underline;
}
${HOST_SELECTORS.darkModeHtmlRoot} body[data-dsw-bubble-ink-dark] #root ${HOST_SELECTORS.userBubble},
${HOST_SELECTORS.darkModeBodyRoot}[data-dsw-bubble-ink-dark] #root ${HOST_SELECTORS.userBubble} {
  --dsw-alias-label-primary: var(--dsw-appearance-bubble-ink-dark);
  --dsw-alias-label-secondary: var(--dsw-appearance-bubble-ink-dark);
  --dsw-alias-state-business-primary: var(--dsw-appearance-bubble-ink-dark);
  --dsw-alias-brand-primary: var(--dsw-appearance-bubble-ink-dark);
  --dsw-alias-label-primary-inverted: var(--dsw-appearance-bubble-ink-fg-dark);
  --dsw-alias-label-primary-foreground: var(--dsw-appearance-bubble-ink-fg-dark);
}
${HOST_SELECTORS.darkModeHtmlRoot} body[data-dsw-bubble-ink-dark] #root ${HOST_SELECTORS.userBubble} a,
${HOST_SELECTORS.darkModeBodyRoot}[data-dsw-bubble-ink-dark] #root ${HOST_SELECTORS.userBubble} a {
  color: inherit;
  text-decoration: underline;
}
/* Scoped on-accent foreground ink: when the user customizes accent, rebind
   --dsw-alias-label-primary-foreground ONLY on controls whose background is
   --dsw-alias-brand-primary / --dsw-alias-button-primary-fill (primary buttons,
   active feedback chips, checked switches, onboarding checkboxes, and
   explicit accent badges), covering both #root and body-level portals while
   leaving neutral label-primary consumers (QuestionComposer checkboxes,
   step indicators, danger buttons) paired with global text. */
${HOST_SELECTORS.lightModeRootGuard} body[data-dsw-accent-ink-light]:not([data-ds-dark-theme]):not([data-theme="dark"]) ${HOST_SELECTORS.accentSurfaceControls} {
  --dsw-alias-label-primary-foreground: var(--dsw-appearance-accent-ink-light);
}
${HOST_SELECTORS.darkModeHtmlRoot} body[data-dsw-accent-ink-dark] ${HOST_SELECTORS.accentSurfaceControls},
${HOST_SELECTORS.darkModeBodyRoot}[data-dsw-accent-ink-dark] ${HOST_SELECTORS.accentSurfaceControls} {
  --dsw-alias-label-primary-foreground: var(--dsw-appearance-accent-ink-dark);
}
/* Master switch thumb & active badge on-brand ink: track effective brand fill
   (stock or custom accent) rather than global label-primary-foreground, which
   follows user text customization and can invert into the stock brand track. */
${HOST_SELECTORS.lightModeRootGuard} ${HOST_SELECTORS.lightModeBodyGuard} {
  --dsw-appearance-brand-on-ink: var(--dsw-appearance-primary-fill-ink-light);
}
${HOST_SELECTORS.darkModeHtmlRoot} body,
${HOST_SELECTORS.darkModeBodyRoot} {
  --dsw-appearance-brand-on-ink: var(--dsw-appearance-primary-fill-ink-dark);
}
/* Solid tags legibility (Issue: Agent Presets "新任务默认"):
   DSH's stock Tag component pairs background: var(--dsw-alias-label-primary)
   with color: var(--dsw-alias-bg-layer-3). Because bg-layer-3 is a surface
   token that becomes translucent when surfaceAlpha < 1 (and completely
   transparent at surfaceAlpha: 0), the text in solid tags becomes invisible
   against the opaque label-primary pill. Enforce the high-contrast inverted
   label ink on all solid tags. */
:is(#root, body) ${HOST_SELECTORS.solidTag} {
  color: var(--dsw-alias-label-primary-inverted) !important;
}
/* dsh-better-sidebar (verified on 0.30.1 / 0.33.0) checked switch thumbs & solid buttons:
   dsh-better-sidebar pairs opaque --dsw-alias-button-primary-fill switch
   tracks and --dsw-alias-label-primary buttons (.done / .pluginCopyBtn)
   with --dsw-alias-bg-layer-3 for the thumb/text. Because bg-layer-3 is a
   surface token baked with modalAlpha inside settings dialogs (turning
   transparent at modalAlpha: 0), checked switch thumbs vanish into solid
   pills and solid button labels disappear.
   - Gate all rules behind html[data-dsw-translucent-modal] (modalAlpha < 1) and
     scope switch thumbs inside dialog containers so stock opaque mode and
     external switches remain untouched.
   - Bind checked switch thumbs to --dsw-appearance-primary-fill-ink-{light,dark}
     (computed directly from the effective track color, avoiding regressions when
     only text is customized and global label-primary-foreground shifts).
   - Bind resting solid button labels to --dsw-alias-label-primary-inverted, and
     .pluginCopyBtn:hover (whose fill switches to --dsw-alias-button-primary-hover)
     to --dsw-appearance-primary-hover-ink-{light,dark}.
   - High attribute/class specificity + !important beats late-injected sheets. */
${HOST_SELECTORS.lightModeRootGuard}[data-dsw-translucent-modal] ${HOST_SELECTORS.lightModeBodyGuard} :is([role="dialog"], [aria-modal="true"], [data-shortcut-modal="settings"]) ${THIRD_PARTY_SELECTORS.betterSidebar.checkedSwitchThumbs} {
  background: var(--dsw-appearance-primary-fill-ink-light) !important;
}
${HOST_SELECTORS.darkModeHtmlRoot}[data-dsw-translucent-modal] :is([role="dialog"], [aria-modal="true"], [data-shortcut-modal="settings"]) ${THIRD_PARTY_SELECTORS.betterSidebar.checkedSwitchThumbs},
html[data-dsw-translucent-modal] ${HOST_SELECTORS.darkModeBodyRoot} :is([role="dialog"], [aria-modal="true"], [data-shortcut-modal="settings"]) ${THIRD_PARTY_SELECTORS.betterSidebar.checkedSwitchThumbs} {
  background: var(--dsw-appearance-primary-fill-ink-dark) !important;
}
html[data-dsw-translucent-modal] ${THIRD_PARTY_SELECTORS.betterSidebar.solidDoneButton},
html[data-dsw-translucent-modal] ${THIRD_PARTY_SELECTORS.betterSidebar.pluginCopyButton} {
  color: var(--dsw-alias-label-primary-inverted) !important;
}
${HOST_SELECTORS.lightModeRootGuard}[data-dsw-translucent-modal] ${HOST_SELECTORS.lightModeBodyGuard} ${THIRD_PARTY_SELECTORS.betterSidebar.pluginCopyButtonHover} {
  color: var(--dsw-appearance-primary-hover-ink-light) !important;
}
${HOST_SELECTORS.darkModeHtmlRoot}[data-dsw-translucent-modal] ${THIRD_PARTY_SELECTORS.betterSidebar.pluginCopyButtonHover},
html[data-dsw-translucent-modal] ${HOST_SELECTORS.darkModeBodyRoot} ${THIRD_PARTY_SELECTORS.betterSidebar.pluginCopyButtonHover} {
  color: var(--dsw-appearance-primary-hover-ink-dark) !important;
}
/* Deliverables & changed-files cards (translucency support):
   DSH hardcodes --changes-fill / --deliverable-fill to static opaque neutrals
   (--dsw-static-neutral-50/850), making the "已修改 X 个文件" header and file
   chips remain opaque blocks when translucent panels are active.
   Remap them to alias module/hover tokens so they follow surfaceAlpha. */
${THIRD_PARTY_SELECTORS.deliverables.semanticSurfaces},
${THIRD_PARTY_SELECTORS.deliverables.legacyHashSelectors} {
  --changes-fill: var(--dsw-alias-bg-module-platform) !important;
  --changes-hover: var(--dsw-alias-interactive-bg-hover-solid) !important;
  --deliverable-fill: var(--dsw-alias-bg-module-platform) !important;
  --deliverable-hover: var(--dsw-alias-interactive-bg-hover-solid) !important;
}
/* dsh-context (>= 0.82.1) light-mode canvas & control-track compatibility:
   dsh-context paints .lc-root / .lc-ov-page with --lc-canvas and pill switches
   with --lc-control-track, binding both in light mode to the static opaque
   neutral --dsw-static-neutral-bluish-75 on body:not([data-ds-dark-theme]).
   When background media or translucent surfaces are active, remap them to the
   semantic --dsw-alias-bg-base / --dsw-alias-bg-layer-2 tokens so the context
   panel lets the wallpaper show through and follows surfaceAlpha / imageDark,
   while leaving stock opaque mode untouched. */
${THIRD_PARTY_SELECTORS.dshContext.lightRoot} {
  --lc-canvas: var(--dsw-alias-bg-base);
  --lc-control-track: var(--dsw-alias-bg-layer-2);
}
/* Menu & popover surfaces (MenuSurface, slash command menu, jobs panel, permission presets, avatar menu):
   DSH MenuSurface sets background: var(--dsw-menu-surface-fill) and
   backdrop-filter: var(--dsw-menu-backdrop-filter). Guarantee that menu surfaces
   always evaluate to the user's popoverAlpha menu tokens and follow glassBlur,
   scope inner layer/fill/hover tokens to popoverAlpha so menu item hover/selection
   highlights and jobs popover rows remain visible even when surfaceAlpha is 0%,
   and clear the macOS opaque ._backing / [data-menu-backing] layer so chat/wallpaper shows through. */
${HOST_SELECTORS.menuMaterial} {
  --dsw-menu-surface-fill: var(--dsw-specific-menu) !important;
  --dsw-alias-menu-group-header-fill: transparent !important;
}
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.menuBacking} {
  background: transparent !important;
}
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.menuContainers} {
  --dsw-menu-surface-fill: var(--dsw-specific-menu) !important;
  --dsw-alias-menu-group-header-fill: transparent !important;
  --dsw-alias-bg-layer-1: var(--dsw-appearance-popover-l1-light);
  --dsw-alias-bg-layer-2: var(--dsw-appearance-popover-l2-light);
  --dsw-alias-bg-layer-3: var(--dsw-appearance-popover-l3-light);
  --dsw-alias-fill-l1: var(--dsw-appearance-popover-mod-light);
  --dsw-alias-fill-l2: var(--dsw-appearance-popover-mod-light);
  --dsw-alias-interactive-bg-hover: var(--dsw-appearance-popover-hover-light);
  --dsw-alias-interactive-bg-hover-solid: var(--dsw-appearance-popover-hover-light);
}
${HOST_SELECTORS.darkModeRoot} ${HOST_SELECTORS.menuContainers} {
  --dsw-alias-bg-layer-1: var(--dsw-appearance-popover-l1-dark);
  --dsw-alias-bg-layer-2: var(--dsw-appearance-popover-l2-dark);
  --dsw-alias-bg-layer-3: var(--dsw-appearance-popover-l3-dark);
  --dsw-alias-fill-l1: var(--dsw-appearance-popover-mod-dark);
  --dsw-alias-fill-l2: var(--dsw-appearance-popover-mod-dark);
  --dsw-alias-interactive-bg-hover: var(--dsw-appearance-popover-hover-dark);
  --dsw-alias-interactive-bg-hover-solid: var(--dsw-appearance-popover-hover-dark);
}
/* Modals & Settings Dialog (Issue #37: independent modalAlpha):
   Settings panel (.wCInkW_panel / [data-shortcut-modal="settings"]) and native
   modals (Modal.module.css .dialog / [role="dialog"]) use --dsw-alias-bg-layer-2.
   When surfaceAlpha is 0%, baking bg-layer-2 globally turns the settings dialog
   100% transparent and unreadable over wallpaper and chat text.
   Scope modal layer tokens and active navigation tabs to modalAlpha values.
   Excludes backdrop masks / overlays (.overlay, .mask) so the dimming mask stays untouched. */
/* Keep ancestor scoping specificity-free: :is(#root, body) contributes an
   ID even for body-level portals, preventing the dark-mode rule below from
   overriding the light modal background and tokens.
   Only match modal/dialog root containers (never broad panel/dialog substring
   selectors, which would match inner child elements like .schemePanel or
   .dialogBody and double-paint translucent backgrounds). */
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.modalContainers} {
  --dsw-alias-bg-layer-1: var(--dsw-appearance-modal-l1-light);
  --dsw-alias-bg-layer-2: var(--dsw-appearance-modal-l2-light);
  --dsw-alias-bg-layer-3: var(--dsw-appearance-modal-l3-light);
  --dsw-alias-bg-overlay: var(--dsw-appearance-modal-overlay-light);
  --dsw-alias-bg-module-platform: var(--dsw-appearance-modal-mod-light);
  --dsw-specific-sidebar-nav-item-active: var(--dsw-appearance-modal-nav-active-light);
  --dsw-specific-sidebar-nav-item-hover: var(--dsw-appearance-modal-nav-hover-light);
  background: var(--dsw-appearance-modal-l2-light) !important;
  backdrop-filter: var(--dsw-appearance-glass-filter, none);
  -webkit-backdrop-filter: var(--dsw-appearance-glass-filter, none);
}
${HOST_SELECTORS.darkModeRoot} ${HOST_SELECTORS.modalContainers} {
  --dsw-alias-bg-layer-1: var(--dsw-appearance-modal-l1-dark);
  --dsw-alias-bg-layer-2: var(--dsw-appearance-modal-l2-dark);
  --dsw-alias-bg-layer-3: var(--dsw-appearance-modal-l3-dark);
  --dsw-alias-bg-overlay: var(--dsw-appearance-modal-overlay-dark);
  --dsw-alias-bg-module-platform: var(--dsw-appearance-modal-mod-dark);
  --dsw-specific-sidebar-nav-item-active: var(--dsw-appearance-modal-nav-active-dark);
  --dsw-specific-sidebar-nav-item-hover: var(--dsw-appearance-modal-nav-hover-dark);
  background: var(--dsw-appearance-modal-l2-dark) !important;
}
/* Sidebar session row & navigation active/hover states + localized frosted glass:
   DSH styles .hIlkoa_sessionRow.hIlkoa_selected and ._2H3hWW_panelRow._2H3hWW_panelActive
   with "background: var(--dsw-alias-interactive-bg-hover)".
   In the sidebar column (.BynINW_sidebarCol / [class*="sidebarCol" i]), map
   --dsw-alias-interactive-bg-hover to --dsw-specific-sidebar-nav-item-active for selected
   items, and --dsw-specific-sidebar-nav-item-hover for hover states.
   For glassBlur, apply backdrop-filter on sidebarCol::before (never on sidebarCol or
   SidebarRoot directly, which would create a fixed-position containing block and trap
   Windows desktop titlebar toggle buttons) and punch out SidebarRoot's duplicate
   sidebar-fill background so sidebarAlpha stays single-layer. */
:is(#root, body) ${HOST_SELECTORS.sidebarCol} {
  position: relative;
  --dsw-alias-interactive-bg-hover: var(--dsw-specific-sidebar-nav-item-active);
  --dsw-alias-interactive-bg-active: var(--dsw-specific-sidebar-nav-item-active);
  --dsw-alias-markdown-tag: var(--dsw-specific-sidebar-nav-item-active);
  --dsw-alias-button-elevated-fill: var(--dsw-specific-sidebar-nav-item-active);
  --dsw-alias-button-floating-hover: var(--dsw-specific-sidebar-nav-item-hover);
}
:is(#root, body) ${HOST_SELECTORS.sidebarCol}::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  backdrop-filter: var(--dsw-appearance-glass-filter, none);
  -webkit-backdrop-filter: var(--dsw-appearance-glass-filter, none);
}
:is(#root, body) ${HOST_SELECTORS.sidebarCol} > :not(${HOST_SELECTORS.slotOutlet}),
:is(#root, body) ${HOST_SELECTORS.sidebarCol} > ${HOST_SELECTORS.slotOutlet} > * {
  position: relative;
  background: transparent !important;
}
:is(#root, body) ${HOST_SELECTORS.sidebarCol} > :not(${HOST_SELECTORS.slotOutlet}) > *,
:is(#root, body) ${HOST_SELECTORS.sidebarCol} > ${HOST_SELECTORS.slotOutlet} > * > * {
  position: relative;
}
:is(#root, body) ${HOST_SELECTORS.sidebarCol} ${HOST_SELECTORS.sidebarInteractiveItems} {
  --dsw-alias-interactive-bg-hover: var(--dsw-specific-sidebar-nav-item-hover);
}
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.sidebarActiveTabs}:hover {
  --dsw-alias-interactive-bg-hover: var(--dsw-alias-interactive-bg-active);
}
/* Host session-list bottom fade (._fade) paints a linear-gradient to
   --dsw-specific-sidebar-fill on top of the sidebar; when sidebarAlpha < 1 that
   double-composites the translucent fill into a visible opaque-looking stripe
   above the account footer (DSH itself hides ._fade on macOS vibrancy). */
body[data-dsw-translucent-sidebar] #root ${HOST_SELECTORS.sidebarCol} ${HOST_SELECTORS.sidebarFade} {
  display: none;
}
/* Component-level frosted glass (composer input card, attachment cards, user bubbles,
   and code blocks): glassBlur frosts only UI surfaces and never the background layer.
   IMPORTANT: The composer card ([data-composer-card] / [class*="_card"]:has([class*="_input"]))
   hosts [data-composer-overlay] (slash command menu [data-trigger-menu] and command popup)
   positioned at "bottom: calc(100% + 4px)" outside the card's box. Applying backdrop-filter
   directly on the card makes it a CSS Backdrop Root and clips the slash menu's backdrop-filter
   to 0px. Frost the card via ::before instead so [data-composer-overlay] is never clipped. */
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.composerCard} {
  position: relative;
}
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.composerCard}::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  z-index: 0;
  backdrop-filter: var(--dsw-appearance-glass-filter, none);
  -webkit-backdrop-filter: var(--dsw-appearance-glass-filter, none);
}
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.composerCard} > :not(${HOST_SELECTORS.composerOverlay}):not(${HOST_SELECTORS.slotOutlet}),
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.composerCard} > ${HOST_SELECTORS.slotOutlet} > * {
  position: relative;
  z-index: 1;
}
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.composerCard} > ${HOST_SELECTORS.composerOverlay} {
  z-index: 2;
}
/* Translucent composer buttons: scope inputAlpha button fills & hovers strictly
   to the composer card so global --dsw-alias-button-info-fill (used as text
   color on QuestionComposer "推荐" badges & DirectoryBrowser selected icons) and
   global --dsw-alias-button-primary-fill (dialog submit buttons) remain opaque. */
${HOST_SELECTORS.lightModeRootGuard} body[data-dsw-translucent-input]:not([data-ds-dark-theme]):not([data-theme="dark"]) ${HOST_SELECTORS.composerCard} {
  --dsw-alias-button-primary-fill: var(--dsw-appearance-composer-primary-fill-light);
  --dsw-alias-button-primary-hover: var(--dsw-appearance-composer-primary-hover-light);
  --dsw-alias-button-info-fill: var(--dsw-appearance-composer-info-fill-light);
  --dsw-alias-button-info-hover: var(--dsw-appearance-composer-info-hover-light);
}
${HOST_SELECTORS.darkModeHtmlRoot} body[data-dsw-translucent-input] ${HOST_SELECTORS.composerCard},
${HOST_SELECTORS.darkModeBodyRoot}[data-dsw-translucent-input] ${HOST_SELECTORS.composerCard} {
  --dsw-alias-button-primary-fill: var(--dsw-appearance-composer-primary-fill-dark);
  --dsw-alias-button-primary-hover: var(--dsw-appearance-composer-primary-hover-dark);
  --dsw-alias-button-info-fill: var(--dsw-appearance-composer-info-fill-dark);
  --dsw-alias-button-info-hover: var(--dsw-appearance-composer-info-hover-dark);
}
${HOST_SELECTORS.zeroSpecificityRoot} ${HOST_SELECTORS.glassSurfaces} {
  backdrop-filter: var(--dsw-appearance-glass-filter, none);
  -webkit-backdrop-filter: var(--dsw-appearance-glass-filter, none);
}
`

/**
 * Projects one appearance settings snapshot onto the document. Replaces the
 * token override layer on every apply; retracts everything in dispose.
 */
export class AppearanceApplier {
  private readonly style: HTMLStyleElement
  private readonly layer: HTMLDivElement
  private videoEl: HTMLVideoElement | undefined
  private videoUrl: string | undefined
  private videoKey = ''
  private videoReqId = 0
  private imageToken = ''
  private imageUrl: string | undefined
  private imageReqId = 0
  private removeOverrides: (() => void) | undefined
  private videoFailed = false
  private lastSettings: AppearanceSettings = DEFAULT_SETTINGS
  private disposed = false
  private reducedMotion = false
  private reducedTransparency = false
  private readonly reducedMotionQuery: MediaQueryList | undefined
  private readonly reducedTransparencyQuery: MediaQueryList | undefined
  private readonly composerCutoff: ComposerCutoffHandle

  private readonly onVisibilityChange = (): void => {
    if (!this.disposed && this.lastSettings.enabled) {
      this.syncVideoPlayback()
    }
  }

  private readonly onReducedMotionChange = (event: MediaQueryListEvent): void => {
    this.reducedMotion = typeof event?.matches === 'boolean'
      ? event.matches
      : Boolean(this.reducedMotionQuery?.matches)
    if (!this.disposed && this.lastSettings.enabled && this.lastSettings.lowPowerMode === 'auto') {
      this.apply(this.lastSettings)
    }
  }

  private readonly onReducedTransparencyChange = (event: MediaQueryListEvent): void => {
    this.reducedTransparency = typeof event?.matches === 'boolean'
      ? event.matches
      : Boolean(this.reducedTransparencyQuery?.matches)
    if (!this.disposed && this.lastSettings.enabled && this.lastSettings.lowPowerMode === 'auto') {
      this.apply(this.lastSettings)
    }
  }

  /**
   * Notified when the background video stops being playable (unsupported
   * codec, decode error) or becomes playable again. The row has no other way
   * to learn that an uploaded video never reached the screen, so it surfaces
   * this as a hint instead of leaving a silent, invisible background.
   */
  onVideoPlaybackError: ((failed: boolean) => void) | undefined

  /**
   * @param ctx - client context providing the theme service.
   */
  constructor(private readonly ctx: ClientContext) {
    this.style = document.createElement('style')
    this.style.id = STYLE_ID
    this.style.textContent = SHEET
    document.head.append(this.style)
    this.layer = document.createElement('div')
    this.layer.id = BG_LAYER_ID
    document.body.prepend(this.layer)
    this.composerCutoff = createComposerCutoff(document)

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
      this.reducedTransparencyQuery = window.matchMedia('(prefers-reduced-transparency: reduce)')
      this.reducedMotion = Boolean(this.reducedMotionQuery?.matches)
      this.reducedTransparency = Boolean(this.reducedTransparencyQuery?.matches)
      this.reducedMotionQuery?.addEventListener?.('change', this.onReducedMotionChange)
      this.reducedTransparencyQuery?.addEventListener?.('change', this.onReducedTransparencyChange)
    }
    document.addEventListener('visibilitychange', this.onVisibilityChange)
  }

  /** Whether low-power blur/video throttling is currently active. */
  private isLowPowerActive(settings: AppearanceSettings): boolean {
    if (settings.lowPowerMode === 'on') return true
    if (settings.lowPowerMode === 'off') return false
    return this.reducedMotion || this.reducedTransparency
  }

  /** Whether the background video should be paused for power saving. */
  private shouldPauseVideo(settings: AppearanceSettings): boolean {
    const hidden = typeof document !== 'undefined' && Boolean(document.hidden)
    return hidden || this.isLowPowerActive(settings)
  }

  /**
   * Apply a settings snapshot: rebuild the theme override layer and refresh
   * the body CSS variables. Undefined values (settings not yet loaded) apply
   * the stock defaults, which removes the override layer.
   * @param settings - current appearance settings or undefined while loading.
   */
  apply(settings: AppearanceSettings | undefined): void {
    if (this.disposed) return
    const value = settings ?? DEFAULT_SETTINGS
    this.lastSettings = value
    if (!value.enabled) {
      this.retract()
      return
    }
    if (!this.style.isConnected) document.head.append(this.style)
    if (!this.layer.isConnected) document.body.prepend(this.layer)
    const oldRemove = this.removeOverrides
    const tokens = buildTokenOverrides(value)
    this.removeOverrides = Object.keys(tokens).length > 0
      ? this.ctx.theme.overrideTokens(OVERRIDE_SOURCE, tokens)
      : undefined
    oldRemove?.()
    const body = document.body
    // Windows desktop host frame punch-out (Issue #31):
    // DSH 0.2.0 desktop on Windows sets `[data-windows-titlebar] .BynINW_frame { background: var(--dsw-specific-sidebar-fill) }`
    // which encloses the entire viewport with opaque sidebar color, blocking the wallpaper on the main canvas.
    // Setting `data-dsw-has-bg` on <html> triggers the transparent frame rule when wallpaper/video is active,
    // aligning Windows desktop behavior with Web and macOS.
    const hasMedia = value.backgroundImage !== '' || value.backgroundVideo !== ''
    if (hasMedia) {
      document.documentElement.setAttribute('data-dsw-has-bg', '')
    } else {
      document.documentElement.removeAttribute('data-dsw-has-bg')
    }
    if (typeof value.surfaceAlpha === 'number' && value.surfaceAlpha < 1) {
      document.documentElement.setAttribute('data-dsw-translucent-surface', '')
    } else {
      document.documentElement.removeAttribute('data-dsw-translucent-surface')
    }
    // Both attributes mark the cases where DSH's composer-seat mask
    // (a gradient to --dsw-alias-bg-base) no longer hides scrolled transcript.
    this.composerCutoff.setActive(
      hasMedia || (typeof value.surfaceAlpha === 'number' && value.surfaceAlpha < 1),
    )
    const effectiveSidebarAlpha = typeof value.sidebarAlpha === 'number'
      ? value.sidebarAlpha
      : (value.sidebarOpaque ? 1 : value.surfaceAlpha)
    if (effectiveSidebarAlpha < 1) {
      body.setAttribute('data-dsw-translucent-sidebar', '')
    } else {
      body.removeAttribute('data-dsw-translucent-sidebar')
    }
    // The wallpaper rides a CSS variable like every other knob; the value is
    // a record key (or legacy inline data URL) and resolves asynchronously.
    void this.syncImage(value.backgroundImage)
    body.style.setProperty('--dsw-appearance-bg-opacity', String(value.backgroundOpacity))
    body.style.setProperty('--dsw-appearance-bg-size', value.backgroundFit === 'contain' ? 'contain' : 'cover')
    if (value.backgroundFit === 'contain') {
      this.layer.setAttribute('data-bg-fit', 'contain')
    } else {
      this.layer.removeAttribute('data-bg-fit')
    }
    const clampPercent = (n: unknown): number => (
      typeof n === 'number' && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 50
    )
    const posX = clampPercent(value.backgroundPositionX)
    const posY = clampPercent(value.backgroundPositionY)
    body.style.setProperty('--dsw-appearance-bg-pos', `${posX}% ${posY}%`)
    const resolveRole = (role: 'background' | 'panel'): { light: string; dark: string } => {
      const l = value.light?.[role] || ''
      const d = value.dark?.[role] || ''
      const hasPerModeConfig = l !== '' || d !== ''
      const legacy = !hasPerModeConfig ? (value[role] || '') : ''
      return {
        light: l !== '' ? l : legacy,
        dark: d !== '' ? d : legacy,
      }
    }
    const resolvedBg = resolveRole('background')
    const defaultLightBase = hasMedia && value.imageDark ? '#151517' : '#ffffff'
    const bgLight = resolvedBg.light || defaultLightBase
    const bgDark = resolvedBg.dark || '#151517'
    body.style.setProperty('--dsw-appearance-bg-base-light', bgLight)
    body.style.setProperty('--dsw-appearance-bg-base-dark', bgDark)
    // 背景模糊 exclusively drives the wallpaper/video layer (#dsw-appearance-bg).
    // 毛玻璃 (glassBlur) is strictly decoupled so it frosts only UI components
    // (sidebar, input box, settings/modals, menus, bubbles) without blurring the
    // exposed background canvas. Low-power mode zeros both blurs while keeping
    // theme colors, opacity, scrim, and translucency alphas intact.
    const lowPower = this.isLowPowerActive(value)
    const effectiveBackgroundBlur = lowPower ? 0 : value.backgroundBlur
    const effectiveGlassBlur = lowPower ? 0 : value.glassBlur
    body.style.setProperty(
      '--dsw-appearance-blur',
      `${effectiveBackgroundBlur}px`,
    )
    const glassFilter = effectiveGlassBlur > 0 ? `blur(${effectiveGlassBlur}px) saturate(150%)` : 'none'
    body.style.setProperty('--dsw-appearance-glass-filter', glassFilter)
    // Drive the modal backdrop mask (.VOzbGW_mask) with glassBlur while modals
    // are open; closing the modal unmounts the mask and leaves the background
    // layer strictly controlled by backgroundBlur.
    body.style.setProperty('--dsw-mask-blur', `blur(${effectiveGlassBlur}px)`)
    body.style.setProperty('--dsw-menu-backdrop-filter', glassFilter)
    const rawScrim = typeof value.scrim === 'number' && Number.isFinite(value.scrim)
      ? Math.min(1, Math.max(-1, value.scrim))
      : 0
    const scrim = rawScrim === 0 ? 0 : rawScrim
    const scrimFill = scrim === 0
      ? 'transparent'
      : scrim > 0
        ? `rgba(255, 255, 255, ${scrim})`
        : `rgba(8, 10, 18, ${Math.abs(scrim)})`
    body.style.setProperty('--dsw-appearance-scrim', String(scrim))
    body.style.setProperty('--dsw-appearance-scrim-fill', scrimFill)

    // Modals & Settings Dialog (Issue #37: independent modalAlpha):
    const modalAlpha = typeof value.modalAlpha === 'number' && Number.isFinite(value.modalAlpha)
      ? Math.min(1, Math.max(0, value.modalAlpha))
      : 1
    if (modalAlpha < 1) {
      document.documentElement.setAttribute('data-dsw-translucent-modal', '')
    } else {
      document.documentElement.removeAttribute('data-dsw-translucent-modal')
    }
    const resolvedPanel = resolveRole('panel')
    const panelLight = resolvedPanel.light
    const panelDark = resolvedPanel.dark

    const isFlip = (value.backgroundImage !== '' || value.backgroundVideo !== '') && value.imageDark

    const baseL1Light = panelLight !== '' ? panelLight : (isFlip ? '#242426' : '#ffffff')
    const baseL2Light = panelLight !== '' ? mixHex(panelLight, '#ffffff', 0.08) : (isFlip ? '#343437' : '#ffffff')
    const baseL3Light = panelLight !== '' ? mixHex(panelLight, '#ffffff', 0.14) : (isFlip ? '#434347' : '#ffffff')
    const baseOvLight = panelLight !== '' ? mixHex(panelLight, '#ffffff', 0.1) : (isFlip ? '#6e6e73' : '#e9ecf2')
    const baseModLight = panelLight !== '' ? mixHex(panelLight, '#ffffff', 0.06) : (isFlip ? '#434347' : '#f5f6f7')
    const baseNavActiveLight = panelLight !== '' ? mixHex(panelLight, '#151517', 0.10) : (isFlip ? '#43454a' : '#ebeef2')
    const baseNavHoverLight = panelLight !== '' ? mixHex(panelLight, '#151517', 0.05) : (isFlip ? '#353638' : '#f1f3f5')

    const baseL1Dark = panelDark !== '' ? panelDark : '#232324'
    const baseL2Dark = panelDark !== '' ? mixHex(panelDark, '#151517', 0.08) : '#2c2c2e'
    const baseL3Dark = panelDark !== '' ? mixHex(panelDark, '#151517', 0.14) : '#353638'
    const baseOvDark = panelDark !== '' ? mixHex(panelDark, '#151517', 0.1) : '#61666b'
    const baseModDark = panelDark !== '' ? mixHex(panelDark, '#151517', 0.06) : '#353638'
    const baseNavActiveDark = panelDark !== '' ? mixHex(panelDark, '#ffffff', 0.10) : '#43454a'
    const baseNavHoverDark = panelDark !== '' ? mixHex(panelDark, '#ffffff', 0.05) : '#2c2c2e'

    const bakeModal = (hexOrRgb: string, alpha: number): string => {
      if (alpha >= 1) return hexOrRgb
      return withAlpha(hexOrRgb, alpha)
    }

    body.style.setProperty('--dsw-appearance-modal-l1-light', bakeModal(baseL1Light, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-l1-dark', bakeModal(baseL1Dark, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-l2-light', bakeModal(baseL2Light, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-l2-dark', bakeModal(baseL2Dark, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-l3-light', bakeModal(baseL3Light, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-l3-dark', bakeModal(baseL3Dark, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-overlay-light', bakeModal(baseOvLight, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-overlay-dark', bakeModal(baseOvDark, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-mod-light', bakeModal(baseModLight, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-mod-dark', bakeModal(baseModDark, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-nav-active-light', bakeModal(baseNavActiveLight, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-nav-active-dark', bakeModal(baseNavActiveDark, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-nav-hover-light', bakeModal(baseNavHoverLight, modalAlpha))
    body.style.setProperty('--dsw-appearance-modal-nav-hover-dark', bakeModal(baseNavHoverDark, modalAlpha))

    // Menus & Popovers (independent popoverAlpha):
    const popoverAlpha = typeof value.popoverAlpha === 'number' && Number.isFinite(value.popoverAlpha)
      ? Math.min(1, Math.max(0, value.popoverAlpha))
      : 1
    const basePopoverHoverLight = panelLight !== '' ? mixHex(panelLight, '#151517', 0.06) : (isFlip ? '#525257' : '#f1f3f5')
    const basePopoverHoverDark = panelDark !== '' ? mixHex(panelDark, '#ffffff', 0.12) : '#43454a'
    const basePopoverModDark = panelDark !== '' ? mixHex(panelDark, '#ffffff', 0.08) : '#43454a'

    body.style.setProperty('--dsw-appearance-popover-l1-light', bakeModal(baseL1Light, popoverAlpha))
    body.style.setProperty('--dsw-appearance-popover-l1-dark', bakeModal(baseL1Dark, popoverAlpha))
    body.style.setProperty('--dsw-appearance-popover-l2-light', bakeModal(baseL2Light, popoverAlpha))
    body.style.setProperty('--dsw-appearance-popover-l2-dark', bakeModal(baseL2Dark, popoverAlpha))
    body.style.setProperty('--dsw-appearance-popover-l3-light', bakeModal(baseL3Light, popoverAlpha))
    body.style.setProperty('--dsw-appearance-popover-l3-dark', bakeModal(baseL3Dark, popoverAlpha))
    body.style.setProperty('--dsw-appearance-popover-mod-light', bakeModal(baseModLight, popoverAlpha))
    body.style.setProperty('--dsw-appearance-popover-mod-dark', bakeModal(basePopoverModDark, popoverAlpha))
    body.style.setProperty('--dsw-appearance-popover-hover-light', bakeModal(basePopoverHoverLight, popoverAlpha))
    body.style.setProperty('--dsw-appearance-popover-hover-dark', bakeModal(basePopoverHoverDark, popoverAlpha))

    // Text selection contrast (Issue #46): write dedicated global and bubble
    // selection pairs per mode so bubble-scoped brand overrides never cause
    // white-on-white or black-on-black `::selection` highlights.
    const sel = selectionColors(value)
    body.style.setProperty('--dsw-appearance-selection-bg-light', sel.global.light.bg)
    body.style.setProperty('--dsw-appearance-selection-fg-light', sel.global.light.fg)
    body.style.setProperty('--dsw-appearance-selection-bg-dark', sel.global.dark.bg)
    body.style.setProperty('--dsw-appearance-selection-fg-dark', sel.global.dark.fg)
    body.style.setProperty('--dsw-appearance-bubble-selection-bg-light', sel.bubble.light.bg)
    body.style.setProperty('--dsw-appearance-bubble-selection-fg-light', sel.bubble.light.fg)
    body.style.setProperty('--dsw-appearance-bubble-selection-bg-dark', sel.bubble.dark.bg)
    body.style.setProperty('--dsw-appearance-bubble-selection-fg-dark', sel.bubble.dark.fg)

    // Bubble contrast fallback: scope the bubble text token when needed.
    // The stylesheet rules only match while the per-mode gate attribute is
    // present, so a null ink leaves the bubble text untouched.
    const ink = bubbleInk(value)
    this.applyBubbleInk('light', ink.light)
    this.applyBubbleInk('dark', ink.dark)
    // Scoped on-accent foreground ink for controls whose background is accent.
    const accentInk = accentOnInk(value)
    this.applyAccentInk('light', accentInk.light)
    this.applyAccentInk('dark', accentInk.dark)
    // Contrasting ink for primary button fill & hover surfaces (used by
    // dsh-better-sidebar checked switch thumbs and .pluginCopyBtn:hover).
    const primaryInk = primaryButtonInk(value)
    body.style.setProperty('--dsw-appearance-primary-fill-ink-light', primaryInk.light.fill)
    body.style.setProperty('--dsw-appearance-primary-fill-ink-dark', primaryInk.dark.fill)
    body.style.setProperty('--dsw-appearance-primary-hover-ink-light', primaryInk.light.hover)
    body.style.setProperty('--dsw-appearance-primary-hover-ink-dark', primaryInk.dark.hover)
    // Scoped translucent composer button tokens when inputAlpha < 1.
    this.applyComposerButtons(value)
    // A background video (IndexedDB record key) replaces the image layer;
    // loading is async and only re-runs when the key changes.
    void this.syncVideo(value.backgroundVideo)
    this.syncVideoPlayback()
  }

  /**
   * Set or retract the per-mode bubble text ink. Writes a body custom
   * property with the color (and its contrasting foreground counterpart)
   * and a gate attribute that arms the scoped stylesheet rule.
   * @param mode - theme mode the ink is computed for.
   * @param hex - contrast ink color, or null to retract the override.
   */
  private applyBubbleInk(mode: 'light' | 'dark', hex: string | null): void {
    const body = document.body
    const attr = `data-dsw-bubble-ink-${mode}`
    const variable = `--dsw-appearance-bubble-ink-${mode}`
    const fgVariable = `--dsw-appearance-bubble-ink-fg-${mode}`
    if (hex === null) {
      body.removeAttribute(attr)
      body.style.removeProperty(variable)
      body.style.removeProperty(fgVariable)
    } else {
      body.setAttribute(attr, '')
      body.style.setProperty(variable, hex)
      body.style.setProperty(fgVariable, onInk(hex))
    }
  }

  /**
   * Set or retract the per-mode foreground ink used on accent-filled controls.
   * @param mode - theme mode the accent ink is computed for.
   * @param hex - contrasting ink color, or null when the mode uses the stock accent.
   */
  private applyAccentInk(mode: 'light' | 'dark', hex: string | null): void {
    const body = document.body
    const attr = `data-dsw-accent-ink-${mode}`
    const variable = `--dsw-appearance-accent-ink-${mode}`
    if (hex === null) {
      body.removeAttribute(attr)
      body.style.removeProperty(variable)
    } else {
      body.setAttribute(attr, '')
      body.style.setProperty(variable, hex)
    }
  }

  /**
   * Scope translucent button tokens to the composer card when `inputAlpha < 1`,
   * retracting them cleanly at full opacity.
   * @param settings - current appearance settings.
   */
  private applyComposerButtons(settings: AppearanceSettings): void {
    const body = document.body
    const btns = composerButtonColors(settings)
    if (!btns.active) {
      body.removeAttribute('data-dsw-translucent-input')
      for (const mode of ['light', 'dark'] as const) {
        body.style.removeProperty(`--dsw-appearance-composer-primary-fill-${mode}`)
        body.style.removeProperty(`--dsw-appearance-composer-primary-hover-${mode}`)
        body.style.removeProperty(`--dsw-appearance-composer-info-fill-${mode}`)
        body.style.removeProperty(`--dsw-appearance-composer-info-hover-${mode}`)
      }
      return
    }
    body.setAttribute('data-dsw-translucent-input', '')
    for (const mode of ['light', 'dark'] as const) {
      const m = btns[mode]
      body.style.setProperty(`--dsw-appearance-composer-primary-fill-${mode}`, m.primaryFill)
      body.style.setProperty(`--dsw-appearance-composer-primary-hover-${mode}`, m.primaryHover)
      body.style.setProperty(`--dsw-appearance-composer-info-fill-${mode}`, m.infoFill)
      body.style.setProperty(`--dsw-appearance-composer-info-hover-${mode}`, m.infoHover)
    }
  }

  /**
   * Load or clear the wallpaper for a background token. Legacy records still
   * carry an inline data URL (applied directly); current records hold an
   * IndexedDB key resolved through an object URL. Reuses the object URL when
   * the token is unchanged, so repeated applies never re-read IndexedDB.
   * @param token - record key, legacy data URL, or '' to clear.
   */
  private async syncImage(token: string): Promise<void> {
    if (token === this.imageToken) return
    const reqId = ++this.imageReqId
    this.imageToken = token
    this.teardownImage()
    const body = document.body
    if (token === '') {
      body.style.setProperty('--dsw-appearance-bg-image', 'none')
      return
    }
    if (token.startsWith('data:')) {
      body.style.setProperty('--dsw-appearance-bg-image', `url("${token}")`)
      return
    }
    let blob: Blob | undefined
    try {
      blob = await getImage(token)
    } catch {
      blob = undefined
    }
    if (this.imageReqId !== reqId || this.imageToken !== token || this.disposed || !this.lastSettings.enabled) {
      // Superseded by a newer apply, retracted, or disposed; the newer syncImage owns the variable.
      return
    }
    if (blob === undefined) {
      // Deleted or unreadable while loading: fall back to no wallpaper.
      this.imageToken = ''
      body.style.setProperty('--dsw-appearance-bg-image', 'none')
      return
    }
    this.teardownImage()
    this.imageUrl = URL.createObjectURL(blob)
    body.style.setProperty('--dsw-appearance-bg-image', `url("${this.imageUrl}")`)
  }

  /** Revoke the wallpaper object URL, if any. */
  private teardownImage(): void {
    if (this.imageUrl !== undefined) {
      URL.revokeObjectURL(this.imageUrl)
      this.imageUrl = undefined
    }
  }

  /**
   * Load or clear the background video for a record key. Reuses the element
   * and object URL when the key is unchanged, so repeated applies never
   * re-read IndexedDB.
   * @param key - video record key, or '' to clear.
   */
  private async syncVideo(key: string): Promise<void> {
    if (key === '') {
      this.videoReqId += 1
      this.videoKey = ''
      this.teardownVideo()
      this.layer.removeAttribute('data-video')
      this.reportVideoError(false)
      return
    }
    if (key === this.videoKey) return
    const reqId = ++this.videoReqId
    this.videoKey = key
    this.teardownVideo()
    let record: Blob | undefined
    try {
      record = await getVideo(key)
    } catch {
      record = undefined
    }
    if (this.videoReqId !== reqId || this.videoKey !== key || this.disposed || !this.lastSettings.enabled) {
      // Superseded by a newer apply, retracted, or disposed; the newer syncVideo owns the layer.
      return
    }
    if (record === undefined) {
      // Deleted or unreadable while loading: drop the video layer cleanly.
      this.videoKey = ''
      this.layer.removeAttribute('data-video')
      this.reportVideoError(false)
      return
    }
    this.teardownVideo()
    const video = this.ensureVideo()
    const paused = this.shouldPauseVideo(this.lastSettings)
    video.preload = paused ? 'metadata' : 'auto'
    video.autoplay = !paused
    this.videoUrl = URL.createObjectURL(record)
    video.src = this.videoUrl
    // Unsupported codec (e.g. HEVC in an mp4): drop the video layer so the
    // wallpaper fallback (if any) shows instead of a black frame, and tell the
    // row — otherwise the failure is indistinguishable from "no background".
    video.onerror = (): void => {
      if (this.videoEl !== video || this.videoReqId !== reqId) return
      this.videoKey = ''
      this.layer.removeAttribute('data-video')
      this.teardownVideo()
      this.reportVideoError(true)
    }
    video.onloadedmetadata = (): void => {
      if (this.videoEl !== video || this.videoReqId !== reqId) return
      this.syncVideoPlayback()
    }
    // Decoding started: the codec is supported after all (a swapped-in video
    // may recover from a previous failure).
    video.onloadeddata = (): void => {
      if (this.videoEl !== video || this.videoReqId !== reqId) return
      this.reportVideoError(false)
      this.syncVideoPlayback()
    }
    this.layer.setAttribute('data-video', '')
    if (!paused) {
      video.play().catch(() => {
        // Autoplay policy or unsupported codec: keep the layer fallback silent.
        // `onerror` owns the unsupported-codec report; a play() rejection on its
        // own is not a decode failure and must not claim one.
      })
    }
  }

  /** Pause or resume the active background video according to visibility and low-power state. */
  private syncVideoPlayback(): void {
    if (!this.videoEl) return
    const lowPower = this.isLowPowerActive(this.lastSettings)
    const hidden = typeof document !== 'undefined' && Boolean(document.hidden)
    if (lowPower) {
      this.videoEl.autoplay = false
      this.videoEl.preload = 'metadata'
      if (typeof this.videoEl.pause === 'function') {
        this.videoEl.pause()
      }
      try {
        if (this.videoEl.currentTime !== 0) {
          this.videoEl.currentTime = 0
        }
      } catch {
        // Ignore unseekable state before metadata loads.
      }
    } else if (hidden) {
      this.videoEl.autoplay = false
      if (typeof this.videoEl.pause === 'function') {
        this.videoEl.pause()
      }
    } else {
      this.videoEl.preload = 'auto'
      this.videoEl.autoplay = true
      this.videoEl.play().catch(() => {})
    }
  }

  /**
   * Report a change in the background video's playability, at most once per
   * state so a settings re-apply cannot spam the row's store.
   * @param failed - whether the video is currently unplayable.
   */
  private reportVideoError(failed: boolean): void {
    if (this.videoFailed === failed) return
    this.videoFailed = failed
    this.onVideoPlaybackError?.(failed)
  }

  /** Create the background video element once. */
  private ensureVideo(): HTMLVideoElement {
    if (this.videoEl === undefined) {
      const video = document.createElement('video')
      video.muted = true
      video.loop = true
      video.playsInline = true
      video.autoplay = true
      this.layer.append(video)
      this.videoEl = video
    }
    return this.videoEl
  }

  /** Remove the video element and revoke its object URL. */
  private teardownVideo(): void {
    if (this.videoEl) {
      this.videoEl.onerror = null
      this.videoEl.onloadedmetadata = null
      this.videoEl.onloadeddata = null
      this.videoEl.remove()
      this.videoEl = undefined
    }
    if (this.videoUrl !== undefined) {
      URL.revokeObjectURL(this.videoUrl)
      this.videoUrl = undefined
    }
  }

  /** Retract every DOM node, token override, CSS variable, and attribute owned by this applier. */
  private retract(): void {
    this.composerCutoff.setActive(false)
    this.imageReqId += 1
    this.videoReqId += 1
    this.removeOverrides?.()
    this.removeOverrides = undefined
    // Drop the keys BEFORE tearing down: a getVideo()/getImage() still in
    // flight resolves after retract/dispose, and the key/reqId comparison is what stops it
    // from recreating media on the removed layer.
    this.videoKey = ''
    this.teardownVideo()
    this.layer.removeAttribute('data-video')
    this.layer.removeAttribute('data-bg-fit')
    this.reportVideoError(false)
    this.imageToken = ''
    this.teardownImage()
    this.style.remove()
    this.layer.remove()
    const body = document.body
    for (const name of BODY_VARIABLES) body.style.removeProperty(name)
    body.style.removeProperty('--dsw-mask-blur')
    body.style.removeProperty('--dsw-menu-backdrop-filter')
    body.removeAttribute('data-dsw-bubble-ink-light')
    body.removeAttribute('data-dsw-bubble-ink-dark')
    body.removeAttribute('data-dsw-accent-ink-light')
    body.removeAttribute('data-dsw-accent-ink-dark')
    body.removeAttribute('data-dsw-translucent-input')
    body.removeAttribute('data-dsw-translucent-sidebar')
    body.removeAttribute('data-dsw-sliding')
    // Compositor anchor cleanup: remove the html attribute so the host's natural
    // background resumes after the plugin is disabled or unloaded.
    document.documentElement.removeAttribute('data-dsw-has-bg')
    document.documentElement.removeAttribute('data-dsw-translucent-surface')
    document.documentElement.removeAttribute('data-dsw-translucent-modal')
  }

  /** Retract the override layer, the stylesheet, the layer element, listeners, and body variables. */
  dispose(): void {
    this.disposed = true
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    this.reducedMotionQuery?.removeEventListener?.('change', this.onReducedMotionChange)
    this.reducedTransparencyQuery?.removeEventListener?.('change', this.onReducedTransparencyChange)
    this.retract()
    this.composerCutoff.dispose()
  }
}
