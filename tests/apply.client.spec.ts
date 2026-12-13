// @vitest-environment jsdom
/** Plugin write path: localStorage persistence, publish fan-out, cross-tab sync. */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type AppearanceSettings } from '../src/appearance-settings.ts'
import { apply, STORAGE_KEY } from '../src/client/index.ts'
import { createAppearanceRowStore } from '../src/client/settings-store.ts'
import * as videoStore from '../src/client/video-store.ts'
import type { AppearanceCustomizerInjected } from '../src/client/AppearanceCustomizerRow.tsx'

/** Minimal cordis client context: runs effects synchronously, captures the section registration. */
function fakeCtx(overrides?: {
  bind?: (ns: string) => (key: string) => string
  inject?: (name: string, factory: () => unknown) => unknown
  register?: (options: Record<string, unknown>, component: unknown) => unknown
}) {
  let injectName: string | undefined
  let registerOptions: Record<string, unknown> | undefined
  const overrideTokens = vi.fn(() => vi.fn())
  const ctx = {
    effect: (fn: () => void) => { fn() },
    locale: {
      register: () => () => {},
      ...(overrides?.bind !== undefined ? { bind: overrides.bind } : {}),
    },
    slots: {
      inject: (name: string, factory: () => unknown) => {
        injectName = name
        if (overrides?.inject) return overrides.inject(name, factory)
        return factory()
      },
      register: (options: Record<string, unknown>, component: unknown) => {
        registerOptions = options
        if (overrides?.register) return overrides.register(options, component)
        return undefined
      },
    },
    theme: { overrideTokens },
  }
  return {
    ctx: ctx as unknown as Parameters<typeof apply>[0],
    injectName: () => injectName,
    registerOptions: () => registerOptions,
    overrideTokens,
  }
}

function mount() {
  const ctx = fakeCtx()
  apply(ctx.ctx)
  const options = ctx.registerOptions()
  if (options === undefined) throw new Error('row registration missing')
  const inject = options.inject as ((actions: unknown) => AppearanceCustomizerInjected) | undefined
  if (inject === undefined) throw new Error('row inject face missing')
  const store = createAppearanceRowStore().create()
  const face = inject(store.actions)
  return { store, face, overrideTokens: ctx.overrideTokens }
}

