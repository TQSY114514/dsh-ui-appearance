/**
 * Keep the scrolled transcript out of the sticky composer seat without
 * painting an opaque footer over the wallpaper.
 *
 * DSH masks the seat with a gradient from transparent to
 * `--dsw-alias-bg-base`. When this plugin turns that token transparent
 * (wallpaper/video) or translucent (`surfaceAlpha < 1`), the mask disappears
 * and chat text shows through the seat and its statistics dock. Masking the
 * chat flow itself would create a Backdrop Root for every glass bubble/code
 * block underneath it, so this runtime masks only the smallest paint pieces
 * intersecting the cutoff band; elements with backdrop-filter descendants are
 * descended into instead of masked as a whole.
 */
import { HOST_SELECTORS } from './host-selectors.ts'

/** A mask that hides an element completely (same representation as the fade end). */
export const CUTOFF_FULLY_HIDDEN_MASK =
  'linear-gradient(rgba(0, 0, 0, 0) 0px, rgba(0, 0, 0, 0) 100%)'

const MAX_FADE_PX = 24
const MIN_FADE_PX = 8
const ANCHOR_SELECTOR =
  ':is([data-conversation-scroll], [data-conversation-content], [data-composer-seat], [data-chat-flow])'

export interface CutoffBox {
  top: number
  bottom: number
  width: number
  height: number
}

interface CutoffTarget {
  scroller: HTMLElement
  flow: HTMLElement
  seat: HTMLElement
}

interface MarkRecord {
  beforeMask: string
  beforeMaskPriority: string
  beforeWebkit: string
  beforeWebkitPriority: string
  writtenMask: string
  writtenWebkit: string
  desired: string
}

interface WalkContext {
  seat: HTMLElement
  fadeStart: number
  fadeEnd: number
  limitBottom: number
  seen: Set<Element>
}

export interface ComposerCutoffHandle {
  /** Arm the cutoff (background media or translucent surfaces) or restore stock. */
  setActive(active: boolean): void
  /** Recompute synchronously; mostly useful for tests and after layout changes. */
  syncNow(): void
  dispose(): void
}

/**
 * Height of the fade band at the seat's top edge. Keeps the band inside the
 * host's 36px seat mask and scales down on short composer seats.
 * @param seatHeight - measured composer-seat height in CSS pixels.
 * @returns fade band height in CSS pixels, or 0 when the seat is not measurable.
 */
export function cutoffFadePx(seatHeight: number): number {
  if (!Number.isFinite(seatHeight) || seatHeight <= 0) return 0
  return Math.min(MAX_FADE_PX, Math.max(MIN_FADE_PX, Math.floor(seatHeight * 0.55)))
}

/**
 * Compute the mask for an element intersecting the cutoff band.
 * @param rect - element border box in viewport coordinates.
 * @param fadeStart - viewport y where the transcript starts fading.
 * @param fadeEnd - viewport y where the transcript is fully hidden.
 * @returns a CSS mask-image value, or null when the element is entirely above the band.
 */
export function cutoffMask(
  rect: Pick<CutoffBox, 'top' | 'bottom'>,
  fadeStart: number,
  fadeEnd: number,
): string | null {
  if (rect.bottom <= fadeStart + 0.5) return null
  if (rect.top >= fadeEnd - 0.5) return CUTOFF_FULLY_HIDDEN_MASK
  const span = Math.max(1, fadeEnd - fadeStart)
  if (rect.top >= fadeStart) {
    const alpha = round3(Math.max(0, Math.min(1, 1 - (rect.top - fadeStart) / span)))
    if (alpha <= 0.005) return CUTOFF_FULLY_HIDDEN_MASK
    const endLocal = round1(Math.max(0.5, fadeEnd - rect.top))
    return `linear-gradient(to bottom, rgba(0, 0, 0, ${alpha}) 0px, rgba(0, 0, 0, 0) ${endLocal}px)`
  }
  const startLocal = round1(fadeStart - rect.top)
  const endLocal = round1(Math.max(startLocal + 0.5, fadeEnd - rect.top))
  return `linear-gradient(to bottom, rgb(0, 0, 0) ${startLocal}px, rgba(0, 0, 0, 0) ${endLocal}px)`
}

