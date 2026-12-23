/**
 * Real headless Chromium CSS cascade & WCAG contrast regression suite.
 * Bundles `src/client/applier.ts` in memory with Rolldown and executes the
 * real `AppearanceApplier` directly inside Chromium against a faithful DSH
 * host DOM, asserting computed styles, WCAG contrast, and clean `dispose()`.
 */
import { chromium, type Browser, type Page } from 'playwright-core'
// Relies on tsdown re-exporting its bundled `rolldown` dependency so no extra devDependency is needed.
import { Rolldown } from 'tsdown'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_DARK_THEME, DEFAULT_SETTINGS, type AppearanceSettings } from '../../src/appearance-settings.ts'
import { BG_LAYER_ID, STYLE_ID } from '../../src/client/applier.ts'
import { contrastRatio, formatHex, relativeLuminance } from '../../src/client/color.ts'

const HOST_OVERRIDES_STYLE_ID = 'dsh-host-overrides'

const STOCK_HOST_CSS = `
:root {
  --dsw-alias-bg-base: #ffffff;
  --dsw-alias-bg-layer-1: #ffffff;
  --dsw-alias-bg-layer-2: #ffffff;
  --dsw-alias-bg-layer-3: #ffffff;
  --dsw-alias-label-primary: #0f1115;
  --dsw-alias-label-tertiary: #9ea3a8;
  --dsw-alias-label-primary-inverted: #fafaf9;
  --dsw-alias-label-primary-foreground: #fafaf9;
  --dsw-alias-brand-primary: #0f1115;
  --dsw-alias-state-business-primary: #4176e6;
  --dsw-alias-button-primary-fill: var(--dsw-alias-brand-primary);
  --dsw-alias-button-primary-hover: #43454a;
  --dsw-alias-button-info-fill: #4176e6;
  --dsw-specific-sidebar-fill: #f9fafb;
  --dsw-specific-sidebar-nav-item-active-accent: #edf3fe;
  --dsw-specific-bubble: #edf3fe;
  --dsw-specific-input-major: #ffffff;
  --dsw-alias-tooltip-bg: #151517;
  --dsw-alias-tooltip-label: #fafaf9;
  --dsw-static-neutral-bluish-75: #f2f4f7;
}
html[data-ds-dark-theme] {
  --dsw-alias-bg-base: #151517;
  --dsw-alias-bg-layer-1: #232324;
  --dsw-alias-bg-layer-2: #2c2c2e;
  --dsw-alias-bg-layer-3: #353638;
  --dsw-alias-label-primary: #fafaf9;
  --dsw-alias-label-tertiary: #808285;
  --dsw-alias-label-primary-inverted: #0f1115;
  --dsw-alias-label-primary-foreground: #0f1115;
  --dsw-alias-brand-primary: #f9fafb;
  --dsw-alias-state-business-primary: #7aaaff;
  --dsw-alias-button-primary-fill: var(--dsw-alias-brand-primary);
  --dsw-alias-button-primary-hover: #ebeef2;
  --dsw-alias-button-info-fill: #7aaaff;
  --dsw-specific-sidebar-fill: #1b1b1c;
  --dsw-specific-sidebar-nav-item-active-accent: #2c2c2e;
  --dsw-specific-bubble: #2c2c2e;
  --dsw-specific-input-major: #2c2c2e;
}
body {
  --lc-control-track: var(--dsw-alias-bg-layer-2);
}
body:not([data-ds-dark-theme]) {
  --lc-canvas: var(--dsw-static-neutral-bluish-75);
  --lc-control-track: var(--dsw-static-neutral-bluish-75);
}
.lc-root {
  background: var(--lc-canvas, transparent);
}
.lc-card {
  background: var(--dsw-alias-bg-layer-1);
}
.lc-gran {
  background: var(--lc-control-track);
}
.qc_checkboxChecked {
  background-color: var(--dsw-alias-label-primary);
  color: var(--dsw-alias-label-primary-foreground);
}
.qc_badge {
  background-color: var(--dsw-specific-sidebar-nav-item-active-accent);
  color: var(--dsw-alias-button-info-fill);
}
button[class*="_primary"] {
  background-color: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
}
button[class*="_info"] {
  background-color: var(--dsw-alias-button-info-fill);
  color: var(--dsw-alias-label-primary-foreground);
}
[data-composer-card] {
  background-color: var(--dsw-specific-input-major);
  border-radius: 12px;
}
.shell_sidebarCol {
  background-color: var(--dsw-specific-sidebar-fill);
}
.sb_root {
  background-color: var(--dsw-specific-sidebar-fill);
}
[role="dialog"] {
  background-color: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
}
.chat_bubble {
  background-color: var(--dsw-specific-bubble);
  color: var(--dsw-alias-label-primary);
}
.tip_bubble[data-side] {
  background-color: var(--dsw-alias-tooltip-bg);
  color: var(--dsw-alias-tooltip-label);
}
[data-sidebar-right-panel="fullscreen"][data-sidebar-right-open] {
  background-color: rgb(from var(--dsw-alias-bg-base) r g b / 1) !important;
}
._2vuxea_cardSwitchTrack {
  background: var(--dsw-alias-bg-layer-2);
}
._2vuxea_cardSwitchThumb {
  background: var(--dsw-alias-label-tertiary);
}
._2vuxea_cardOn ._2vuxea_cardSwitchTrack {
  background: var(--dsw-alias-button-primary-fill);
}
._2vuxea_cardOn ._2vuxea_cardSwitchThumb {
  background: var(--dsw-alias-bg-layer-3);
}
._2vuxea_switchTrack {
  background: var(--dsw-alias-bg-layer-2);
}
._2vuxea_switchThumb {
  background: var(--dsw-alias-label-tertiary);
}
._2vuxea_switchInput:checked + ._2vuxea_switchTrack {
  background: var(--dsw-alias-button-primary-fill);
}
._2vuxea_switchInput:checked + ._2vuxea_switchTrack ._2vuxea_switchThumb {
  background: var(--dsw-alias-bg-layer-3);
}
._2vuxea_done,
._2vuxea_pluginCopyBtn {
  background: var(--dsw-alias-label-primary);
  color: var(--dsw-alias-bg-layer-3);
}
._2vuxea_pluginCopyBtn:hover {
  background: var(--dsw-alias-button-primary-hover);
}

/* Composer-seat skeleton used by the transcript-cutoff regression. */
.conv_content {
  width: 720px;
}
.conv_scroller {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 400px;
  overflow-y: auto;
}
.conv_flow {
  flex: none;
}
.conv_row {
  height: 60px;
  box-sizing: border-box;
}
.conv_seat {
  position: sticky;
  bottom: 0;
  z-index: 9;
  flex: none;
  box-sizing: border-box;
  height: 100px;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--dsw-alias-bg-base) 0%, transparent) 0px,
    var(--dsw-alias-bg-base) 36px
  );
}
.conv_input {
  box-sizing: border-box;
  width: 100%;
  padding: 0 16px 4px;
}
.conv_dock {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 22px;
  padding-top: 4px;
}
.conv_dock .stat {
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
  white-space: nowrap;
}

`