function storedSettings(): AppearanceSettings | undefined {
  const raw = localStorage.getItem(STORAGE_KEY)
  return raw === null ? undefined : JSON.parse(raw) as AppearanceSettings
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('apply write path (localStorage)', () => {
  it('boots with the persisted section', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, accent: '#112233' }))
    const { store } = mount()
    expect(store.getSnapshot().settings.accent).toBe('#112233')
  })

  it('boots with defaults when nothing is persisted', () => {
    const { store } = mount()
    expect(store.getSnapshot().settings).toEqual(DEFAULT_SETTINGS)
  })

  it('boots with defaults when the persisted section is corrupt', () => {
    localStorage.setItem(STORAGE_KEY, '{not json')
    const { store } = mount()
    expect(store.getSnapshot().settings).toEqual(DEFAULT_SETTINGS)
  })

  it('set persists synchronously and publishes to the store', () => {
    const { store, face } = mount()
    face.set('backgroundOpacity', 0.5)
    expect(storedSettings()?.backgroundOpacity).toBe(0.5)
    expect(store.getSnapshot().settings.backgroundOpacity).toBe(0.5)
  })

  it('applyPreset persists every role color and the preset id', () => {
    const { store, face } = mount()
    face.applyPreset('midnight')
    const stored = storedSettings()
    // applyPreset targets dark mode; only the dark theme is written, the
    // top-level role mirror is left untouched so light mode stays independent.
    expect(stored?.preset).toBe('midnight')
    expect(stored?.dark.background).toBe('#1b1e2c')
    expect(stored?.dark.preset).toBe('midnight')
    expect(store.getSnapshot().settings.dark.accent).toBe('#7c9cff')
  })

  it('resetAll restores the defaults and marks the preset default', () => {
    const { store, face } = mount()
    face.set('accent', '#4176e6')
    face.resetAll()
    expect(storedSettings()).toEqual({ ...DEFAULT_SETTINGS, preset: 'default' })
    expect(store.getSnapshot().settings.accent).toBe('')
  })

  it('resetMode clears the active mode colors and marks its preset default', () => {
    const { store, face } = mount()
    face.setModeRole!('light', 'accent', '#ff0000')
    face.setModeRole!('light', 'background', '#112233')
    expect(store.getSnapshot().settings.light.accent).toBe('#ff0000')
    face.resetMode!('light')
    const snap = store.getSnapshot().settings
    expect(snap.light.accent).toBe('')
    expect(snap.light.background).toBe('')
    expect(snap.light.preset).toBe('default')
    // The other mode is untouched.
    expect(snap.dark.accent).toBe('')
    expect(storedSettings()?.light.preset).toBe('default')
  })

  it('resetMode removes the previously applied token overrides immediately', () => {
    const { face, overrideTokens } = mount()
    face.applyPreset('midnight')
    expect(overrideTokens).toHaveBeenCalled()
    const removeOverrides = overrideTokens.mock.results[0]!.value as ReturnType<typeof vi.fn>
    face.resetMode!('dark')
    // resetMode is a discrete action: it flushes the theme rebuild at once,
    // so the override layer installed by the preset is removed synchronously.
    expect(removeOverrides).toHaveBeenCalled()
  })

  it('setImage persists url and darkness together', () => {
    const { face } = mount()
    face.setImage({ url: 'data:image/webp;base64,AAAA', imageDark: true })
    expect(storedSettings()?.backgroundImage).toBe('data:image/webp;base64,AAAA')
    expect(storedSettings()?.imageDark).toBe(true)
    face.setImage(null)
    expect(storedSettings()?.backgroundImage).toBe('')
    expect(storedSettings()?.imageDark).toBe(false)
  })

  it('reloads and republishes when another tab writes the section', () => {
    const { store, face } = mount()
    face.set('accent', '#4176e6')
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, accent: '#ff0000' }))
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    expect(store.getSnapshot().settings.accent).toBe('#ff0000')
  })

  it('ignores storage events for other keys', () => {
    const { store, face } = mount()
    face.set('accent', '#4176e6')
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }))
    expect(store.getSnapshot().settings.accent).toBe('#4176e6')
  })

  it('quota failures keep the in-memory state working', () => {
    const { store, face } = mount()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    face.set('accent', '#4176e6')
    expect(store.getSnapshot().settings.accent).toBe('#4176e6')
  })

  it('applyColors persists a whole batch of role colors in one write', () => {
    const { store, face } = mount()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    face.applyColors({ accent: '#112233', background: '#445566' })
    const stored = storedSettings()
    // applyColors writes dark mode only; top-level role mirror stays clean.
    expect(stored?.dark.accent).toBe('#112233')
    expect(stored?.dark.background).toBe('#445566')
    expect(stored?.preset).toBe('custom')
    expect(store.getSnapshot().settings.dark.accent).toBe('#112233')
    expect(setItem).toHaveBeenCalledTimes(1)
  })

  it('applyColors ignores unknown roles and empty values', () => {
    const { store, face } = mount()
    face.applyColors({ hacker: '#000000', accent: '' } as unknown as Parameters<typeof face.applyColors>[0])
    // Nothing valid to apply: no write happens, nothing changes.
    expect(storedSettings()).toBeUndefined()
    expect(store.getSnapshot().settings).toEqual(DEFAULT_SETTINGS)
  })

  it('setVideo deletes the superseded record on replacement', () => {
    const { face } = mount()
    const del = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
    face.setVideo('key-a')
    expect(storedSettings()?.backgroundVideo).toBe('key-a')
    expect(del).not.toHaveBeenCalled()
    face.setVideo('key-b')
    expect(storedSettings()?.backgroundVideo).toBe('key-b')
    expect(del).toHaveBeenCalledWith('key-a')
    del.mockClear()
    face.setVideo(null)
    expect(storedSettings()?.backgroundVideo).toBe('')
    expect(del).not.toHaveBeenCalled()
  })

  it('setting sidebarAlpha keeps sidebarOpaque in sync and preserves intermediate values', () => {
    const { store, face } = mount()
    face.set('sidebarAlpha', 0.5)
    expect(storedSettings()?.sidebarAlpha).toBe(0.5)
    expect(storedSettings()?.sidebarOpaque).toBe(false)
    expect(store.getSnapshot().settings.sidebarAlpha).toBe(0.5)
    expect(store.getSnapshot().settings.sidebarOpaque).toBe(false)

    face.set('sidebarAlpha', 1)
    expect(storedSettings()?.sidebarAlpha).toBe(1)
    expect(storedSettings()?.sidebarOpaque).toBe(true)
    expect(store.getSnapshot().settings.sidebarAlpha).toBe(1)
    expect(store.getSnapshot().settings.sidebarOpaque).toBe(true)
  })

  it('registers into settings.section with id appearance, order 5, and localized label', () => {
    const boundCtx = fakeCtx({
      bind: (ns: string) => (key: string) => `${ns}:${key}`,
    })
    apply(boundCtx.ctx)
    expect(boundCtx.injectName()).toBe('settings.section')
    const boundOpts = boundCtx.registerOptions()
    expect(boundOpts).toBeDefined()
    expect(boundOpts?.name).toBe('settings.section')
    expect(boundOpts?.id).toBe('appearance')
    expect(boundOpts?.order).toBe(5)
    expect((boundOpts!.label as () => string)()).toBe('settings.appearance:nav.title')

    const fallbackCtx = fakeCtx()
    apply(fallbackCtx.ctx)
    const fallbackOpts = fallbackCtx.registerOptions()
    expect((fallbackOpts!.label as () => string)()).toBe('外观定制')
  })

  it('survives synchronous slots.inject and slots.register failures with console.warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, preset: 'midnight', dark: { ...DEFAULT_SETTINGS.dark, accent: '#7c9cff', preset: 'midnight' } }))
    const injectFailCtx = fakeCtx({
      inject: () => { throw new Error('inject boom') },
    })
    expect(() => apply(injectFailCtx.ctx)).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(injectFailCtx.overrideTokens).toHaveBeenCalled()

    warn.mockClear()
    const registerFailCtx = fakeCtx({
      register: () => { throw new Error('register boom') },
    })
    expect(() => apply(registerFailCtx.ctx)).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(registerFailCtx.overrideTokens).toHaveBeenCalled()
  })

  it('applyPatch merges valid fields in one write, syncs sidebarOpaque, and rejects invalid values', () => {
    const { store, face } = mount()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    face.applyPatch!({
      sidebarAlpha: 0.4,
      lowPowerMode: 'on',
      backgroundOpacity: 5,
      surfaceAlpha: 'bad' as unknown as number,
    })

    expect(setItem).toHaveBeenCalledTimes(1)
    const snap = store.getSnapshot().settings
    expect(snap.sidebarAlpha).toBe(0.4)
    expect(snap.sidebarOpaque).toBe(false)
    expect(snap.lowPowerMode).toBe('on')
    expect(snap.backgroundOpacity).toBe(1)
    expect(snap.surfaceAlpha).toBe(1)
    expect(storedSettings()?.sidebarOpaque).toBe(false)
  })

  it('set flushes immediately for enabled and lowPowerMode toggles', () => {
    const { store, face, overrideTokens } = mount()
    face.applyPreset('midnight')
    overrideTokens.mockClear()

    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 42)
    const cancelRaf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    face.set('lowPowerMode', 'on')
    expect(store.getSnapshot().settings.lowPowerMode).toBe('on')
    expect(storedSettings()?.lowPowerMode).toBe('on')
    expect(cancelRaf).toHaveBeenCalledWith(42)
    expect(overrideTokens).toHaveBeenCalledTimes(1)

    raf.mockClear()
    cancelRaf.mockClear()
    face.set('enabled', false)
    expect(store.getSnapshot().settings.enabled).toBe(false)
    expect(storedSettings()?.enabled).toBe(false)
    expect(cancelRaf).toHaveBeenCalledWith(42)
  })
})