/**
 * Find conversation scrollports whose chat flow currently needs cutting.
 * Hero and settling phases have no scrolled transcript behind the composer.
 * @param doc - document to query.
 * @returns visible (not phase-excluded) flow / seat / scroller triples.
 */
export function findCutoffTargets(doc: Document): CutoffTarget[] {
  const targets: CutoffTarget[] = []
  for (const scroller of Array.from(doc.querySelectorAll<HTMLElement>(HOST_SELECTORS.conversationScroll))) {
    const content = scroller.closest<HTMLElement>(HOST_SELECTORS.conversationContent)
    const phase = content?.getAttribute('data-content-phase')
    if (phase === 'hero' || phase === 'settling') continue
    const seat = scroller.querySelector<HTMLElement>(HOST_SELECTORS.composerSeat)
    const flow = scroller.querySelector<HTMLElement>(HOST_SELECTORS.chatFlow)
    if (!seat || !flow) continue
    if (flow.contains(seat) || seat.contains(flow)) continue
    targets.push({ scroller, flow, seat })
  }
  return targets
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function hasDirectText(el: Element): boolean {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3 && (node.textContent ?? '').trim() !== '') return true
  }
  return false
}

function hasOwnPaint(cs: CSSStyleDeclaration | null): boolean {
  if (!cs) return false
  if (cs.backgroundImage && cs.backgroundImage !== 'none') return true
  if (cs.backgroundColor && cs.backgroundColor !== 'transparent' && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') return true
  const backdrop = cs.backdropFilter
    || (cs as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter
  if (backdrop && backdrop !== 'none') return true
  if (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0) return true
  if (cs.borderRightStyle !== 'none' && parseFloat(cs.borderRightWidth) > 0) return true
  if (cs.borderBottomStyle !== 'none' && parseFloat(cs.borderBottomWidth) > 0) return true
  if (cs.borderLeftStyle !== 'none' && parseFloat(cs.borderLeftWidth) > 0) return true
  return false
}

function matchesGlass(el: Element): boolean {
  try {
    return el.matches(HOST_SELECTORS.glassSurfaces)
  } catch {
    return false
  }
}

function hasGlassDescendant(el: Element): boolean {
  try {
    return el.querySelector(HOST_SELECTORS.glassSurfaces) !== null
  } catch {
    return false
  }
}

/**
 * Create the transcript cutoff runtime for one document.
 * @param doc - document whose conversation views should be watched.
 * @returns a handle that can arm, sync, and dispose the runtime.
 */
export function createComposerCutoff(doc: Document): ComposerCutoffHandle {
  const win = doc.defaultView
  let active = false
  let disposed = false
  let frame: number | null = null
  let resizeObserver: ResizeObserver | null = null
  let bodyObserver: MutationObserver | null = null
  const marks = new WeakMap<Element, MarkRecord>()
  const marked = new Set<Element>()
  const observed = new Set<Element>()
  const flowObservers = new Map<Element, MutationObserver>()

  const requestFrame = (callback: () => void): number => {
    if (win && typeof win.requestAnimationFrame === 'function') return win.requestAnimationFrame(callback)
    return (win ? win.setTimeout(callback, 16) : setTimeout(callback, 16)) as number
  }

  const cancelFrame = (id: number): void => {
    if (win && typeof win.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(id)
      return
    }
    if (win) win.clearTimeout(id)
    else clearTimeout(id)
  }

  const schedule = (): void => {
    if (!active || disposed || frame !== null) return
    frame = requestFrame(() => {
      frame = null
      if (active && !disposed) syncNow()
    })
  }

  const restoreMark = (el: Element): void => {
    const record = marks.get(el)
    if (!record) {
      marked.delete(el)
      return
    }
    const style = (el as Element & { style?: CSSStyleDeclaration }).style
    try {
      if (style) {
        if (style.getPropertyValue('mask-image') === record.writtenMask) {
          if (record.beforeMask) style.setProperty('mask-image', record.beforeMask, record.beforeMaskPriority)
          else style.removeProperty('mask-image')
        }
        if (style.getPropertyValue('-webkit-mask-image') === record.writtenWebkit) {
          if (record.beforeWebkit) style.setProperty('-webkit-mask-image', record.beforeWebkit, record.beforeWebkitPriority)
          else style.removeProperty('-webkit-mask-image')
        }
      }
    } catch {
      /* A detached or exotic element cannot be restored; nothing else to do. */
    }
    marks.delete(el)
    marked.delete(el)
  }

  const restoreAll = (): void => {
    for (const el of Array.from(marked)) restoreMark(el)
  }

  const writeMark = (el: Element, mask: string, seen: Set<Element>): void => {
    const style = (el as Element & { style?: CSSStyleDeclaration }).style
    if (!style || typeof style.setProperty !== 'function') return
    let record = marks.get(el)
    if (!record) {
      record = {
        beforeMask: style.getPropertyValue('mask-image'),
        beforeMaskPriority: style.getPropertyPriority('mask-image'),
        beforeWebkit: style.getPropertyValue('-webkit-mask-image'),
        beforeWebkitPriority: style.getPropertyPriority('-webkit-mask-image'),
        writtenMask: '',
        writtenWebkit: '',
        desired: '',
      }
      marks.set(el, record)
    }
    try {
      const current = style.getPropertyValue('mask-image')
      if (record.desired !== mask || current !== record.writtenMask) {
        style.setProperty('-webkit-mask-image', mask)
        style.setProperty('mask-image', mask)
        record.writtenMask = style.getPropertyValue('mask-image') || mask
        record.writtenWebkit = style.getPropertyValue('-webkit-mask-image') || mask
        record.desired = mask
      }
    } catch {
      return
    }
    marked.add(el)
    seen.add(el)
  }

  const walkChildren = (parent: Element, ctx: WalkContext): void => {
    const children = parent.children
    if (children.length > 24) {
      let lo = 0
      let hi = children.length
      let ordered = true
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        const rect = children[mid].getBoundingClientRect()
        if (!(rect.height > 0.5)) {
          ordered = false
          break
        }
        if (rect.bottom <= ctx.fadeStart + 0.5) lo = mid + 1
        else hi = mid
      }
      if (ordered) {
        let afterViewport = 0
        for (let index = lo; index < children.length; index += 1) {
          const child = children[index]
          const rect = child.getBoundingClientRect()
          if (rect.height > 0.5 && rect.top >= ctx.limitBottom) {
            afterViewport += 1
            if (afterViewport >= 2) break
            continue
          }
          afterViewport = 0
          walk(child, ctx)
        }
        return
      }
    }
    for (const child of Array.from(children)) walk(child, ctx)
  }

  const walk = (el: Element, ctx: WalkContext): void => {
    if (el === ctx.seat || el.contains(ctx.seat) || ctx.seat.contains(el)) return
    let rect: DOMRect
    try {
      rect = el.getBoundingClientRect()
    } catch {
      return
    }
    if (rect.height > 0.5) {
      if (rect.bottom <= ctx.fadeStart + 0.5) return
      if (rect.top >= ctx.limitBottom) return
    }
    let cs: CSSStyleDeclaration | null = null
    try {
      cs = win ? win.getComputedStyle(el) : getComputedStyle(el)
    } catch {
      cs = null
    }
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return
    if (cs && cs.display === 'contents') {
      walkChildren(el, ctx)
      return
    }
    if (!(rect.width > 0.5 && rect.height > 0.5)) return
    const mask = cutoffMask(rect, ctx.fadeStart, ctx.fadeEnd)
    if (mask === null) return
    if (rect.top >= ctx.fadeEnd - 0.5) {
      writeMark(el, mask, ctx.seen)
      return
    }
    // A mask on an ancestor forms a Backdrop Root; descend through
    // containers that hold glass surfaces until the paint pieces (or the
    // glass surface itself) are reached.
    const descend = !matchesGlass(el)
      && !hasDirectText(el)
      && !hasOwnPaint(cs)
      && el.children.length > 0
      && hasGlassDescendant(el)
    if (descend) {
      walkChildren(el, ctx)
      return
    }
    writeMark(el, mask, ctx.seen)
  }

  function observeTarget(target: CutoffTarget): void {
    if (resizeObserver) {
      for (const el of [target.scroller, target.flow, target.seat]) {
        if (observed.has(el)) continue
        try {
          resizeObserver.observe(el)
          observed.add(el)
        } catch {
          /* observe() can reject detached nodes in tests */
        }
      }
    }
    if (typeof MutationObserver === 'function' && !flowObservers.has(target.flow)) {
      const observer = new MutationObserver(() => schedule())
      try {
        observer.observe(target.flow, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['hidden', 'style', 'class'],
        })
      } catch {
        /* ignore */
      }
      flowObservers.set(target.flow, observer)
    }
  }

  function syncNow(): void {
    if (!active || disposed) return
    const targets = findCutoffTargets(doc)
    const seen = new Set<Element>()
    for (const target of targets) {
      observeTarget(target)
      const scrollerRect = target.scroller.getBoundingClientRect()
      const seatRect = target.seat.getBoundingClientRect()
      const flowRect = target.flow.getBoundingClientRect()
      if (!(scrollerRect.width > 1 && scrollerRect.height > 1
        && seatRect.width > 1 && seatRect.height > 1
        && flowRect.width > 1 && flowRect.height > 1)) continue
      const fadePx = cutoffFadePx(seatRect.height)
      if (fadePx <= 0) continue
      const fadeStart = seatRect.top
      if (flowRect.bottom <= fadeStart + 0.5) continue
      const fadeEnd = fadeStart + fadePx
      const limitBottom = Math.max(scrollerRect.bottom, seatRect.bottom) + 1
      walk(target.flow, { seat: target.seat, fadeStart, fadeEnd, limitBottom, seen })
    }
    for (const el of Array.from(observed)) {
      if (!el.isConnected) {
        try {
          resizeObserver?.unobserve(el)
        } catch {
          /* ignore */
        }
        observed.delete(el)
      }
    }
    for (const [el, observer] of Array.from(flowObservers)) {
      if (!el.isConnected) {
        try {
          observer.disconnect()
        } catch {
          /* ignore */
        }
        flowObservers.delete(el)
      }
    }
    for (const el of Array.from(marked)) {
      if (!seen.has(el)) restoreMark(el)
    }
    // Our own inline mask writes must not keep scheduling another frame.
    for (const observer of flowObservers.values()) {
      try {
        observer.takeRecords()
      } catch {
        /* ignore */
      }
    }
    try {
      bodyObserver?.takeRecords()
    } catch {
      /* ignore */
    }
  }

  const onScroll = (event: Event): void => {
    if (!active) return
    const target = event.target
    if (!(target instanceof Element)) return
    if (target.closest(HOST_SELECTORS.composerSeat)) return
    if (target.matches(HOST_SELECTORS.conversationScroll) || target.closest(HOST_SELECTORS.conversationScroll)) {
      schedule()
    }
  }

  const onResize = (): void => {
    schedule()
  }

  const install = (): void => {
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => schedule())
    }
    if (typeof MutationObserver === 'function' && doc.body) {
      bodyObserver = new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === 'attributes') {
            schedule()
            return
          }
          for (const node of [...record.addedNodes, ...record.removedNodes]) {
            if (node.nodeType !== 1) continue
            const el = node as Element
            if (el.matches(ANCHOR_SELECTOR) || el.querySelector(ANCHOR_SELECTOR)) {
              schedule()
              return
            }
          }
        }
      })
      try {
        bodyObserver.observe(doc.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-content-phase'],
        })
      } catch {
        /* ignore */
      }
    }
    if (win) {
      win.addEventListener('scroll', onScroll, { capture: true, passive: true })
      win.addEventListener('resize', onResize, { passive: true })
    }
  }

  const uninstall = (): void => {
    if (frame !== null) {
      cancelFrame(frame)
      frame = null
    }
    if (win) {
      win.removeEventListener('scroll', onScroll, true)
      win.removeEventListener('resize', onResize)
    }
    try {
      resizeObserver?.disconnect()
    } catch {
      /* ignore */
    }
    resizeObserver = null
    observed.clear()
    for (const observer of flowObservers.values()) {
      try {
        observer.disconnect()
      } catch {
        /* ignore */
      }
    }
    flowObservers.clear()
    try {
      bodyObserver?.disconnect()
    } catch {
      /* ignore */
    }
    bodyObserver = null
    restoreAll()
  }

  return {
    setActive(next: boolean): void {
      if (disposed) return
      if (next === active) {
        if (next) schedule()
        return
      }
      active = next
      if (active) {
        install()
        schedule()
      } else {
        uninstall()
      }
    },
    syncNow,
    dispose(): void {
      if (disposed) return
      disposed = true
      if (active) {
        active = false
        uninstall()
      } else {
        restoreAll()
      }
    },
  }
}