const FIXTURE_HTML = `<!doctype html>
<html>
  <body>
    <div id="root">
      <div class="shell_frame" data-rightbar-fullscreen>
        <div class="shell_sidebarCol">
          <div data-slot="sidebar">
            <div class="sb_root">Sidebar</div>
          </div>
        </div>
        <div class="shell_centerCol">
          <div class="qc_option">
            <span class="qc_checkboxChecked">✓</span>
            <span class="qc_badge">推荐</span>
          </div>
          <button type="button" class="btn_primary global_primary">确定</button>
          <button type="button" class="btn_info global_info">信息</button>
          <div class="chat_bubble">User message</div>
          <label class="outside_switch">
            <input type="checkbox" class="_2vuxea_switchInput" checked />
            <span class="_2vuxea_switchTrack"><span class="_2vuxea_switchThumb outside_thumb_on"></span></span>
          </label>
          <div class="lc-root">
            <div class="lc-gran">步骤</div>
            <div class="lc-card">Context</div>
          </div>
          <div data-composer-card class="cc_card">
            <div data-composer-overlay class="cc_overlay">Slash</div>
            <textarea class="cc_input"></textarea>
            <button type="button" class="btn_primary composer_primary">发送</button>
            <button type="button" class="btn_info composer_info">继续</button>
          </div>
        </div>
        <div data-sidebar-right-panel="fullscreen" data-sidebar-right-open class="rb_fullscreen">Rightbar</div>
      </div>
      <div role="dialog" aria-modal="true" class="modal_dialog">
        Settings Modal
        <label class="sb_switch_on">
          <input type="checkbox" class="_2vuxea_switchInput" checked />
          <span class="_2vuxea_switchTrack sb_track_on"><span class="_2vuxea_switchThumb sb_thumb_on"></span></span>
        </label>
        <label class="sb_switch_off">
          <input type="checkbox" class="_2vuxea_switchInput" />
          <span class="_2vuxea_switchTrack sb_track_off"><span class="_2vuxea_switchThumb sb_thumb_off"></span></span>
        </label>
        <div class="_2vuxea_card _2vuxea_cardOn">
          <span class="_2vuxea_cardSwitchTrack sb_card_track"><span class="_2vuxea_cardSwitchThumb sb_card_thumb"></span></span>
        </div>
      </div>
      <div role="dialog" aria-modal="true" class="modal_dialog _2vuxea_popupDialog">
        <button type="button" class="_2vuxea_done sb_done">完成</button>
      </div>
      <div role="dialog" aria-modal="true" class="modal_dialog _2vuxea_pluginModal">
        <button type="button" class="_2vuxea_pluginCopyBtn sb_copy">复制</button>
      </div>
    </div>
    <div class="tip_bubble" data-side="top" data-portal="">Tooltip</div>
  </body>
</html>`

const CUTOFF_FIXTURE_HTML = `<!doctype html>
<html>
  <body>
    <div id="root">
      <div class="conv_content" data-conversation-content data-content-phase="active">
        <div class="conv_scroller" data-conversation-scroll>
          <div class="conv_flow" data-chat-flow>
            ${Array.from({ length: 30 }, (_, i) => i === 5
              ? '<div class="conv_row" data-row="5"><div class="x_bubble" data-test-bubble>bubble</div></div>'
              : `<div class="conv_row" data-row="${i}">row ${i} transcript text</div>`).join('')}
          </div>
          <div class="conv_seat" data-composer-seat>
            <div class="conv_input">
              <div data-composer-card class="cc_card">
                <textarea class="cc_input"></textarea>
              </div>
              <div class="conv_dock" data-composer-dock>
                <span class="stat">5 轮 142 步 · 189 tok/s</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </body>
</html>`

interface RgbaColor {
  r: number
  g: number
  b: number
  a: number
}

interface ApplierInstance {
  apply(settings: AppearanceSettings): void
  dispose(): void
}

interface TestWindow extends Window {
  __AppearanceApplierBundle__?: {
    AppearanceApplier: new (ctx: unknown) => ApplierInstance
  }
  __activeApplier__?: ApplierInstance
  __activeSettings__?: AppearanceSettings
}

function full(partial: Partial<AppearanceSettings> = {}): AppearanceSettings {
  return { ...DEFAULT_SETTINGS, ...partial }
}

function parseRgba(cssColor: string): RgbaColor {
  const match = cssColor.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i)
  if (!match) throw new Error(`Expected rgb/rgba color, got: ${cssColor}`)
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] === undefined ? 1 : Number(match[4]),
  }
}

function compositeOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const alpha = fg.a
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  }
}

function toHex(color: RgbaColor): string {
  return formatHex({
    r: Math.round(color.r),
    g: Math.round(color.g),
    b: Math.round(color.b),
  })
}

const applierUrl = new URL('../../src/client/applier.ts', import.meta.url)
const decodedApplierPath = decodeURIComponent(applierUrl.pathname)
const APPLIER_ENTRY = /^\/[A-Za-z]:\//.test(decodedApplierPath) ? decodedApplierPath.slice(1) : decodedApplierPath

async function bundleApplierForBrowser(): Promise<string> {
  const bundle = await Rolldown.rolldown({
    input: APPLIER_ENTRY,
    platform: 'browser',
  })
  try {
    const out = await bundle.generate({
      format: 'iife',
      name: '__AppearanceApplierBundle__',
    })
    const chunk = out.output.find((entry) => entry.type === 'chunk')
    if (chunk === undefined || chunk.type !== 'chunk') {
      throw new Error('Rolldown produced no output chunk for src/client/applier.ts')
    }
    return chunk.code
  } finally {
    await bundle.close()
  }
}

