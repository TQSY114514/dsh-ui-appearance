// @vitest-environment jsdom
/** Composer-seat transcript cutoff: geometry, target discovery, and mask lifecycle. */
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type AppearanceSettings } from '../src/appearance-settings.ts'
import { AppearanceApplier, STYLE_ID, BG_LAYER_ID } from '../src/client/applier.ts'
import {
  CUTOFF_FULLY_HIDDEN_MASK,
  createComposerCutoff,
  cutoffFadePx,
  cutoffMask,
  findCutoffTargets,
} from '../src/client/composer-cutoff.ts'

const full = (partial: Partial<AppearanceSettings> = {}): AppearanceSettings => ({ ...DEFAULT_SETTINGS, ...partial })

afterEach(() => {
  document.body.innerHTML = ''
  document.head.querySelectorAll(`#${STYLE_ID}`).forEach(node => { node.remove() })
  document.body.querySelectorAll(`#${BG_LAYER_ID}`).forEach(node => { node.remove() })
})

function mockRect(el: Element, top: number, height: number, width = 800): void {
  const rect = {
    top,
    bottom: top + height,
    height,
    width,
    left: 0,
    right: width,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
  el.getBoundingClientRect = () => rect
}

function maskOf(el: Element): string {
  return (el as HTMLElement).style.getPropertyValue('mask-image')
}

function buildConversation(): {
  content: HTMLElement
  scroller: HTMLElement
  flow: HTMLElement
  seat: HTMLElement
  above: HTMLElement
  textRow: HTMLElement
  rowWithCode: HTMLElement
  rowText: HTMLElement
  code: HTMLElement
  hiddenRow: HTMLElement
  bubble: HTMLElement
} {
  document.body.innerHTML = `
    <div id="content" data-conversation-content data-content-phase="active">
      <div id="scroller" data-conversation-scroll>
        <div id="flow" data-chat-flow>
          <div id="above">above</div>
          <div id="textRow">plain text row</div>
          <div id="rowWithCode"><span id="rowText">intro</span><div id="code" data-code-block>code</div></div>
          <div id="hiddenRow">hidden row</div>
          <div id="bubble" class="x_bubble">bubble</div>
        </div>
        <div id="seat" data-composer-seat>seat</div>
      </div>
    </div>`
  const $ = (id: string) => document.getElementById(id) as HTMLElement
  const nodes = {
    content: $('content'),
    scroller: $('scroller'),
    flow: $('flow'),
    seat: $('seat'),
    above: $('above'),
    textRow: $('textRow'),
    rowWithCode: $('rowWithCode'),
    rowText: $('rowText'),
    code: $('code'),
    hiddenRow: $('hiddenRow'),
    bubble: $('bubble'),
  }
  mockRect(nodes.scroller, 0, 600)
  mockRect(nodes.seat, 500, 100)
  mockRect(nodes.flow, 100, 600, 700)
  mockRect(nodes.above, 100, 40, 700)
  mockRect(nodes.textRow, 490, 40, 700)
  mockRect(nodes.rowWithCode, 440, 100, 700)
  mockRect(nodes.rowText, 460, 30, 700)
  mockRect(nodes.code, 500, 40, 700)
  mockRect(nodes.hiddenRow, 560, 50, 700)
  mockRect(nodes.bubble, 570, 40, 700)
  return nodes
}

describe('composer transcript cutoff', () => {
  it('computes a short fade band and local gradient masks', () => {
    expect(cutoffFadePx(0)).toBe(0)
    expect(cutoffFadePx(10)).toBe(8)
    expect(cutoffFadePx(20)).toBe(11)
    expect(cutoffFadePx(200)).toBe(24)

    expect(cutoffMask({ top: 100, bottom: 200 }, 500, 524)).toBeNull()
    expect(cutoffMask({ top: 560, bottom: 620 }, 500, 524)).toBe(CUTOFF_FULLY_HIDDEN_MASK)
    expect(cutoffMask({ top: 480, bottom: 560 }, 500, 524))
      .toBe('linear-gradient(to bottom, rgb(0, 0, 0) 20px, rgba(0, 0, 0, 0) 44px)')
    expect(cutoffMask({ top: 510, bottom: 560 }, 500, 524))
      .toBe('linear-gradient(to bottom, rgba(0, 0, 0, 0.583) 0px, rgba(0, 0, 0, 0) 14px)')
  })

  it('finds only active conversation scrollports with separate flow and seat nodes', () => {
    const nodes = buildConversation()
    expect(findCutoffTargets(document)).toHaveLength(1)

    nodes.content.setAttribute('data-content-phase', 'hero')
    expect(findCutoffTargets(document)).toHaveLength(0)
    nodes.content.setAttribute('data-content-phase', 'settling')
    expect(findCutoffTargets(document)).toHaveLength(0)
    nodes.content.removeAttribute('data-content-phase')
    expect(findCutoffTargets(document)).toHaveLength(1)

    nodes.flow.append(nodes.seat)
    expect(findCutoffTargets(document)).toHaveLength(0)
  })

  it('masks leaf paint elements instead of ancestors of glass surfaces, then restores at the bottom', () => {
    const nodes = buildConversation()
    const handle = createComposerCutoff(document)
    try {
      handle.setActive(true)
      handle.syncNow()

      expect(maskOf(nodes.flow)).toBe('')
      expect(maskOf(nodes.above)).toBe('')
      expect(maskOf(nodes.rowWithCode)).toBe('')
      expect(maskOf(nodes.rowText)).toBe('')
      expect(maskOf(nodes.textRow)).toContain('linear-gradient')
      expect(maskOf(nodes.textRow)).toContain('10px')
      expect(maskOf(nodes.code)).toContain('linear-gradient')
      expect(maskOf(nodes.hiddenRow)).toContain('rgba(0, 0, 0, 0)')
      expect(maskOf(nodes.bubble)).toContain('rgba(0, 0, 0, 0)')
      expect(maskOf(nodes.seat)).toBe('')

      // Scrolled to the bottom: no transcript is behind the seat; all inline
      // masks must be returned to the host's original (empty) values.
      mockRect(nodes.flow, 100, 350, 700)
      handle.syncNow()
      for (const el of [nodes.textRow, nodes.code, nodes.hiddenRow, nodes.bubble, nodes.rowWithCode]) {
        expect(maskOf(el)).toBe('')
      }

      // Re-arming after a scroll up masks again; disabling restores everything.
      mockRect(nodes.flow, 100, 600, 700)
      handle.syncNow()
      expect(maskOf(nodes.textRow)).not.toBe('')
      handle.setActive(false)
      expect(maskOf(nodes.textRow)).toBe('')
      expect(maskOf(nodes.code)).toBe('')
    } finally {
      handle.dispose()
    }
  })

  it('is armed by translucent surfaces and restored when the plugin settings turn back to opaque', async () => {
    const nodes = buildConversation()
    const remove = () => {}
    const ctx = { theme: { overrideTokens: () => remove } } as unknown as ConstructorParameters<typeof AppearanceApplier>[0]
    const applier = new AppearanceApplier(ctx)
    try {
      applier.apply(full({ surfaceAlpha: 0.5 }))
      await new Promise(resolve => { setTimeout(resolve, 30) })
      expect(document.documentElement.hasAttribute('data-dsw-translucent-surface')).toBe(true)
      expect(maskOf(nodes.textRow)).not.toBe('')

      applier.apply(full({ surfaceAlpha: 1 }))
      expect(document.documentElement.hasAttribute('data-dsw-translucent-surface')).toBe(false)
      expect(maskOf(nodes.textRow)).toBe('')
      expect(maskOf(nodes.code)).toBe('')

      applier.apply(full({ backgroundImage: 'data:image/png;base64,AAAA' }))
      await new Promise(resolve => { setTimeout(resolve, 30) })
      expect(document.documentElement.hasAttribute('data-dsw-has-bg')).toBe(true)
      expect(maskOf(nodes.textRow)).not.toBe('')
      expect(maskOf(nodes.code)).not.toBe('')

      applier.apply(full())
      expect(maskOf(nodes.textRow)).toBe('')
      expect(maskOf(nodes.code)).toBe('')
    } finally {
      applier.dispose()
    }
  })
})
