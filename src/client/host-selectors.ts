/**
 * Centralized registry of DeepSeek Harness (DSH) host and third-party CSS
 * selectors, custom properties, and drift-check contracts.
 *
 * Keeping every host-coupled selector in one module prevents silent CSS
 * regressions from leaking across files and lets `scripts/check-host-drift.ts`
 * verify host-owned tokens directly against an installed `@deepseek-ai/dsh`
 * bundle.
 */

/**
 * DSH host-owned CSS selectors used by `src/client/applier.ts`.
 *
 * Selector details are intentionally preserved verbatim for cascade,
 * specificity, and edge-case compatibility (see `AGENTS.md`).
 */
export const HOST_SELECTORS = {
  /** Dark-theme root attributes supported across DSH Web and Desktop builds. */
  darkModeRoot:
    ':is(html[data-ds-dark-theme], html[data-theme="dark"], body[data-ds-dark-theme], body[data-theme="dark"])',
  /** Split dark-theme guard targeting `html` only (paired with `body[data-dsw-*]` gates). */
  darkModeHtmlRoot: ':is(html[data-ds-dark-theme], html[data-theme="dark"])',
  /** Split dark-theme guard targeting `body` only (paired with `[data-dsw-*]` gates on `body`). */
  darkModeBodyRoot: ':is(body[data-ds-dark-theme], body[data-theme="dark"])',
  /** Light-mode guard on `html` excluding dark-theme attributes. */
  lightModeRootGuard: 'html:not([data-ds-dark-theme]):not([data-theme="dark"])',
  /** Light-mode guard on `body` excluding dark-theme attributes. */
  lightModeBodyGuard: 'body:not([data-ds-dark-theme]):not([data-theme="dark"])',
  /** Zero-specificity ancestor scope (`:where(#root, body)`) for light-mode portals and modals (Issue #38). */
  zeroSpecificityRoot: ':where(#root, body)',

  /** Windows desktop titlebar outer frame punch-out target (Issue #31). */
  windowsTitlebarFrame:
    'html[data-dsw-has-bg][data-windows-titlebar] [class*="_frame"], html[data-dsw-has-bg] [data-windows-titlebar] [class*="_frame"]',
  /** Windows desktop titlebar drag strip pseudo-element punch-out target (Issue #31). */
  windowsTitlebarFrameBefore:
    'html[data-dsw-has-bg][data-windows-titlebar] [class*="_frame"]:before, html[data-dsw-has-bg] [data-windows-titlebar] [class*="_frame"]:before',

  /** Right-sidebar fullscreen shell container (Issue #53). */
  rightbarFullscreenPanel:
    'html:is([data-dsw-has-bg], [data-dsw-translucent-surface]) #root [data-sidebar-right-panel="fullscreen"][data-sidebar-right-open]',
  /** Center chat column occluded behind a fullscreen right sidebar (Issue #53). */
  rightbarFullscreenCenterCol:
    'html:is([data-dsw-has-bg], [data-dsw-translucent-surface]) #root [class*="_frame"][data-rightbar-fullscreen] > [class*="_centerCol"]',
  /** Left sidebar / leading seat occluded behind a fullscreen right sidebar on non-Windows non-drawer shells (Issue #53). */
  rightbarFullscreenSidebarCol:
    'html:not([data-windows-titlebar]):is([data-dsw-has-bg], [data-dsw-translucent-surface]) body:not([data-windows-titlebar]) #root [class*="_frame"][data-rightbar-fullscreen]:not([data-sidebar-drawer]) > :is([class*="_sidebarCol"], [class*="_leadingSeat"])',

  /** User message bubbles, excluding floating tooltip portals (`[data-side]`, `[data-portal]`). */
  userBubble: ':is([class*="_bubble"], [class*="bubble" i]):not([data-side]):not([data-portal])',
  /** Inline file/skill/session reference chip inside user message bubbles (Issue #27). */
  userBubbleRefChip: '[class*="refChip"]',

  /**
   * Controls painted with `--dsw-alias-brand-primary` / `--dsw-alias-button-primary-fill`
   * whose `--dsw-alias-label-primary-foreground` must track the custom accent ink.
   */
  accentSurfaceControls:
    ':is(button:is([class*="_primary"]:not([class*="danger" i]), [class*="_info"], [class*="_chipActive"]), a[class*="_primary"], [role="switch"][aria-checked="true"], input:checked + [class*="_indicator"], [data-dsw-accent-surface])',

  /** Solid-tone Tag component whose text needs inverted ink over opaque `label-primary` pills. */
  solidTag: "[data-tone='solid']",

  /** Menu surface elements receiving `--dsw-menu-surface-fill` and transparent group headers. */
  menuMaterial: '[data-menu-material], :is(#root, body) [data-menu-material], :is(#root, body) [class*="menu" i]',
  /** macOS opaque menu backing layer cleared so wallpaper/chat shows through. */
  menuBacking: ':is([data-menu-backing], [data-menu-material] > [class*="_backing"])',
  /**
   * Menu and popover containers scoped to `popoverAlpha`.
   * IMPORTANT: Class selectors MUST stay case-sensitive (`[class$="_menu"]`, `[class*="_menu "]`,
   * `[class*="_menu_"]`, `[class*="_submenu"]`) so trigger buttons like `.hHd-Xa_moreMenu`
   * are never matched (see `AGENTS.md`).
   */
  menuContainers:
    ':is([data-menu-material], [data-trigger-menu], [role="menu"], [role="listbox"], [class$="_menu"], [class*="_menu "], [class*="_menu_"], [class*="_submenu"], [class*="popover" i])',

  /**
   * Modal and Settings dialog root containers scoped to `modalAlpha` (Issue #37, #38).
   * Light-mode rules in `applier.ts` MUST prefix this with `:where(#root, body)` (never
   * `:is(#root, body)`) and preserve `:not([class*="overlay" i]):not([class*="mask" i])`.
   */
  modalContainers:
    ':is([role="dialog"], [aria-modal="true"], [data-shortcut-modal="settings"], [class$="_dialog"], [class*="_dialog "]):not([class*="overlay" i]):not([class*="mask" i])',

  /** Left sidebar column (`SidebarRoot` wrapper). */
  sidebarCol: ':is([class*="_sidebarCol"], [class*="sidebarCol" i])',
  /** Unselected sidebar rows/buttons that should show hover tint. */
  sidebarInteractiveItems:
    ':is([class*="_sessionRow"], [class*="sessionRow" i], [class*="_panelRow"], [class*="panelRow" i], button):hover:not(:is([class*="_selected"], [class*="selected" i], [class*="_panelActive"], [class*="panelActive" i], [class*="_tabActive"], [class*="tabActive" i]))',
  /** Active sidebar navigation tabs retaining active fill on hover. */
  sidebarActiveTabs: ':is([class*="_tabActive"], [class*="tabActive" i])',
  /** Bottom session-list gradient fade overlay hidden when `sidebarAlpha < 1`. */
  sidebarFade: ':is([class$="_fade"], [class*="_fade "])',

  /** Composer input card (frosted via `::before` so overlays are never clipped). */
  composerCard: ':is([data-composer-card], [class*="_card"]:has([class*="_input"]))',
  /** Sticky composer seat wrapping the input card and statistics dock. */
  composerSeat: '[data-composer-seat]',
  /** Chat transcript column inside the conversation scrollport. */
  chatFlow: '[data-chat-flow]',
  /** Conversation content root (carries the hero / settling / active phase). */
  conversationContent: '[data-conversation-content]',
  /** Conversation scrollport owning the chat transcript and sticky composer seat. */
  conversationScroll: '[data-conversation-scroll]',
  /** Composer slash-command / trigger overlay rendered above the card. */
  composerOverlay: '[data-composer-overlay]',

  /** Host `SlotOutlet` wrapper (`display: contents`) pierced for z-index layering. */
  slotOutlet: '[data-slot]',

  /** Individual chat/content surfaces receiving `glassBlur` backdrop-filter. */
  glassSurfaces:
    ':is([class*="_fileCard"], [class*="_bubble"]:not([data-side]):not([data-portal]), [data-code-block])',
} as const