async function renderFixture(
  page: Page,
  applierBundleCode: string,
  settings: AppearanceSettings,
  mode: 'light' | 'dark',
  html: string = FIXTURE_HTML,
): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as TestWindow
    win.__activeApplier__?.dispose()
    win.__activeApplier__ = undefined
    win.__activeSettings__ = undefined
  })
  await page.setContent(html)
  await page.addStyleTag({ content: STOCK_HOST_CSS })
  await page.addScriptTag({ content: applierBundleCode })
  await page.evaluate(
    ({ nextSettings, themeMode, hostOverridesId }) => {
      if (themeMode === 'dark') {
        document.documentElement.setAttribute('data-ds-dark-theme', '')
      }
      let overrideGen = 0
      const hostCtx = {
        theme: {
          overrideTokens(
            _source: string,
            overrides: Record<string, { light: string; dark: string }>,
          ): () => void {
            const gen = ++overrideGen
            const entries = Object.entries(overrides)
            if (entries.length === 0) {
              document.getElementById(hostOverridesId)?.remove()
              return () => {}
            }
            let style = document.getElementById(hostOverridesId) as HTMLStyleElement | null
            if (style === null) {
              style = document.createElement('style')
              style.id = hostOverridesId
              document.head.append(style)
            }
            const lightDecls: string[] = []
            const darkDecls: string[] = []
            for (const [token, pair] of entries) {
              if (pair.light) lightDecls.push(`  ${token}: ${pair.light};`)
              if (pair.dark) darkDecls.push(`  ${token}: ${pair.dark};`)
            }
            style.textContent = `:root {\n${lightDecls.join('\n')}\n}\nhtml[data-ds-dark-theme] {\n${darkDecls.join('\n')}\n}`
            return () => {
              if (overrideGen === gen) {
                document.getElementById(hostOverridesId)?.remove()
              }
            }
          },
        },
      }
      const win = window as unknown as TestWindow
      const Bundle = win.__AppearanceApplierBundle__
      if (!Bundle) throw new Error('Missing __AppearanceApplierBundle__ on window')
      const applier = new Bundle.AppearanceApplier(hostCtx)
      applier.apply(nextSettings)
      win.__activeApplier__ = applier
      win.__activeSettings__ = nextSettings
    },
    { nextSettings: settings, themeMode: mode, hostOverridesId: HOST_OVERRIDES_STYLE_ID },
  )
  await page.evaluate(() => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()) }))
}

async function readStyles(page: Page, selector: string, pseudo?: string) {
  return page.evaluate(
    ({ sel, ps }) => {
      const el = document.querySelector(sel)
      if (!el) throw new Error(`Missing element: ${sel}`)
      const cs = window.getComputedStyle(el, ps)
      return {
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        opacity: cs.opacity,
        visibility: cs.visibility,
        pointerEvents: cs.pointerEvents,
        backdropFilter: cs.backdropFilter,
        filter: cs.filter,
        backgroundSize: cs.backgroundSize,
        backgroundPosition: cs.backgroundPosition,
        objectFit: cs.objectFit,
        objectPosition: cs.objectPosition,
      }
    },
    { sel: selector, ps: pseudo },
  )
}

async function waitForFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
}