/**
 * Third-party plugin selectors and CSS custom properties targeted by
 * compatibility rules in `src/client/applier.ts`. Kept separate from
 * `HOST_SELECTORS` and excluded from `HOST_DRIFT_CONTRACTS`.
 */
export const THIRD_PARTY_SELECTORS = {
  /** `dsh-better-sidebar` (verified on 0.30.1 / 0.33.0) switch thumbs & solid buttons. */
  betterSidebar: {
    checkedSwitchThumbs:
      ':is([class*="_cardOn"] [class*="_cardSwitchThumb"], input:checked + [class*="_switchTrack"] [class*="_switchThumb"])',
    solidDoneButton:
      ':is([class*="_popupDialog"], [class*="_pluginModal"]) button:is([class$="_done"], [class*="_done "], [class*="_done_"])',
    pluginCopyButton: ':is([class*="_popupDialog"], [class*="_pluginModal"]) button[class*="_pluginCopyBtn"]',
    pluginCopyButtonHover: '[class*="_pluginModal"] button[class*="_pluginCopyBtn"]:hover',
  },
  /** Deliverables & changed-files cards (`dsh-client-ui-deliverables` / legacy hashes). */
  deliverables: {
    semanticSurfaces:
      ':is(html, body) :is([class*="card" i], [class*="root" i], [class*="file" i], [class*="header" i], [class*="deliverable" i], [class*="changes" i])',
    legacyHashSelectors: ':is(html, body) [class*="kuvljq"], :is(html, body) [class*="flL80G"]',
    cssVars: ['--changes-fill', '--changes-hover', '--deliverable-fill', '--deliverable-hover'] as const,
  },
  /** `dsh-context` (>= 0.82.1) light-mode canvas & control-track overrides. */
  dshContext: {
    lightRoot:
      'html:is([data-dsw-has-bg], [data-dsw-translucent-surface]):not([data-ds-dark-theme]):not([data-theme="dark"]) body:not([data-ds-dark-theme]):not([data-theme="dark"])',
    cssVars: ['--lc-canvas', '--lc-control-track'] as const,
  },
} as const