describe('Chromium CSS & contrast regressions', () => {
  let browser: Browser
  let page: Page
  let applierBundleCode: string
  const pageErrors: string[] = []

  beforeAll(async () => {
    applierBundleCode = await bundleApplierForBrowser()
    browser = await chromium.launch({ headless: true })
    page = await browser.newPage()
    page.on('pageerror', (err) => { pageErrors.push(err.message) })
    page.on('console', (msg) => {
      if (msg.type() === 'error') pageErrors.push(msg.text())
    })
  })

  afterEach(() => {
    try {
      expect(pageErrors).toEqual([])
    } finally {
      pageErrors.length = 0
    }
  })

  afterAll(async () => {
    await page?.close()
    await browser?.close()
  })

  it('1. default dark theme keeps QuestionComposer checked checkbox high contrast (>= 7:1)', async () => {
    await renderFixture(page, applierBundleCode, full(), 'dark')
    const styles = await readStyles(page, '.qc_checkboxChecked')
    const fg = parseRgba(styles.color)
    const bg = parseRgba(styles.backgroundColor)
    expect(bg).toEqual({ r: 250, g: 250, b: 249, a: 1 })
    expect(fg).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    expect(contrastRatio(toHex(fg), toHex(bg))).toBeGreaterThanOrEqual(7)
  })

  it('2. inputAlpha 0 keeps QuestionComposer 推荐 badge opaque (>= 4.5:1) while making composer send button transparent', async () => {
    await renderFixture(page, applierBundleCode, full({ inputAlpha: 0 }), 'dark')
    const badge = await readStyles(page, '.qc_badge')
    const composerSend = await readStyles(page, '.composer_primary')
    const badgeFg = parseRgba(badge.color)
    const badgeBg = parseRgba(badge.backgroundColor)
    expect(badgeFg.a).toBe(1)
    expect(contrastRatio(toHex(badgeFg), toHex(badgeBg))).toBeGreaterThanOrEqual(4.5)
    expect(parseRgba(composerSend.backgroundColor).a).toBe(0)
  })

  it('3. light mode + dark wallpaper (imageDark) + inputAlpha 0.5 flips primary & composer buttons to light fill with dark ink (>= 4.5:1)', async () => {
    await renderFixture(
      page,
      applierBundleCode,
      full({ backgroundImage: 'data:image/webp;base64,AAAA', imageDark: true, inputAlpha: 0.5 }),
      'light',
    )
    const globalPrimary = await readStyles(page, '.global_primary')
    const composerSend = await readStyles(page, '.composer_primary')
    const backdrop = { r: 21, g: 21, b: 23, a: 1 }

    const globalBg = parseRgba(globalPrimary.backgroundColor)
    const globalFg = parseRgba(globalPrimary.color)
    expect(globalBg).toEqual({ r: 249, g: 250, b: 251, a: 1 })
    expect(globalFg).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    expect(contrastRatio(toHex(globalFg), toHex(globalBg))).toBeGreaterThanOrEqual(7)

    const sendBg = parseRgba(composerSend.backgroundColor)
    const sendFg = parseRgba(composerSend.color)
    expect(sendBg).toEqual({ r: 249, g: 250, b: 251, a: 0.5 })
    expect(contrastRatio(toHex(sendFg), toHex(compositeOver(sendBg, backdrop)))).toBeGreaterThanOrEqual(4.5)
  })

  it('4. custom bright accent (#f5e050) in dark mode scopes dark ink to primary & info buttons without breaking neutral checkboxes', async () => {
    await renderFixture(page, applierBundleCode, full({ dark: { ...DEFAULT_DARK_THEME, accent: '#f5e050' } }), 'dark')
    const globalPrimary = await readStyles(page, '.global_primary')
    const globalInfo = await readStyles(page, '.global_info')
    const checkbox = await readStyles(page, '.qc_checkboxChecked')

    expect(parseRgba(globalPrimary.color)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    expect(parseRgba(globalInfo.color)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    expect(contrastRatio(toHex(parseRgba(globalPrimary.color)), toHex(parseRgba(globalPrimary.backgroundColor)))).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(toHex(parseRgba(globalInfo.color)), toHex(parseRgba(globalInfo.backgroundColor)))).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(toHex(parseRgba(checkbox.color)), toHex(parseRgba(checkbox.backgroundColor)))).toBeGreaterThanOrEqual(7)
  })

  it('5. dark mode modal dialog stays dark under translucent panels (Issue #38)', async () => {
    await renderFixture(page, applierBundleCode, full({ surfaceAlpha: 0.4, modalAlpha: 0.85 }), 'dark')
    const modal = await readStyles(page, '[role="dialog"]')
    const backdrop = { r: 21, g: 21, b: 23, a: 1 }
    const effective = compositeOver(parseRgba(modal.backgroundColor), backdrop)
    expect(relativeLuminance(toHex(effective))).toBeLessThan(0.25)
  })

  it('6. fullscreen right sidebar with wallpaper overrides dsh-skins opaque black and hides occluded center column (Issue #53)', async () => {
    await renderFixture(
      page,
      applierBundleCode,
      full({ backgroundImage: 'data:image/webp;base64,AAAA', surfaceAlpha: 0.5 }),
      'dark',
    )
    const rightbar = await readStyles(page, '[data-sidebar-right-panel="fullscreen"]')
    const center = await readStyles(page, '.shell_centerCol')
    expect(parseRgba(rightbar.backgroundColor)).toEqual({ r: 0, g: 0, b: 0, a: 0 })
    expect(center.opacity).toBe('0')
    expect(center.visibility).toBe('hidden')
    expect(center.pointerEvents).toBe('none')
  })

  it('7. frosted glass (glassBlur: 12) keeps composer card and sidebar Backdrop-Root free while applying blur on ::before', async () => {
    await renderFixture(page, applierBundleCode, full({ glassBlur: 12 }), 'dark')
    const card = await readStyles(page, '[data-composer-card]')
    const cardBefore = await readStyles(page, '[data-composer-card]', '::before')
    const sidebar = await readStyles(page, '.shell_sidebarCol')
    const sidebarBefore = await readStyles(page, '.shell_sidebarCol', '::before')

    expect(card.backdropFilter).toBe('none')
    expect(sidebar.backdropFilter).toBe('none')
    expect(cardBefore.backdropFilter).toContain('blur(12px)')
    expect(sidebarBefore.backdropFilter).toContain('blur(12px)')
  })

  it('8. low-contrast user bubble triggers bubbleInk fallback (>= 7:1) without altering stock tooltip colors', async () => {
    await renderFixture(page, applierBundleCode, full({ panel: '#101010' }), 'light')
    const bubble = await readStyles(page, '.chat_bubble')
    const tooltip = await readStyles(page, '.tip_bubble[data-side]')

    const bubbleFg = parseRgba(bubble.color)
    const bubbleBg = parseRgba(bubble.backgroundColor)
    expect(contrastRatio(toHex(bubbleFg), toHex(bubbleBg))).toBeGreaterThanOrEqual(7)

    expect(parseRgba(tooltip.backgroundColor)).toEqual({ r: 21, g: 21, b: 23, a: 1 })
    expect(parseRgba(tooltip.color)).toEqual({ r: 250, g: 250, b: 249, a: 1 })
  })

  it('9. dispose() removes all plugin DOM nodes, attributes, inline variables, and restores stock styles', async () => {
    await renderFixture(
      page,
      applierBundleCode,
      full({
        backgroundImage: 'data:image/webp;base64,AAAA',
        surfaceAlpha: 0.5,
        inputAlpha: 0.4,
        glassBlur: 12,
        dark: { ...DEFAULT_DARK_THEME, accent: '#f5e050' },
      }),
      'dark',
    )

    const beforeDispose = await page.evaluate(
      ({ styleId, bgId, hostOverridesId }) => ({
        hasStyle: document.getElementById(styleId) !== null,
        hasBg: document.getElementById(bgId) !== null,
        hasHostOverrides: document.getElementById(hostOverridesId) !== null,
        hasBgAttr: document.documentElement.hasAttribute('data-dsw-has-bg'),
        hasTranslucentAttr: document.documentElement.hasAttribute('data-dsw-translucent-surface'),
      }),
      { styleId: STYLE_ID, bgId: BG_LAYER_ID, hostOverridesId: HOST_OVERRIDES_STYLE_ID },
    )
    expect(beforeDispose).toEqual({
      hasStyle: true,
      hasBg: true,
      hasHostOverrides: true,
      hasBgAttr: true,
      hasTranslucentAttr: true,
    })

    const afterDispose = await page.evaluate(
      ({ styleId, bgId, hostOverridesId }) => {
        const win = window as unknown as TestWindow
        win.__activeApplier__?.dispose()
        const dswAttrs = (el: Element): string[] =>
          Array.from(el.attributes).map((a) => a.name).filter((n) => n.startsWith('data-dsw-'))
        const dswVars: string[] = []
        for (let i = 0; i < document.body.style.length; i += 1) {
          const name = document.body.style.item(i)
          if (name.startsWith('--dsw-')) dswVars.push(name)
        }
        return {
          hasStyle: document.getElementById(styleId) !== null,
          hasBg: document.getElementById(bgId) !== null,
          hasHostOverrides: document.getElementById(hostOverridesId) !== null,
          htmlDswAttrs: dswAttrs(document.documentElement),
          bodyDswAttrs: dswAttrs(document.body),
          bodyDswVars: dswVars,
        }
      },
      { styleId: STYLE_ID, bgId: BG_LAYER_ID, hostOverridesId: HOST_OVERRIDES_STYLE_ID },
    )

    expect(afterDispose).toEqual({
      hasStyle: false,
      hasBg: false,
      hasHostOverrides: false,
      htmlDswAttrs: [],
      bodyDswAttrs: [],
      bodyDswVars: [],
    })

    const globalPrimary = await readStyles(page, '.global_primary')
    const card = await readStyles(page, '[data-composer-card]')
    expect(parseRgba(globalPrimary.backgroundColor)).toEqual({ r: 249, g: 250, b: 251, a: 1 })
    expect(parseRgba(globalPrimary.color)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    expect(parseRgba(card.backgroundColor)).toEqual({ r: 44, g: 44, b: 46, a: 1 })
  })

  it('10. dsh-context light-mode canvas becomes transparent over wallpaper and translucent under surfaceAlpha while staying stock in opaque and dark modes', async () => {
    const renderVisibleContext = async (settings: AppearanceSettings, mode: 'light' | 'dark'): Promise<void> => {
      await renderFixture(page, applierBundleCode, settings, mode)
      await page.evaluate(() => {
        document.querySelector('.shell_frame')?.removeAttribute('data-rightbar-fullscreen')
      })
    }

    // 1. Opaque mode without wallpaper keeps stock dsh-context light canvas (#f2f4f7)
    await renderVisibleContext(full(), 'light')
    const stockRoot = await readStyles(page, '.lc-root')
    expect(stockRoot.visibility).toBe('visible')
    expect(stockRoot.opacity).toBe('1')
    expect(parseRgba(stockRoot.backgroundColor)).toEqual({ r: 242, g: 244, b: 247, a: 1 })

    // 2. Wallpaper + surfaceAlpha 0.5 makes visible .lc-root transparent and .lc-card translucent
    await renderVisibleContext(
      full({ backgroundImage: 'data:image/webp;base64,AAAA', surfaceAlpha: 0.5 }),
      'light',
    )
    const bgRoot = await readStyles(page, '.lc-root')
    const bgCard = await readStyles(page, '.lc-card')
    expect(bgRoot.visibility).toBe('visible')
    expect(bgRoot.opacity).toBe('1')
    expect(parseRgba(bgRoot.backgroundColor)).toEqual({ r: 0, g: 0, b: 0, a: 0 })
    expect(parseRgba(bgCard.backgroundColor)).toEqual({ r: 255, g: 255, b: 255, a: 0.5 })

    // 3. No wallpaper + surfaceAlpha 0.4 makes visible .lc-root follow surfaceAlpha
    await renderVisibleContext(full({ surfaceAlpha: 0.4 }), 'light')
    const alphaRoot = await readStyles(page, '.lc-root')
    expect(alphaRoot.visibility).toBe('visible')
    expect(alphaRoot.opacity).toBe('1')
    expect(parseRgba(alphaRoot.backgroundColor)).toEqual({ r: 255, g: 255, b: 255, a: 0.4 })

    // 4. Dark wallpaper (imageDark) in light mode keeps .lc-root transparent and flips .lc-gran control track dark
    await renderVisibleContext(
      full({ backgroundImage: 'data:image/webp;base64,AAAA', imageDark: true }),
      'light',
    )
    const flippedRoot = await readStyles(page, '.lc-root')
    const flippedTrack = await readStyles(page, '.lc-gran')
    expect(flippedRoot.visibility).toBe('visible')
    expect(flippedRoot.opacity).toBe('1')
    expect(parseRgba(flippedRoot.backgroundColor)).toEqual({ r: 0, g: 0, b: 0, a: 0 })
    expect(relativeLuminance(toHex(parseRgba(flippedTrack.backgroundColor)))).toBeLessThan(0.15)

    // 5. Dark mode (body + html data-ds-dark-theme) with surfaceAlpha 0.4 keeps .lc-root transparent
    await renderVisibleContext(full({ surfaceAlpha: 0.4 }), 'dark')
    await page.evaluate(() => {
      document.body.setAttribute('data-ds-dark-theme', '')
    })
    const darkRoot = await readStyles(page, '.lc-root')
    const darkTrack = await readStyles(page, '.lc-gran')
    expect(darkRoot.visibility).toBe('visible')
    expect(darkRoot.opacity).toBe('1')
    expect(parseRgba(darkRoot.backgroundColor)).toEqual({ r: 0, g: 0, b: 0, a: 0 })
    expect(parseRgba(darkTrack.backgroundColor)).toEqual({ r: 44, g: 44, b: 46, a: 0.4 })

    // 6. Dark mode marked only on <html> (CodeRabbit case) never triggers the light-mode override
    await renderVisibleContext(full({ surfaceAlpha: 0.4 }), 'dark')
    await page.addStyleTag({ content: 'html[data-ds-dark-theme] body { --lc-canvas: #1c1c1e; }' })
    const htmlDarkRoot = await readStyles(page, '.lc-root')
    expect(parseRgba(htmlDarkRoot.backgroundColor)).toEqual({ r: 28, g: 28, b: 30, a: 1 })
  })

  it('11. dsh-better-sidebar checked switch thumbs and solid button labels stay opaque and high-contrast at modalAlpha 0', async () => {
    const assertOpaqueContrast = async (trackSel: string, thumbSel: string, minRatio = 7): Promise<void> => {
      const track = parseRgba((await readStyles(page, trackSel)).backgroundColor)
      const thumb = parseRgba((await readStyles(page, thumbSel)).backgroundColor)
      expect(track.a).toBe(1)
      expect(thumb.a).toBe(1)
      expect(contrastRatio(toHex(thumb), toHex(track))).toBeGreaterThanOrEqual(minRatio)
    }
    const assertButtonContrast = async (btnSel: string, minRatio = 7): Promise<void> => {
      const btn = await readStyles(page, btnSel)
      const bg = parseRgba(btn.backgroundColor)
      const fg = parseRgba(btn.color)
      expect(bg.a).toBe(1)
      expect(fg.a).toBe(1)
      expect(contrastRatio(toHex(fg), toHex(bg))).toBeGreaterThanOrEqual(minRatio)
    }

    // 1. Default opaque modalAlpha: 1 in dark mode leaves stock thumb untouched (#353638)
    await renderFixture(page, applierBundleCode, full({ modalAlpha: 1 }), 'dark')
    expect(parseRgba((await readStyles(page, '.sb_thumb_on')).backgroundColor)).toEqual({ r: 53, g: 54, b: 56, a: 1 })
    expect(parseRgba((await readStyles(page, '.sb_card_thumb')).backgroundColor)).toEqual({ r: 53, g: 54, b: 56, a: 1 })

    // 2. Light mode + modalAlpha 0 (exact user screenshot scenario)
    await renderFixture(page, applierBundleCode, full({ modalAlpha: 0 }), 'light')
    await assertOpaqueContrast('.sb_track_on', '.sb_thumb_on')
    await assertOpaqueContrast('.sb_card_track', '.sb_card_thumb')
    expect(parseRgba((await readStyles(page, '.sb_thumb_off')).backgroundColor)).toEqual({ r: 158, g: 163, b: 168, a: 1 })
    expect(parseRgba((await readStyles(page, '.outside_thumb_on')).backgroundColor)).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    await assertButtonContrast('.sb_done')
    await assertButtonContrast('.sb_copy')

    // 3. Light mode + text-only customization (light.text = '#808080', accent unset) + modalAlpha 0:
    //    checked switch thumbs must follow track (#0f1115 -> #fafaf9), NOT global label-primary-foreground (#0f1115)
    await renderFixture(
      page,
      applierBundleCode,
      full({ modalAlpha: 0, light: { ...DEFAULT_SETTINGS.light, text: '#808080' } }),
      'light',
    )
    expect(parseRgba((await readStyles(page, '.sb_thumb_on')).backgroundColor)).toEqual({ r: 250, g: 250, b: 249, a: 1 })
    expect(parseRgba((await readStyles(page, '.sb_card_thumb')).backgroundColor)).toEqual({ r: 250, g: 250, b: 249, a: 1 })
    await assertOpaqueContrast('.sb_track_on', '.sb_thumb_on')
    await assertOpaqueContrast('.sb_card_track', '.sb_card_thumb')

    // 4. Dark mode + modalAlpha 0 (also confirms non-dialog checked switch stays at stock #353638)
    await renderFixture(page, applierBundleCode, full({ modalAlpha: 0 }), 'dark')
    await assertOpaqueContrast('.sb_track_on', '.sb_thumb_on')
    await assertOpaqueContrast('.sb_card_track', '.sb_card_thumb')
    expect(parseRgba((await readStyles(page, '.outside_thumb_on')).backgroundColor)).toEqual({ r: 53, g: 54, b: 56, a: 1 })
    await assertButtonContrast('.sb_done')
    await assertButtonContrast('.sb_copy')

    // 5. Light mode + custom bright accent (#f5e050) + modalAlpha 0 (resting + :hover on .sb_copy)
    await renderFixture(
      page,
      applierBundleCode,
      full({ modalAlpha: 0, light: { ...DEFAULT_SETTINGS.light, accent: '#f5e050' } }),
      'light',
    )
    expect(parseRgba((await readStyles(page, '.sb_thumb_on')).backgroundColor)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    expect(parseRgba((await readStyles(page, '.sb_card_thumb')).backgroundColor)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    await assertOpaqueContrast('.sb_track_on', '.sb_thumb_on')
    await assertOpaqueContrast('.sb_card_track', '.sb_card_thumb')
    expect(parseRgba((await readStyles(page, '.sb_done')).color)).toEqual({ r: 250, g: 250, b: 249, a: 1 })
    await assertButtonContrast('.sb_done')
    await page.hover('.sb_copy')
    expect(parseRgba((await readStyles(page, '.sb_copy')).color)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    await assertButtonContrast('.sb_copy')

    // 6. Dark mode + custom dark accent (#1a1a2e) + modalAlpha 0 (resting + :hover on .sb_copy)
    await renderFixture(
      page,
      applierBundleCode,
      full({ modalAlpha: 0, dark: { ...DEFAULT_DARK_THEME, accent: '#1a1a2e' } }),
      'dark',
    )
    expect(parseRgba((await readStyles(page, '.sb_thumb_on')).backgroundColor)).toEqual({ r: 250, g: 250, b: 249, a: 1 })
    expect(parseRgba((await readStyles(page, '.sb_card_thumb')).backgroundColor)).toEqual({ r: 250, g: 250, b: 249, a: 1 })
    await assertOpaqueContrast('.sb_track_on', '.sb_thumb_on')
    await assertOpaqueContrast('.sb_card_track', '.sb_card_thumb')
    expect(parseRgba((await readStyles(page, '.sb_done')).color)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    await assertButtonContrast('.sb_done')
    await page.hover('.sb_copy')
    expect(parseRgba((await readStyles(page, '.sb_copy')).color)).toEqual({ r: 250, g: 250, b: 249, a: 1 })
    await assertButtonContrast('.sb_copy')

    // 7. Light mode + dark wallpaper (imageDark) + modalAlpha 0
    await renderFixture(
      page,
      applierBundleCode,
      full({ backgroundImage: 'data:image/webp;base64,AAAA', imageDark: true, modalAlpha: 0 }),
      'light',
    )
    expect(relativeLuminance(toHex(parseRgba((await readStyles(page, '.sb_track_on')).backgroundColor)))).toBeGreaterThan(0.8)
    expect(parseRgba((await readStyles(page, '.sb_thumb_on')).backgroundColor)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    await assertOpaqueContrast('.sb_track_on', '.sb_thumb_on')
    await assertOpaqueContrast('.sb_card_track', '.sb_card_thumb')
    await assertButtonContrast('.sb_done')

    // 8. Late-injected dsh-better-sidebar stylesheet with !important cannot hide thumb or label
    await renderFixture(page, applierBundleCode, full({ modalAlpha: 0 }), 'light')
    await page.addStyleTag({
      content: `
        ._2vuxea_cardOn ._2vuxea_cardSwitchThumb { background: var(--dsw-alias-bg-layer-3) !important; }
        ._2vuxea_switchInput:checked + ._2vuxea_switchTrack ._2vuxea_switchThumb { background: var(--dsw-alias-bg-layer-3) !important; }
        ._2vuxea_done, ._2vuxea_pluginCopyBtn { color: var(--dsw-alias-bg-layer-3) !important; }
      `,
    })
    await assertOpaqueContrast('.sb_track_on', '.sb_thumb_on')
    await assertOpaqueContrast('.sb_card_track', '.sb_card_thumb')
    await assertButtonContrast('.sb_done')
    await assertButtonContrast('.sb_copy')

    // 9. dispose() cleans up gate attribute, variables, and restores stock host styles
    const disposed = await page.evaluate(() => {
      const win = window as unknown as TestWindow
      win.__activeApplier__?.dispose()
      return {
        hasModalAttr: document.documentElement.hasAttribute('data-dsw-translucent-modal'),
        fillInkLight: document.body.style.getPropertyValue('--dsw-appearance-primary-fill-ink-light'),
        hoverInkLight: document.body.style.getPropertyValue('--dsw-appearance-primary-hover-ink-light'),
      }
    })
    expect(disposed).toEqual({
      hasModalAttr: false,
      fillInkLight: '',
      hoverInkLight: '',
    })
    const stockThumb = parseRgba((await readStyles(page, '.sb_thumb_on')).backgroundColor)
    const stockDone = await readStyles(page, '.sb_done')
    expect(stockThumb).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseRgba(stockDone.color)).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseRgba(stockDone.backgroundColor)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
  })

  it('12. enabled: false restores stock computed styles and removes #dsw-appearance-bg/backdrop-filter, and re-enabling restores them', async () => {
    const customSettings = full({
      enabled: true,
      backgroundImage: 'data:image/webp;base64,AAAA',
      backgroundBlur: 12,
      glassBlur: 10,
      surfaceAlpha: 0.5,
      modalAlpha: 0.8,
      dark: { ...DEFAULT_DARK_THEME, accent: '#f5e050', panel: '#182030' },
    })
    await renderFixture(page, applierBundleCode, customSettings, 'dark')

    // 1. Verify custom theme, wallpaper blur, and frosted glass are active
    expect(parseRgba((await readStyles(page, '.global_primary')).backgroundColor)).toEqual({ r: 245, g: 224, b: 80, a: 1 })
    expect((await readStyles(page, '[role="dialog"]')).backdropFilter).toContain('blur(10px)')
    expect((await readStyles(page, '[data-composer-card]', '::before')).backdropFilter).toContain('blur(10px)')
    expect((await readStyles(page, `#${BG_LAYER_ID}`, '::before')).filter).toBe('blur(12px)')

    // 2. Flip enabled -> false: plugin DOM nodes are removed and stock dark host styles return
    await page.evaluate((disabledSettings) => {
      const win = window as unknown as TestWindow
      win.__activeApplier__?.apply(disabledSettings)
    }, { ...customSettings, enabled: false })
    await page.evaluate(() => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()) }))

    const disabledDom = await page.evaluate(
      ({ styleId, bgId, hostOverridesId }) => ({
        hasStyle: document.getElementById(styleId) !== null,
        hasBg: document.getElementById(bgId) !== null,
        hasHostOverrides: document.getElementById(hostOverridesId) !== null,
      }),
      { styleId: STYLE_ID, bgId: BG_LAYER_ID, hostOverridesId: HOST_OVERRIDES_STYLE_ID },
    )
    expect(disabledDom).toEqual({ hasStyle: false, hasBg: false, hasHostOverrides: false })

    const stockPrimary = await readStyles(page, '.global_primary')
    const stockCard = await readStyles(page, '[data-composer-card]')
    const stockCardBefore = await readStyles(page, '[data-composer-card]', '::before')
    const stockSidebarBefore = await readStyles(page, '.shell_sidebarCol', '::before')
    const stockDialog = await readStyles(page, '[role="dialog"]')
    expect(parseRgba(stockPrimary.backgroundColor)).toEqual({ r: 249, g: 250, b: 251, a: 1 })
    expect(parseRgba(stockPrimary.color)).toEqual({ r: 15, g: 17, b: 21, a: 1 })
    expect(parseRgba(stockCard.backgroundColor)).toEqual({ r: 44, g: 44, b: 46, a: 1 })
    expect(stockCardBefore.backdropFilter).toBe('none')
    expect(stockSidebarBefore.backdropFilter).toBe('none')
    expect(stockDialog.backdropFilter).toBe('none')
    expect(parseRgba(stockDialog.backgroundColor)).toEqual({ r: 44, g: 44, b: 46, a: 1 })

    // 3. Flip enabled -> true: custom colors, wallpaper blur, and frosted glass are cleanly restored
    await page.evaluate((reenabledSettings) => {
      const win = window as unknown as TestWindow
      win.__activeApplier__?.apply(reenabledSettings)
    }, customSettings)
    await page.evaluate(() => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()) }))

    const reenabledDom = await page.evaluate(
      ({ styleId, bgId, hostOverridesId }) => ({
        hasStyle: document.getElementById(styleId) !== null,
        hasBg: document.getElementById(bgId) !== null,
        hasHostOverrides: document.getElementById(hostOverridesId) !== null,
      }),
      { styleId: STYLE_ID, bgId: BG_LAYER_ID, hostOverridesId: HOST_OVERRIDES_STYLE_ID },
    )
    expect(reenabledDom).toEqual({ hasStyle: true, hasBg: true, hasHostOverrides: true })
    expect(parseRgba((await readStyles(page, '.global_primary')).backgroundColor)).toEqual({ r: 245, g: 224, b: 80, a: 1 })
    expect((await readStyles(page, '[role="dialog"]')).backdropFilter).toContain('blur(10px)')
    expect((await readStyles(page, '[data-composer-card]', '::before')).backdropFilter).toContain('blur(10px)')
    expect((await readStyles(page, `#${BG_LAYER_ID}`, '::before')).filter).toBe('blur(12px)')
  })

  it('13. lowPowerMode: "on" sets backdrop-filter: none and filter: blur(0px) while preserving custom panel colors and opacity', async () => {
    await renderFixture(
      page,
      applierBundleCode,
      full({
        lowPowerMode: 'on',
        backgroundImage: 'data:image/webp;base64,AAAA',
        backgroundOpacity: 0.65,
        backgroundBlur: 16,
        glassBlur: 14,
        surfaceAlpha: 0.5,
        modalAlpha: 0.75,
        dark: { ...DEFAULT_DARK_THEME, panel: '#182030', accent: '#f5e050' },
      }),
      'dark',
    )

    const sidebarBefore = await readStyles(page, '.shell_sidebarCol', '::before')
    const composerBefore = await readStyles(page, '[data-composer-card]', '::before')
    const modal = await readStyles(page, '[role="dialog"]')
    const bgBefore = await readStyles(page, `#${BG_LAYER_ID}`, '::before')
    const primary = await readStyles(page, '.global_primary')
    const bubble = await readStyles(page, '.chat_bubble')

    expect(sidebarBefore.backdropFilter).toBe('none')
    expect(composerBefore.backdropFilter).toBe('none')
    expect(modal.backdropFilter).toBe('none')
    expect(bgBefore.filter).toBe('blur(0px)')
    expect(bgBefore.opacity).toBe('0.65')
    expect(parseRgba(primary.backgroundColor)).toEqual({ r: 245, g: 224, b: 80, a: 1 })
    expect(parseRgba(bubble.backgroundColor)).toEqual({ r: 24, g: 32, b: 48, a: 0.5 })
    const modalBg = parseRgba(modal.backgroundColor)
    expect(modalBg.a).toBe(0.75)
    expect(modalBg.b).toBeGreaterThan(modalBg.r)
  })

  it('14. --dsw-appearance-brand-on-ink preserves >= 4.5 contrast over --dsw-alias-brand-primary when text is customized without accent', async () => {
    const assertBrandOnInkContrast = async (containerSelector: string): Promise<void> => {
      const { fgCss, bgCss } = await page.evaluate((sel) => {
        const container = document.querySelector(sel)
        if (!container) throw new Error(`Missing container: ${sel}`)
        const probe = document.createElement('span')
        probe.style.color =
          'var(--dsw-appearance-brand-on-ink, var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-layer-1)))'
        probe.style.backgroundColor = 'var(--dsw-alias-brand-primary)'
        container.append(probe)
        try {
          const cs = window.getComputedStyle(probe)
          return { fgCss: cs.color, bgCss: cs.backgroundColor }
        } finally {
          probe.remove()
        }
      }, containerSelector)
      const fg = parseRgba(fgCss)
      const bg = parseRgba(bgCss)
      expect(fg.a).toBe(1)
      expect(bg.a).toBe(1)
      expect(contrastRatio(toHex(fg), toHex(bg))).toBeGreaterThanOrEqual(4.5)
    }

    await renderFixture(
      page,
      applierBundleCode,
      full({ light: { ...DEFAULT_SETTINGS.light, text: '#f5f5f5' } }),
      'light',
    )
    await assertBrandOnInkContrast('body')
    await assertBrandOnInkContrast('[role="dialog"]')

    await renderFixture(
      page,
      applierBundleCode,
      full({ dark: { ...DEFAULT_DARK_THEME, text: '#111827' } }),
      'dark',
    )
    await assertBrandOnInkContrast('body')
    await assertBrandOnInkContrast('[role="dialog"]')
  })

  it('15. applies background fit, focal position to image/video, and mode-independent bidirectional scrim in Chromium', async () => {
    // 1. Light mode: contain + 50% 0% position + negative scrim (-0.5 -> dark veil)
    await renderFixture(
      page,
      applierBundleCode,
      full({
        backgroundImage: 'data:image/webp;base64,AAAA',
        backgroundFit: 'contain',
        backgroundPositionX: 50,
        backgroundPositionY: 0,
        scrim: -0.5,
      }),
      'light',
    )

    const bgBefore = await readStyles(page, `#${BG_LAYER_ID}`, '::before')
    const bgAfterLight = await readStyles(page, `#${BG_LAYER_ID}`, '::after')
    expect(bgBefore.backgroundSize).toBe('contain')
    expect(bgBefore.backgroundPosition).toBe('50% 0%')
    expect(parseRgba(bgAfterLight.backgroundColor)).toEqual({ r: 8, g: 10, b: 18, a: 0.5 })

    const containRect = await page.evaluate((bgId) => {
      const layer = document.getElementById(bgId)
      if (!layer) throw new Error('Missing bg layer')
      const r = layer.getBoundingClientRect()
      return { left: r.left, top: r.top, width: r.width, height: r.height, iw: window.innerWidth, ih: window.innerHeight }
    }, BG_LAYER_ID)
    expect(containRect.left).toBe(0)
    expect(containRect.top).toBe(0)
    expect(containRect.width).toBe(containRect.iw)
    expect(containRect.height).toBe(containRect.ih)

    // Video element inside #dsw-appearance-bg[data-video] inherits object-fit & object-position
    await page.evaluate((bgId) => {
      const layer = document.getElementById(bgId)
      if (!layer) throw new Error('Missing bg layer')
      const video = document.createElement('video')
      layer.append(video)
      layer.setAttribute('data-video', '')
    }, BG_LAYER_ID)
    const videoStyles = await readStyles(page, `#${BG_LAYER_ID} video`)
    expect(videoStyles.objectFit).toBe('contain')
    expect(videoStyles.objectPosition).toBe('50% 0%')

    // 2. Dark mode: cover (default) keeps -48px bleed + positive scrim (+0.5 -> white veil)
    await renderFixture(
      page,
      applierBundleCode,
      full({
        backgroundImage: 'data:image/webp;base64,AAAA',
        backgroundFit: 'cover',
        scrim: 0.5,
      }),
      'dark',
    )
    const bgAfterDark = await readStyles(page, `#${BG_LAYER_ID}`, '::after')
    expect(parseRgba(bgAfterDark.backgroundColor)).toEqual({ r: 255, g: 255, b: 255, a: 0.5 })
    const coverRect = await page.evaluate((bgId) => {
      const layer = document.getElementById(bgId)
      if (!layer) throw new Error('Missing bg layer')
      const r = layer.getBoundingClientRect()
      return { left: r.left, top: r.top }
    }, BG_LAYER_ID)
    expect(coverRect).toEqual({ left: -48, top: -48 })
  })

  it('16. cuts the scrolled transcript at the composer-seat top without hiding the wallpaper or breaking glass ancestors', async () => {
    await renderFixture(
      page,
      applierBundleCode,
      full({ surfaceAlpha: 0.5, glassBlur: 12 }),
      'light',
      CUTOFF_FIXTURE_HTML,
    )
    await waitForFrames(page)

    const readCutoff = async () => page.evaluate(() => {
      const row = (index: number) => document.querySelector<HTMLElement>(`[data-row="${index}"]`)
      const bubble = document.querySelector<HTMLElement>('[data-test-bubble]')
      const seat = document.querySelector<HTMLElement>('[data-composer-seat]')
      const dock = document.querySelector<HTMLElement>('[data-composer-dock]')
      if (!bubble || !seat || !dock) throw new Error('Missing cutoff fixture node')
      return {
        row4: getComputedStyle(row(4)!).maskImage,
        row5: getComputedStyle(row(5)!).maskImage,
        row6: getComputedStyle(row(6)!).maskImage,
        row7: getComputedStyle(row(7)!).maskImage,
        bubble: getComputedStyle(bubble).maskImage,
        bubbleBackdrop: getComputedStyle(bubble).backdropFilter,
        seatBackground: getComputedStyle(seat).backgroundColor,
        dockBackground: getComputedStyle(dock).backgroundColor,
      }
    })

    // At scrollTop 0 the 100px seat starts at y=300: row 4 ends above it,
    // row 5 straddles the fade band, and rows 6+ are hidden. Row 5 wraps a
    // glass bubble, so the mask must land on the bubble itself (not its
    // ancestor, which would create a Backdrop Root around the bubble).
    let cutoff = await readCutoff()
    expect(cutoff.row4).toBe('none')
    expect(cutoff.row5).toBe('none')
    expect(cutoff.row6).toContain('linear-gradient')
    // Row 7 starts below the scrollport (clipped by the scroller), so it needs
    // no mask until it scrolls into view.
    expect(cutoff.row7).toBe('none')
    expect(cutoff.bubble).toContain('linear-gradient')
    expect(cutoff.bubbleBackdrop).not.toBe('none')
    expect(cutoff.seatBackground).toBe('rgba(0, 0, 0, 0)')
    expect(cutoff.dockBackground).toBe('rgba(0, 0, 0, 0)')

    // At the bottom no transcript is behind the seat; every mask is returned
    // to the host and the wallpaper shows through the seat unchanged.
    await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-conversation-scroll]')
      if (!scroller) throw new Error('Missing scroller')
      scroller.scrollTop = scroller.scrollHeight
    })
    await page.waitForTimeout(50)
    await waitForFrames(page)
    cutoff = await readCutoff()
    expect(cutoff.row5).toBe('none')
    expect(cutoff.row7).toBe('none')
    expect(cutoff.bubble).toBe('none')

    // Scrolling back up re-applies the cutoff.
    await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-conversation-scroll]')
      if (!scroller) throw new Error('Missing scroller')
      scroller.scrollTop = 0
    })
    await page.waitForTimeout(50)
    await waitForFrames(page)
    cutoff = await readCutoff()
    expect(cutoff.row5).toBe('none')
    expect(cutoff.bubble).toContain('linear-gradient')

    // The plugin master switch retracts the cutoff as well.
    await page.evaluate(() => {
      const win = window as unknown as TestWindow
      const settings = win.__activeSettings__
      if (!settings) throw new Error('Missing active settings')
      win.__activeApplier__?.apply({ ...settings, enabled: false })
    })
    await waitForFrames(page)
    cutoff = await readCutoff()
    expect(cutoff.row5).toBe('none')
    expect(cutoff.bubble).toBe('none')

    // Wallpaper media takes the same path: the host token is transparent
    // rather than translucent, the seat stays unfilled, and the cutoff arms.
    await renderFixture(
      page,
      applierBundleCode,
      full({ backgroundImage: 'data:image/webp;base64,AAAA', glassBlur: 12 }),
      'light',
      CUTOFF_FIXTURE_HTML,
    )
    await waitForFrames(page)
    cutoff = await readCutoff()
    expect(cutoff.row5).toBe('none')
    expect(cutoff.bubble).toContain('linear-gradient')
    expect(cutoff.seatBackground).toBe('rgba(0, 0, 0, 0)')
    expect(cutoff.dockBackground).toBe('rgba(0, 0, 0, 0)')

    // Dark mode at 0% surface opacity uses the same mask geometry and still
    // leaves the seat unfilled.
    await renderFixture(
      page,
      applierBundleCode,
      full({ surfaceAlpha: 0, glassBlur: 5 }),
      'dark',
      CUTOFF_FIXTURE_HTML,
    )
    await waitForFrames(page)
    cutoff = await readCutoff()
    expect(cutoff.bubble).toContain('linear-gradient')
    expect(cutoff.seatBackground).toBe('rgba(0, 0, 0, 0)')

    // Stock opaque mode keeps the host's own mask and adds no inline masks.
    await renderFixture(page, applierBundleCode, full(), 'light', CUTOFF_FIXTURE_HTML)
    await waitForFrames(page)
    cutoff = await readCutoff()
    expect(cutoff.bubble).toBe('none')
    expect(cutoff.row5).toBe('none')
  })

})