/** Category of a DSH-host-owned drift contract. */
export type HostDriftContractKind = 'css-module-suffix' | 'data-attribute' | 'slot-contract'

/** One DSH-host-owned token checked against installed `@deepseek-ai/dsh` bundles. */
export interface HostDriftContract {
  /** Verbatim token searched in DSH client bundles. */
  token: string
  /** Contract kind. */
  kind: HostDriftContractKind
  /** Corresponding key in `HOST_SELECTORS` (or host slot name). */
  selectorKey: string
  /** Whether a missing token fails `pnpm check:host-drift`. */
  required: boolean
  /** Brief description of where DSH uses this token. */
  description: string
}

/**
 * DSH-host-owned contracts verified by `scripts/check-host-drift.ts` against
 * real `@deepseek-ai/dsh` client bundles.
 */
export const HOST_DRIFT_CONTRACTS: readonly HostDriftContract[] = [
  // CSS module class suffixes
  { token: '_frame', kind: 'css-module-suffix', selectorKey: 'windowsTitlebarFrame', required: true, description: 'Outer three-column shell frame' },
  { token: '_sidebarCol', kind: 'css-module-suffix', selectorKey: 'sidebarCol', required: true, description: 'Left sidebar column container' },
  { token: '_centerCol', kind: 'css-module-suffix', selectorKey: 'rightbarFullscreenCenterCol', required: true, description: 'Center chat column container' },
  { token: '_leadingSeat', kind: 'css-module-suffix', selectorKey: 'rightbarFullscreenSidebarCol', required: true, description: 'Leading seat column in shell frame' },
  { token: '_sessionRow', kind: 'css-module-suffix', selectorKey: 'sidebarInteractiveItems', required: true, description: 'Sidebar session list row' },
  { token: '_panelRow', kind: 'css-module-suffix', selectorKey: 'sidebarInteractiveItems', required: true, description: 'Sidebar panel navigation row' },
  { token: '_fade', kind: 'css-module-suffix', selectorKey: 'sidebarFade', required: true, description: 'Sidebar session list bottom gradient fade' },
  { token: '_bubble', kind: 'css-module-suffix', selectorKey: 'userBubble', required: true, description: 'User message bubble surface' },
  { token: '_fileCard', kind: 'css-module-suffix', selectorKey: 'glassSurfaces', required: true, description: 'Attachment file card surface' },
  { token: '_menu', kind: 'css-module-suffix', selectorKey: 'menuContainers', required: true, description: 'Menu container class suffix' },
  { token: '_backing', kind: 'css-module-suffix', selectorKey: 'menuBacking', required: true, description: 'macOS menu opaque backing layer' },
  { token: '_dialog', kind: 'css-module-suffix', selectorKey: 'modalContainers', required: true, description: 'Modal dialog root container' },
  { token: '_primary', kind: 'css-module-suffix', selectorKey: 'accentSurfaceControls', required: true, description: 'Primary accent-filled button/link' },
  { token: '_info', kind: 'css-module-suffix', selectorKey: 'accentSurfaceControls', required: true, description: 'Info accent-filled button' },
  { token: '_chipActive', kind: 'css-module-suffix', selectorKey: 'accentSurfaceControls', required: true, description: 'Active feedback chip control' },
  { token: '_indicator', kind: 'css-module-suffix', selectorKey: 'accentSurfaceControls', required: true, description: 'Checked onboarding checkbox indicator' },
  { token: '_refChip', kind: 'css-module-suffix', selectorKey: 'userBubbleRefChip', required: true, description: 'Inline reference chip inside user bubble' },

  // Data attributes
  { token: 'data-windows-titlebar', kind: 'data-attribute', selectorKey: 'windowsTitlebarFrame', required: true, description: 'Windows desktop custom titlebar flag' },
  { token: 'data-sidebar-right-panel', kind: 'data-attribute', selectorKey: 'rightbarFullscreenPanel', required: true, description: 'Right-sidebar panel mode attribute' },
  { token: 'data-sidebar-right-open', kind: 'data-attribute', selectorKey: 'rightbarFullscreenPanel', required: true, description: 'Right-sidebar open state attribute' },
  { token: 'data-rightbar-fullscreen', kind: 'data-attribute', selectorKey: 'rightbarFullscreenCenterCol', required: true, description: 'Shell frame fullscreen rightbar attribute' },
  { token: 'data-sidebar-drawer', kind: 'data-attribute', selectorKey: 'rightbarFullscreenSidebarCol', required: false, description: 'Legacy pre-0.2.1-rc.3 narrow-viewport drawer attribute kept for backward compatibility' },
  { token: 'data-composer-card', kind: 'data-attribute', selectorKey: 'composerCard', required: true, description: 'Composer input card element attribute' },
  { token: 'data-composer-seat', kind: 'data-attribute', selectorKey: 'composerSeat', required: true, description: 'Sticky composer seat wrapping the input card and statistics dock' },
  { token: 'data-chat-flow', kind: 'data-attribute', selectorKey: 'chatFlow', required: true, description: 'Chat transcript column inside the conversation scrollport' },
  { token: 'data-conversation-content', kind: 'data-attribute', selectorKey: 'conversationContent', required: true, description: 'Conversation content root carrying the phase attribute' },
  { token: 'data-conversation-scroll', kind: 'data-attribute', selectorKey: 'conversationScroll', required: true, description: 'Conversation scrollport owning the chat flow and composer seat' },
  { token: 'data-content-phase', kind: 'data-attribute', selectorKey: 'conversationContent', required: true, description: 'Conversation phase (hero / settling / active)' },
  { token: 'data-composer-overlay', kind: 'data-attribute', selectorKey: 'composerOverlay', required: true, description: 'Composer overlay slot attribute' },
  { token: 'data-menu-material', kind: 'data-attribute', selectorKey: 'menuMaterial', required: true, description: 'MenuSurface material element attribute' },
  { token: 'data-trigger-menu', kind: 'data-attribute', selectorKey: 'menuContainers', required: true, description: 'Slash/input trigger menu attribute' },
  { token: 'data-menu-backing', kind: 'data-attribute', selectorKey: 'menuBacking', required: true, description: 'MenuSurface macOS backing attribute' },
  { token: 'data-shortcut-modal', kind: 'data-attribute', selectorKey: 'modalContainers', required: true, description: 'Settings shortcut modal identifier' },
  { token: 'data-code-block', kind: 'data-attribute', selectorKey: 'glassSurfaces', required: true, description: 'Rendered code block container attribute' },
  { token: 'data-tone', kind: 'data-attribute', selectorKey: 'solidTag', required: true, description: 'Tag tone attribute' },
  { token: 'data-ds-dark-theme', kind: 'data-attribute', selectorKey: 'darkModeRoot', required: true, description: 'DSH dark theme root attribute' },
  { token: 'data-slot', kind: 'data-attribute', selectorKey: 'slotOutlet', required: true, description: 'Host SlotOutlet wrapper attribute' },

  // Slot contracts
  { token: 'settings.section', kind: 'slot-contract', selectorKey: 'settings.section', required: true, description: 'Host settings section slot prefix' },
] as const
