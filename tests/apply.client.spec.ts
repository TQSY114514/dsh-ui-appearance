// @vitest-environment jsdom
/** Plugin write path: localStorage persistence, publish fan-out, cross-tab sync. */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type AppearanceSettings } from '../src/appearance-settings.ts'
import { BG_LAYER_ID, STYLE_ID } from '../src/client/applier.ts'
import * as blobDb from '../src/client/blob-db.ts'
import { buildSnapshotObject } from '../src/client/color-scheme.ts'
import { apply, SETTINGS_NS, STORAGE_KEY } from '../src/client/index.ts'
import * as imageStore from '../src/client/image-store.ts'
import { createAppearanceRowStore } from '../src/client/settings-store.ts'
import * as videoStore from '../src/client/video-store.ts'
import type { AppearanceCustomizerInjected } from '../src/client/AppearanceCustomizerRow.tsx'

const effectDisposers: Array<() => void> = []

/** Minimal cordis client context: runs effects synchronously, captures the section registration. */
function fakeCtx(overrides?: {
  bind?: (ns: string) => (key: string) => string
  inject?: (name: string, factory: () => unknown) => unknown
  register?: (options: Record<string, unknown>, component: unknown) => unknown
}) {
  let injectName: string | undefined
  let registerOptions: Record<string, unknown> | undefined
  const injectCalls: string[] = []
  const registerCalls: Array<Record<string, unknown>> = []
  const overrideTokens = vi.fn(() => vi.fn())
  const ctx = {
    effect: (fn: () => unknown) => {
      const cleanup = fn()
      if (typeof cleanup === 'function') effectDisposers.push(cleanup as () => void)
    },
    locale: {
      register: () => () => {},
      ...(overrides?.bind !== undefined ? { bind: overrides.bind } : {}),
    },
    slots: {
      inject: (name: string, factory: () => unknown) => {
        injectName = name
        injectCalls.push(name)
        if (overrides?.inject) return overrides.inject(name, factory)
        return factory()
      },
      register: (options: Record<string, unknown>, component: unknown) => {
        registerOptions = options
        registerCalls.push(options)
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
    injectCalls,
    registerCalls,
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
  sessionStorage.clear()
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-test')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})

afterEach(() => {
  while (effectDisposers.length > 0) {
    effectDisposers.pop()!()
  }
  document.head.querySelectorAll(`#${STYLE_ID}`).forEach(node => { node.remove() })
  document.body.querySelectorAll(`#${BG_LAYER_ID}`).forEach(node => { node.remove() })
  vi.restoreAllMocks()
})

describe('apply write path (localStorage)', () => {
  it('undoes a reset without deleting the restored media and expires on a later edit', async () => {
    const del = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
    const { face, store } = mount()
    const key = await videoStore.saveVideo(new Blob(['clip']), 'clip.mp4')
    face.setVideo(key)
    face.resetAll()
    expect(store.getSnapshot().undoAt).not.toBeNull()
    expect(del).not.toHaveBeenCalled()
    await face.undo()
    expect(storedSettings()?.backgroundVideo).toBe(key)
    expect(store.getSnapshot().undoAt).toBeNull()
    expect(del).not.toHaveBeenCalled()
    face.resetAll()
    face.set('surfaceAlpha', 0.6)
    expect(del).toHaveBeenCalledWith(key, expect.any(Function))
    expect(store.getSnapshot().undoAt).toBeNull()
  })

  it.each([true, false])('serializes video undo against another tab closing after reset (undo first: %s)', async undoFirst => {
    const key = await videoStore.saveVideo(new Blob(['clip']), 'clip.mp4')
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, backgroundVideo: key, glassBlur: 8 }))
    const disposerStart = effectDisposers.length
    const first = mount()
    const closeFirst = effectDisposers.splice(disposerStart)
    const second = mount()
    const sharedSettings = localStorage.getItem(STORAGE_KEY)
    first.face.resetAll()
    // The second tab already read the old value before the first tab saved.
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValueOnce(sharedSettings)
    second.face.resetAll()
    expect(first.store.getSnapshot().undoAt).toBe('reset')
    expect(second.store.getSnapshot().undoAt).toBe('reset')
    const close = (): void => { closeFirst.reverse().forEach(dispose => { dispose() }) }
    if (undoFirst) {
      const undo = second.face.undo()
      close()
      await undo
    } else {
      close()
      await vi.waitFor(async () => { expect(await videoStore.getVideo(key)).toBeUndefined() })
      await second.face.undo()
    }
    expect(storedSettings()?.glassBlur).toBe(8)
    expect(storedSettings()?.backgroundVideo).toBe(undoFirst ? key : '')
    expect((await videoStore.getVideo(key)) !== undefined).toBe(undoFirst)
  })

  it('honors a video undo clicked just before expiry even if IndexedDB answers after it', async () => {
    vi.useFakeTimers()
    try {
      let finish: (() => void) | undefined
      vi.spyOn(blobDb, 'inspectBackground').mockImplementation((_image, _video, restore) =>
        new Promise(resolve => {
          finish = () => { restore(true, true); resolve() }
        }),
      )
      const del = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
      const { face, store } = mount()
      face.setVideo('last-second')
      face.resetAll()
      vi.advanceTimersByTime(14999)
      const undo = face.undo()
      vi.advanceTimersByTime(100)
      expect(store.getSnapshot().undoAt).toBe('reset')
      expect(del).not.toHaveBeenCalled()
      finish?.()
      await undo
      expect(storedSettings()?.backgroundVideo).toBe('last-second')
      expect(store.getSnapshot().undoAt).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('ends a blocked media undo attempt and ignores a late lookup after the window closes', async () => {
    vi.useFakeTimers()
    try {
      let finish: (() => void) | undefined
      vi.spyOn(blobDb, 'inspectBackground').mockImplementation((_image, _video, restore) =>
        new Promise(resolve => {
          finish = () => { restore(true, true); resolve() }
        }),
      )
      const del = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
      const { face, store } = mount()
      face.setVideo('blocked-undo')
      face.resetAll()
      vi.advanceTimersByTime(14999)
      const undo = face.undo()
      await vi.advanceTimersByTimeAsync(5000)
      await undo
      finish?.()
      expect(store.getSnapshot().undoAt).toBeNull()
      expect(storedSettings()?.backgroundVideo).toBe('')
      expect(del).toHaveBeenCalledExactlyOnceWith('blocked-undo', expect.any(Function))
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancels an in-flight undo when a newer background selection starts', async () => {
    let finish: (() => void) | undefined
    vi.spyOn(blobDb, 'inspectBackground').mockImplementation((_image, _video, restore) =>
      new Promise(resolve => { finish = () => { restore(true, true); resolve() } }),
    )
    const del = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
    const { face, store } = mount()
    face.setVideo('older-video')
    face.resetAll()
    const undo = face.undo()
    face.cancelPendingUndo()
    finish?.()
    await undo
    expect(storedSettings()?.backgroundVideo).toBe('')
    expect(store.getSnapshot().undoAt).toBe('reset')
    expect(del).not.toHaveBeenCalled()
    face.setVideo('newer-video')
    expect(store.getSnapshot().undoAt).toBeNull()
    expect(del).toHaveBeenCalledExactlyOnceWith('older-video', expect.any(Function))
  })

  it('undoes a snapshot without looking up existing media whose keys did not change', () => {
    const inspect = vi.spyOn(blobDb, 'inspectBackground')
    const { face } = mount()
    face.setImage({ url: 'existing-key', imageDark: true })
    face.applyPatch!({ glassBlur: 8 })
    face.undo()
    expect(inspect).not.toHaveBeenCalled()
    expect(storedSettings()?.glassBlur).toBe(0)
    expect(storedSettings()?.backgroundImage).toBe('existing-key')
  })

  it('invalidates snapshot undo if another tab has written newer settings', () => {
    const { face, store } = mount()
    face.applyPatch!({ light: { accent: '#123456' } })
    expect(store.getSnapshot().undoAt).not.toBeNull()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, surfaceAlpha: 0.3 }))
    face.undo!()
    expect(store.getSnapshot().settings.surfaceAlpha).toBe(0.3)
    expect(storedSettings()?.surfaceAlpha).toBe(0.3)
  })

  it('collects reset media when a cross-tab edit invalidates undo, except restored keys', () => {
    const del = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
    const { face, store } = mount()
    for (const key of ['restored', 'discarded']) {
      face.setVideo(key)
      face.resetAll()
      expect(del).not.toHaveBeenCalled()
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        ...DEFAULT_SETTINGS, surfaceAlpha: 0.7, backgroundVideo: key === 'restored' ? key : '',
      }))
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
      expect(store.getSnapshot().undoAt).toBeNull()
      if (key === 'restored') {
        expect(del).not.toHaveBeenCalled()
        face.setVideo(null)
        del.mockClear()
      }
    }
    expect(del).toHaveBeenCalledExactlyOnceWith('discarded', expect.any(Function))
  })

  it('expires undo after 15 seconds without deleting media after a failed reset write', () => {
    vi.useFakeTimers()
    try {
      const del = vi.spyOn(imageStore, 'deleteImage').mockResolvedValue(undefined)
      const { store, face } = mount()
      face.setImage({ url: 'wallpaper', imageDark: false })
      const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
      face.resetAll()
      vi.advanceTimersByTime(15000)
      expect(store.getSnapshot().undoAt).toBeNull()
      expect(del).not.toHaveBeenCalled()
      quota.mockRestore()
      face.set('surfaceAlpha', 0.6)
      expect(del).toHaveBeenCalledExactlyOnceWith('wallpaper', expect.any(Function))
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps undo across no-op resets and cached navigation and handles position-only snapshots', () => {
    const { store, face } = mount()
    face.applyPatch!({ backgroundPositionX: 10 })
    expect(store.getSnapshot().undoAt).not.toBeNull()
    face.resetAll()
    face.resetAll()
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    expect(store.getSnapshot().undoAt).not.toBeNull()
    face.undo!()
    expect(storedSettings()?.backgroundPositionX).toBe(10)
  })

  it('retains cleanup keys until the delete transaction succeeds across reloads', async () => {
    const del = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
    const { face } = mount()
    face.setVideo('retired')
    face.resetAll()
    window.dispatchEvent(new PageTransitionEvent('pagehide'))
    del.mockClear()
    mount()
    expect(del).toHaveBeenCalledExactlyOnceWith('retired', expect.any(Function))
    // Another immediate reload still sees the pending deletion.
    mount()
    expect(del).toHaveBeenCalledTimes(2)
    await Promise.resolve()
    del.mockClear()
    mount()
    expect(del).not.toHaveBeenCalled()
  })

  it('undoes a mode reset and rejects stale media before a storage event arrives', () => {
    const { face } = mount()
    face.setModeRole!('light', 'accent', '#123456')
    face.resetMode!('light')
    face.undo!()
    expect(storedSettings()?.light.accent).toBe('#123456')
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, backgroundVideo: 'newer' }))
    expect(face.backgroundMatches!('', '')).toBe(false)
  })

  it('keeps the replacement instance cleanup journal when an old deletion finishes', async () => {
    const completions: Array<() => void> = []
    vi.spyOn(videoStore, 'deleteVideo').mockImplementation(() =>
      new Promise(resolve => { completions.push(() => { resolve(undefined) }) }),
    )
    const journalKey = 'dsh-ui-appearance.reload-cleanup'
    const { face: first } = mount()
    first.discardMedia('video', 'old')
    while (effectDisposers.length > 0) effectDisposers.pop()?.()
    const { face: second } = mount()
    second.discardMedia('video', 'new')
    expect(completions).toHaveLength(3)
    completions[0]?.()
    await Promise.resolve()
    expect(JSON.parse(sessionStorage.getItem(journalKey) ?? '{}').videos).toEqual(['old', 'new'])
    completions[1]?.()
    await Promise.resolve()
    expect(JSON.parse(sessionStorage.getItem(journalKey) ?? '{}').videos).toEqual(['new'])
    completions[2]?.()
    await Promise.resolve()
    expect(sessionStorage.getItem(journalKey)).toBeNull()
  })

  it('clears an old cleanup entry when another tab restored the referenced video', async () => {
    let complete: (() => void) | undefined
    const del = vi.spyOn(videoStore, 'deleteVideo').mockImplementation((_key, canDelete) =>
      new Promise(resolve => {
        complete = () => {
          expect(canDelete?.()).toBe(false)
          resolve(undefined)
        }
      }),
    )
    const { face } = mount()
    face.discardMedia('video', 'restored')
    while (effectDisposers.length > 0) effectDisposers.pop()?.()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, backgroundVideo: 'restored' }))
    complete?.()
    await Promise.resolve()
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_SETTINGS))
    mount()
    expect(del).toHaveBeenCalledOnce()
  })

  it('retries failed cleanup of a cancelled save on the next commit', async () => {
    const { face } = mount()
    const del = vi.spyOn(videoStore, 'deleteVideo').mockRejectedValueOnce(new Error('busy')).mockResolvedValue(undefined)
    face.discardMedia!('video', 'cancelled')
    await Promise.resolve()
    face.set('glassBlur', 8)
    expect(del).toHaveBeenCalledTimes(2)
    expect(del).toHaveBeenLastCalledWith('cancelled', expect.any(Function))
  })

  it('does not discard a newer undo on a delayed storage notification', () => {
    const { store, face } = mount()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, glassBlur: 8 }))
    face.resetAll()
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    expect(store.getSnapshot().undoAt).not.toBeNull()
    face.undo()
    expect(storedSettings()?.glassBlur).toBe(8)
  })

  it('rearms the remaining undo time after a cached page returns', () => {
    vi.useFakeTimers()
    try {
      const { store, face } = mount()
      face.set('glassBlur', 6)
      face.resetAll()
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
      vi.setSystemTime(Date.now() + 13000)
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      expect(store.getSnapshot().undoAt).not.toBeNull()
      vi.advanceTimersByTime(2000)
      expect(store.getSnapshot().undoAt).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('applies a remote edit first observed at undo expiry', () => {
    vi.useFakeTimers()
    try {
      const { face, overrideTokens } = mount()
      face.set('glassBlur', 6)
      face.resetAll()
      overrideTokens.mockClear()
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, surfaceAlpha: 0.3 }))
      vi.advanceTimersByTime(15100)
      expect(overrideTokens).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('treats an inline image migration as the same background for pending uploads', async () => {
    const legacy = 'data:image/png;base64,AAAA'
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, backgroundImage: legacy }))
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('image'))
    vi.spyOn(imageStore, 'saveImage').mockResolvedValueOnce('migrated')
    const { face } = mount()
    await vi.waitFor(() => expect(storedSettings()?.backgroundImage).toBe('migrated'))
    expect(face.backgroundMatches(legacy, '')).toBe(true)
    face.setImage({ url: 'replacement', imageDark: true })
    expect(face.backgroundMatches(legacy, '')).toBe(false)
  })

  it('does not persist a legacy wallpaper migration that resolves after plugin unload', async () => {
    const legacy = 'data:image/png;base64,AAAA'
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, backgroundImage: legacy }))
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('image'))
    const save = vi.spyOn(imageStore, 'saveImage')
    let finish: ((key: string) => void) | undefined
    save.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const remove = vi.spyOn(imageStore, 'deleteImage').mockResolvedValue(undefined)
    mount()
    await vi.waitFor(() => expect(save).toHaveBeenCalled())
    while (effectDisposers.length > 0) effectDisposers.pop()?.()
    expect(save.mock.calls[0]?.[2]?.aborted).toBe(true)
    finish?.('late-migration')
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith('late-migration'))
    expect(storedSettings()?.backgroundImage).toBe(legacy)
  })

  it('preserves the reset and allows retry after an undo write fails', async () => {
    const del = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
    const { store, face } = mount()
    const key = await videoStore.saveVideo(new Blob(['clip']), 'clip.mp4')
    face.setVideo(key)
    face.resetAll()
    const quota = vi.spyOn(Storage.prototype, 'setItem')
    quota.mockImplementationOnce(() => { throw new Error('quota') })
    await face.undo()
    expect(store.getSnapshot().settings.backgroundVideo).toBe('')
    expect(storedSettings()?.backgroundVideo).toBe('')
    expect(store.getSnapshot().undoAt).toBe('reset')
    expect(del).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('dsh-ui-appearance.reload-cleanup')).toBeNull()
    await face.undo()
    expect(storedSettings()?.backgroundVideo).toBe(key)
    expect(store.getSnapshot().undoAt).toBeNull()
    expect(del).not.toHaveBeenCalled()
  })

  it('undoes an unsaved snapshot while writes still fail if the restored settings are saved', () => {
    const { store, face } = mount()
    face.set('glassBlur', 4)
    const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    face.applyPatch!({ glassBlur: 12 })
    expect(store.getSnapshot().settings.glassBlur).toBe(12)
    face.undo()
    expect(store.getSnapshot().settings.glassBlur).toBe(4)
    expect(store.getSnapshot().undoAt).toBeNull()
    expect(quota).toHaveBeenCalledOnce()
  })

  it('collects media from a saved reset if a failed edit ends its undo window', () => {
    const del = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
    const { store, face } = mount()
    face.setVideo('retired')
    face.resetAll()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota') })
    face.set('glassBlur', 8)
    expect(store.getSnapshot().undoAt).toBeNull()
    expect(storedSettings()?.backgroundVideo).toBe('')
    expect(del).toHaveBeenCalledExactlyOnceWith('retired', expect.any(Function))
  })

  it('keeps the undo location tied to the last effective change', () => {
    const { store, face } = mount()
    face.applyModePreset!('light', 'default')
    face.applyPatch!({ surfaceAlpha: 0.42 })
    expect(store.getSnapshot().undoAt).toBe('snapshot')
    face.applyModePreset!('light', 'default')
    expect(store.getSnapshot().undoAt).toBe('snapshot')
    face.undo()
    expect(storedSettings()?.surfaceAlpha).toBe(1)
  })

  it('treats a focal grid edit as an ordinary edit and can undo a position-only import', () => {
    const { store, face } = mount()
    face.applyPatch!({ backgroundPositionX: 10 }, false)
    expect(store.getSnapshot().undoAt).toBeNull()
    face.applyPatch!({ backgroundPositionX: 20 })
    expect(store.getSnapshot().undoAt).toBe('snapshot')
    face.applyPatch!({ backgroundPositionX: 20 }, false)
    expect(store.getSnapshot().undoAt).toBe('snapshot')
    face.undo()
    expect(storedSettings()?.backgroundPositionX).toBe(10)
  })

  it('applies a remote appearance picked up during cleanup replay before the row mounts', () => {
    const { ctx, overrideTokens } = fakeCtx()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, surfaceAlpha: 0.3 }))
    sessionStorage.setItem('dsh-ui-appearance.reload-cleanup', JSON.stringify({ images: ['retired'] }))
    vi.spyOn(imageStore, 'deleteImage').mockResolvedValue(undefined)
    const getItem = Storage.prototype.getItem
    let settingsReads = 0
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (key === STORAGE_KEY && ++settingsReads <= 2) return JSON.stringify(DEFAULT_SETTINGS)
      return getItem.call(this, key)
    })
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42)
    apply(ctx)
    const callback = frame.mock.calls[0]?.[0]
    expect(callback).toBeDefined()
    overrideTokens.mockClear()
    callback?.(0)
    expect(overrideTokens).toHaveBeenCalled()
    expect(document.documentElement.hasAttribute('data-dsw-translucent-surface')).toBe(true)
  })

  it.each([null, '{"accent":"#123456"}', '{"backgroundImage":"live"}'])(
    'replays cleanup against missing or legacy settings %s without deleting live keys', raw => {
      if (raw !== null) localStorage.setItem(STORAGE_KEY, raw)
      sessionStorage.setItem('dsh-ui-appearance.reload-cleanup', JSON.stringify({ images: ['old', 'live'] }))
      const del = vi.spyOn(imageStore, 'deleteImage').mockResolvedValue(undefined)
      mount()
      expect(del).toHaveBeenCalledWith('old', expect.any(Function))
      if (raw?.includes('live')) expect(del).not.toHaveBeenCalledWith('live', expect.any(Function))
    },
  )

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
    expect(del).toHaveBeenCalledWith('key-a', expect.any(Function))
    del.mockClear()
    face.setVideo(null)
    expect(storedSettings()?.backgroundVideo).toBe('')
    expect(del).toHaveBeenCalledWith('key-b', expect.any(Function))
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

  it('registers into settings.section with id appearance, order 5, and localized label without double-registering fallback', () => {
    const boundCtx = fakeCtx({
      bind: (ns: string) => (key: string) => `${ns}:${key}`,
    })
    apply(boundCtx.ctx)
    expect(boundCtx.injectCalls).toEqual(['settings.section'])
    expect(boundCtx.registerCalls).toHaveLength(1)
    const boundOpts = boundCtx.registerOptions()
    expect(boundOpts).toBeDefined()
    expect(boundOpts?.name).toBe('settings.section')
    expect(boundOpts?.id).toBe('appearance')
    expect(boundOpts?.order).toBe(5)
    expect((boundOpts!.label as () => string)()).toBe('settings.appearance:nav.title')

    const defaultLabelCtx = fakeCtx()
    apply(defaultLabelCtx.ctx)
    const defaultLabelOpts = defaultLabelCtx.registerOptions()
    expect((defaultLabelOpts!.label as () => string)()).toBe('外观定制')

    // Lazy host: slots.inject stores the factory without calling it synchronously.
    let storedFactory: (() => unknown) | undefined
    const lazyCtx = fakeCtx({
      inject: (_name, factory) => {
        storedFactory = factory
        return undefined
      },
    })
    apply(lazyCtx.ctx)
    expect(lazyCtx.injectCalls).toEqual(['settings.section'])
    expect(lazyCtx.registerCalls).toHaveLength(0)
    expect(storedFactory).toBeDefined()
    storedFactory!()
    expect(lazyCtx.injectCalls).toEqual(['settings.section'])
    expect(lazyCtx.registerCalls).toHaveLength(1)
    expect(lazyCtx.registerOptions()?.name).toBe('settings.section')
  })

  it('falls back once to settings.general.item when settings.section inject or register throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    // 1. settings.section inject throws synchronously
    const injectSectionFail = fakeCtx({
      inject: (name, factory) => {
        if (name === 'settings.section') throw new Error('unknown slot: settings.section')
        return factory()
      },
    })
    expect(() => apply(injectSectionFail.ctx)).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(injectSectionFail.injectCalls).toEqual(['settings.section', 'settings.general.item'])
    expect(injectSectionFail.registerCalls).toHaveLength(1)
    expect(injectSectionFail.registerOptions()).toMatchObject({
      name: 'settings.general.item',
      id: 'appearance-custom',
      order: 1000,
      locale: SETTINGS_NS,
    })

    // 2. settings.section register throws synchronously
    warn.mockClear()
    const registerSectionFail = fakeCtx({
      register: (options) => {
        if (options.name === 'settings.section') throw new Error('unsupported section register')
        return undefined
      },
    })
    expect(() => apply(registerSectionFail.ctx)).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(registerSectionFail.injectCalls).toEqual(['settings.section', 'settings.general.item'])
    expect(registerSectionFail.registerCalls.map(c => c.name)).toEqual(['settings.section', 'settings.general.item'])
    expect(registerSectionFail.registerOptions()).toMatchObject({
      name: 'settings.general.item',
      id: 'appearance-custom',
      order: 1000,
      locale: SETTINGS_NS,
    })

    // 3. Lazy settings.section inject throws later when factory runs
    warn.mockClear()
    let lazyFactory: (() => unknown) | undefined
    const lazyFailCtx = fakeCtx({
      inject: (name, factory) => {
        if (name === 'settings.section') {
          lazyFactory = factory
          return undefined
        }
        return factory()
      },
      register: (options) => {
        if (options.name === 'settings.section') throw new Error('lazy register boom')
        return undefined
      },
    })
    apply(lazyFailCtx.ctx)
    expect(lazyFailCtx.registerCalls).toHaveLength(0)
    expect(warn).not.toHaveBeenCalled()
    lazyFactory!()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(lazyFailCtx.injectCalls).toEqual(['settings.section', 'settings.general.item'])
    expect(lazyFailCtx.registerOptions()).toMatchObject({
      name: 'settings.general.item',
      id: 'appearance-custom',
      order: 1000,
    })
  })

  it('survives when both settings.section and settings.general.item fail and still runs overrideTokens', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, preset: 'midnight', dark: { ...DEFAULT_SETTINGS.dark, accent: '#7c9cff', preset: 'midnight' } }))
    const injectFailCtx = fakeCtx({
      inject: () => { throw new Error('inject boom') },
    })
    expect(() => apply(injectFailCtx.ctx)).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(2)
    expect(injectFailCtx.injectCalls).toEqual(['settings.section', 'settings.general.item'])
    expect(injectFailCtx.overrideTokens).toHaveBeenCalled()

    warn.mockClear()
    const registerFailCtx = fakeCtx({
      register: () => { throw new Error('register boom') },
    })
    expect(() => apply(registerFailCtx.ctx)).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(2)
    expect(registerFailCtx.registerCalls.map(c => c.name)).toEqual(['settings.section', 'settings.general.item'])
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

  it('preserves cross-tab localStorage edits written before StorageEvent arrives across set and applyPatch', () => {
    const { store, face } = mount()
    face.set('accent', '#4176e6')

    // Another tab writes to localStorage directly before this tab receives the StorageEvent.
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...DEFAULT_SETTINGS,
      enabled: false,
      accent: '#ff0000',
    }))

    face.set('backgroundOpacity', 0.5)
    expect(storedSettings()?.enabled).toBe(false)
    expect(storedSettings()?.accent).toBe('#ff0000')
    expect(storedSettings()?.backgroundOpacity).toBe(0.5)
    expect(store.getSnapshot().settings.enabled).toBe(false)
    expect(store.getSnapshot().settings.accent).toBe('#ff0000')

    // Another pre-event write before applyPatch
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...DEFAULT_SETTINGS,
      enabled: false,
      accent: '#00aa88',
      backgroundOpacity: 0.5,
    }))

    face.applyPatch!({ surfaceAlpha: 0.7 })
    expect(storedSettings()?.enabled).toBe(false)
    expect(storedSettings()?.accent).toBe('#00aa88')
    expect(storedSettings()?.backgroundOpacity).toBe(0.5)
    expect(storedSettings()?.surfaceAlpha).toBe(0.7)
    expect(store.getSnapshot().settings.enabled).toBe(false)
    expect(store.getSnapshot().settings.accent).toBe('#00aa88')
  })

  it('preserves enabled and lowPowerMode when an older client omits them on StorageEvent and pre-event merge', () => {
    const { store, face } = mount()
    face.set('enabled', false)
    face.set('lowPowerMode', 'on')

    // 1. StorageEvent from an older plugin version missing `enabled` and `lowPowerMode`
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ accent: '#123456' }))
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))

    expect(store.getSnapshot().settings.accent).toBe('#123456')
    expect(store.getSnapshot().settings.enabled).toBe(false)
    expect(store.getSnapshot().settings.lowPowerMode).toBe('on')

    // 2. Pre-event write from an older client merged on local set() / applyPatch()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ accent: '#abcdef' }))
    face.set('backgroundOpacity', 0.4)
    expect(storedSettings()?.accent).toBe('#abcdef')
    expect(storedSettings()?.enabled).toBe(false)
    expect(storedSettings()?.lowPowerMode).toBe('on')
    expect(storedSettings()?.backgroundOpacity).toBe(0.4)

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ accent: '#654321' }))
    face.applyPatch!({ glassBlur: 6 })
    expect(storedSettings()?.accent).toBe('#654321')
    expect(storedSettings()?.enabled).toBe(false)
    expect(storedSettings()?.lowPowerMode).toBe('on')
    expect(storedSettings()?.glassBlur).toBe(6)
  })

  it('keeps prior quota-fallback in-memory edits across consecutive mutators when localStorage did not change', () => {
    const { store, face } = mount()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    face.set('accent', '#4176e6')
    face.set('backgroundOpacity', 0.35)
    expect(store.getSnapshot().settings.accent).toBe('#4176e6')
    expect(store.getSnapshot().settings.backgroundOpacity).toBe(0.35)
  })

  it('enforces media mutual exclusion and cleans up superseded blobs in applyPatch and setImage', () => {
    const { store, face } = mount()
    const delImage = vi.spyOn(imageStore, 'deleteImage').mockResolvedValue(undefined)
    const delVideo = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)

    // 1. Start with an image, then applyPatch a video: clears image + imageDark and deletes old image
    face.setImage({ url: 'img-1', imageDark: true })
    face.applyPatch!({ backgroundVideo: 'vid-1' })
    expect(delImage).toHaveBeenCalledWith('img-1', expect.any(Function))
    expect(store.getSnapshot().settings.backgroundVideo).toBe('vid-1')
    expect(store.getSnapshot().settings.backgroundImage).toBe('')
    expect(store.getSnapshot().settings.imageDark).toBe(false)

    // 2. applyPatch an image over active video: clears video and deletes old video
    delImage.mockClear()
    delVideo.mockClear()
    face.applyPatch!({ backgroundImage: 'img-2', imageDark: true })
    expect(delVideo).toHaveBeenCalledWith('vid-1', expect.any(Function))
    expect(store.getSnapshot().settings.backgroundImage).toBe('img-2')
    expect(store.getSnapshot().settings.imageDark).toBe(true)
    expect(store.getSnapshot().settings.backgroundVideo).toBe('')

    // 3. applyPatch providing both image and video prefers video and cleans up only the superseded persisted image
    delImage.mockClear()
    delVideo.mockClear()
    face.applyPatch!({ backgroundImage: 'img-both', backgroundVideo: 'vid-both', imageDark: true })
    expect(delImage).toHaveBeenCalledWith('img-2', expect.any(Function))
    expect(delImage).not.toHaveBeenCalledWith('img-both', expect.any(Function))
    expect(store.getSnapshot().settings.backgroundVideo).toBe('vid-both')
    expect(store.getSnapshot().settings.backgroundImage).toBe('')
    expect(store.getSnapshot().settings.imageDark).toBe(false)

    // 4. setImage over active video deletes superseded video and clears backgroundVideo
    delImage.mockClear()
    delVideo.mockClear()
    face.setImage({ url: 'img-3', imageDark: false })
    expect(delVideo).toHaveBeenCalledWith('vid-both', expect.any(Function))
    expect(store.getSnapshot().settings.backgroundImage).toBe('img-3')
    expect(store.getSnapshot().settings.backgroundVideo).toBe('')
  })

  it('set flushes immediately for enabled and lowPowerMode toggles and synchronously retracts/restores overrides and DOM', () => {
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
    const removeOverrideOn = overrideTokens.mock.results[0]!.value as ReturnType<typeof vi.fn>
    expect(document.getElementById(STYLE_ID)).not.toBeNull()
    expect(document.getElementById(BG_LAYER_ID)).not.toBeNull()

    raf.mockClear()
    cancelRaf.mockClear()
    overrideTokens.mockClear()
    face.set('enabled', false)
    expect(store.getSnapshot().settings.enabled).toBe(false)
    expect(storedSettings()?.enabled).toBe(false)
    expect(cancelRaf).toHaveBeenCalledWith(42)
    expect(removeOverrideOn).toHaveBeenCalledTimes(1)
    expect(overrideTokens).not.toHaveBeenCalled()
    expect(document.getElementById(STYLE_ID)).toBeNull()
    expect(document.getElementById(BG_LAYER_ID)).toBeNull()

    face.set('enabled', true)
    expect(store.getSnapshot().settings.enabled).toBe(true)
    expect(storedSettings()?.enabled).toBe(true)
    expect(overrideTokens).toHaveBeenCalledTimes(1)
    const removeOverrideRestored = overrideTokens.mock.results[0]!.value as ReturnType<typeof vi.fn>
    expect(removeOverrideRestored).not.toBe(removeOverrideOn)
    expect(removeOverrideRestored).not.toHaveBeenCalled()
    expect(document.getElementById(STYLE_ID)).not.toBeNull()
    expect(document.getElementById(BG_LAYER_ID)).not.toBeNull()

    raf.mockClear()
    cancelRaf.mockClear()
    face.set('backgroundFit', 'contain')
    expect(store.getSnapshot().settings.backgroundFit).toBe('contain')
    expect(cancelRaf).toHaveBeenCalledWith(42)

    raf.mockClear()
    cancelRaf.mockClear()
    face.set('backgroundPositionX', 0)
    expect(store.getSnapshot().settings.backgroundPositionX).toBe(0)
    expect(cancelRaf).toHaveBeenCalledWith(42)

    raf.mockClear()
    cancelRaf.mockClear()
    face.set('backgroundPositionY', 100)
    expect(store.getSnapshot().settings.backgroundPositionY).toBe(100)
    expect(cancelRaf).toHaveBeenCalledWith(42)
  })

  it('applyPatch updates light, dark, and visual fields atomically in one write without clobbering media or enabled', () => {
    const { store, face, overrideTokens } = mount()
    face.setImage({ url: 'img-key-keep', imageDark: true })
    face.setModeRole!('light', 'border', '#cccccc')
    face.setModeRole!('dark', 'border', '#333333')
    overrideTokens.mockClear()

    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    face.applyPatch!({
      light: { ...store.getSnapshot().settings.light, accent: '#123456', preset: 'custom' },
      dark: { ...store.getSnapshot().settings.dark, accent: '#abcdef', preset: 'custom' },
      surfaceAlpha: 0.72,
      sidebarAlpha: 0.78,
      scrim: -0.35,
      backgroundFit: 'contain',
      backgroundPositionX: 0,
      backgroundPositionY: 100,
      preset: 'custom',
    })

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(overrideTokens).toHaveBeenCalledTimes(1)
    const snap = store.getSnapshot().settings
    expect(snap.light.accent).toBe('#123456')
    expect(snap.light.border).toBe('#cccccc')
    expect(snap.dark.accent).toBe('#abcdef')
    expect(snap.dark.border).toBe('#333333')
    expect(snap.surfaceAlpha).toBe(0.72)
    expect(snap.sidebarAlpha).toBe(0.78)
    expect(snap.sidebarOpaque).toBe(false)
    expect(snap.scrim).toBe(-0.35)
    expect(snap.backgroundFit).toBe('contain')
    expect(snap.backgroundPositionX).toBe(0)
    expect(snap.backgroundPositionY).toBe(100)
    // Preserved untouched media and enabled state
    expect(snap.backgroundImage).toBe('img-key-keep')
    expect(snap.imageDark).toBe(true)
    expect(snap.backgroundVideo).toBe('')
    expect(snap.enabled).toBe(true)

    // Also preserves backgroundVideo & enabled=false even when patched with undefined light/dark
    face.setVideo('vid-key-keep')
    face.set('enabled', false)
    setItem.mockClear()
    face.applyPatch!({
      light: undefined,
      dark: undefined,
      scrim: 0.25,
    })
    expect(setItem).toHaveBeenCalledTimes(1)
    const afterVideo = store.getSnapshot().settings
    expect(afterVideo.backgroundVideo).toBe('vid-key-keep')
    expect(afterVideo.enabled).toBe(false)
    expect(afterVideo.scrim).toBe(0.25)
    expect(afterVideo.light.accent).toBe('#123456')
    expect(afterVideo.dark.accent).toBe('#abcdef')
  })

  it('falls back to built-in strings when ctx.locale.bind or the bound translator throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    // 1. ctx.locale.bind throws
    const bindThrowCtx = fakeCtx({
      bind: () => {
        throw new Error('locale bind unavailable')
      },
    })
    expect(() => apply(bindThrowCtx.ctx)).not.toThrow()
    const bindThrowOpts = bindThrowCtx.registerOptions()
    expect(bindThrowOpts).toBeDefined()
    expect(['外观定制', 'Appearance']).toContain((bindThrowOpts!.label as () => string)())

    // 2. Bound translator function throws at call time
    const translateThrowCtx = fakeCtx({
      bind: () => () => {
        throw new Error('translation lookup failed')
      },
    })
    expect(() => apply(translateThrowCtx.ctx)).not.toThrow()
    const translateThrowOpts = translateThrowCtx.registerOptions()
    expect(translateThrowOpts).toBeDefined()
    expect(['外观定制', 'Appearance']).toContain((translateThrowOpts!.label as () => string)())
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('applyPatch ignores undefined properties and clears imageDark when backgroundImage is cleared', () => {
    const { store, face } = mount()
    face.setImage({ url: 'data:image/png;base64,AAAA', imageDark: true })
    face.set('glassBlur', 10)
    expect(storedSettings()?.imageDark).toBe(true)

    face.applyPatch!({
      backgroundImage: '',
      glassBlur: undefined,
      dark: undefined,
    } as unknown as Parameters<NonNullable<typeof face.applyPatch>>[0])

    const snap = store.getSnapshot().settings
    expect(snap.backgroundImage).toBe('')
    expect(snap.imageDark).toBe(false)
    expect(snap.glassBlur).toBe(10)
    expect(storedSettings()?.imageDark).toBe(false)
    expect(storedSettings()?.glassBlur).toBe(10)
  })

  it('clears stale top-level role mirrors when resetMode, setModeRole, or applyModePreset leaves both modes empty', () => {
    // 1. Seed storage with a stale top-level role mirror alongside dark.background
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        background: '#112233',
        accent: '#445566',
        light: { ...DEFAULT_SETTINGS.light, background: '', accent: '' },
        dark: { ...DEFAULT_SETTINGS.dark, background: '#112233', accent: '#445566', preset: 'custom' },
      }),
    )
    const { store, face } = mount()

    // resetMode('dark') clears dark.background and must also clear stale top-level mirror
    face.resetMode!('dark')
    expect(store.getSnapshot().settings.background).toBe('')
    expect(store.getSnapshot().settings.accent).toBe('')
    expect(storedSettings()?.background).toBe('')
    expect(storedSettings()?.accent).toBe('')

    // 2. setModeRole clearing the only remaining mode role clears the top-level mirror too
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        background: '#123456',
        light: { ...DEFAULT_SETTINGS.light, background: '' },
        dark: { ...DEFAULT_SETTINGS.dark, background: '#123456', preset: 'custom' },
      }),
    )
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    face.setModeRole!('dark', 'background', '')
    expect(store.getSnapshot().settings.background).toBe('')
    expect(storedSettings()?.background).toBe('')

    // 3. applyModePreset(mode, 'default') also clears stale top-level mirrors when both modes become empty
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        panel: '#223344',
        light: { ...DEFAULT_SETTINGS.light, panel: '' },
        dark: { ...DEFAULT_SETTINGS.dark, panel: '#223344', preset: 'custom' },
      }),
    )
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    face.applyModePreset!('dark', 'default')
    expect(store.getSnapshot().settings.panel).toBe('')
    expect(storedSettings()?.panel).toBe('')
  })

  it('defers deleting superseded media until localStorage persistence succeeds', () => {
    const delImage = vi.spyOn(imageStore, 'deleteImage').mockResolvedValue(undefined)
    const delVideo = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)

    // 1. setImage replacing video + old image under quota error must keep old blobs until next persist succeeds
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, backgroundImage: 'img-1', backgroundVideo: 'vid-1' }),
    )
    const { face } = mount()
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })

    face.setImage({ url: 'img-2', imageDark: true })
    expect(delImage).not.toHaveBeenCalled()
    expect(delVideo).not.toHaveBeenCalled()

    setItemSpy.mockRestore()
    face.set('glassBlur', 6)
    expect(delImage).toHaveBeenCalledWith('img-1', expect.any(Function))
    expect(delVideo).toHaveBeenCalledWith('vid-1', expect.any(Function))
    delImage.mockClear()
    delVideo.mockClear()

    // 2. setVideo replacing image + old video under quota error
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, backgroundImage: 'img-3', backgroundVideo: 'vid-2' }),
    )
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    face.setVideo('vid-3')
    expect(delImage).not.toHaveBeenCalled()
    expect(delVideo).not.toHaveBeenCalled()

    vi.restoreAllMocks()
    vi.spyOn(imageStore, 'deleteImage').mockResolvedValue(undefined)
    const delVideo2 = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)
    const delImage2 = vi.mocked(imageStore.deleteImage)
    face.set('glassBlur', 8)
    expect(delImage2).toHaveBeenCalledWith('img-3', expect.any(Function))
    expect(delVideo2).toHaveBeenCalledWith('vid-2', expect.any(Function))
    delImage2.mockClear()
    delVideo2.mockClear()

    // 3. setVideo(null) under quota error defers delete until next commit succeeds
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, backgroundImage: '', backgroundVideo: 'vid-clear-1' }),
    )
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    const clearQuotaSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    face.setVideo(null)
    expect(delVideo2).not.toHaveBeenCalled()
    clearQuotaSpy.mockRestore()
    face.set('glassBlur', 9)
    expect(delVideo2).toHaveBeenCalledWith('vid-clear-1', expect.any(Function))
    delVideo2.mockClear()

    // 4. applyPatch (including unowned incoming backgroundImage) and resetAll defer deletes until persist succeeds
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, backgroundImage: 'img-4', backgroundVideo: 'vid-4' }),
    )
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    const quotaSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    face.applyPatch!({ backgroundImage: 'img-unowned', backgroundVideo: 'vid-new' })
    expect(delImage2).not.toHaveBeenCalled()
    expect(delVideo2).not.toHaveBeenCalled()

    face.resetAll()
    expect(delImage2).not.toHaveBeenCalled()
    expect(delVideo2).not.toHaveBeenCalled()

    quotaSpy.mockRestore()
    face.set('surfaceAlpha', 0.9)
    expect(delImage2).toHaveBeenCalledWith('img-4', expect.any(Function))
    expect(delImage2).not.toHaveBeenCalledWith('img-unowned', expect.any(Function))
    expect(delVideo2).toHaveBeenCalledWith('vid-4', expect.any(Function))
    expect(delVideo2).toHaveBeenCalledWith('vid-new', expect.any(Function))
  })

  it('retains a queued media key if restored by another tab before persistence succeeds', () => {
    const delImage = vi.spyOn(imageStore, 'deleteImage').mockResolvedValue(undefined)
    const delVideo = vi.spyOn(videoStore, 'deleteVideo').mockResolvedValue(undefined)

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, backgroundImage: 'img-keep', backgroundVideo: '' }),
    )
    const { face } = mount()
    const quotaSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    face.setImage({ url: 'img-temp', imageDark: false })
    expect(delImage).not.toHaveBeenCalled()

    // Another tab writes storage restoring img-keep (and dropping img-temp)
    quotaSpy.mockRestore()
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, backgroundImage: 'img-keep', backgroundVideo: '' }),
    )
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))

    face.set('glassBlur', 4)
    expect(delImage).not.toHaveBeenCalledWith('img-keep', expect.any(Function))
    expect(delVideo).not.toHaveBeenCalled()
  })

  it('applyPatch with partial light/dark preserves untouched roles from current and latest cross-tab storage', () => {
    const { store, face } = mount()
    face.setModeRole!('light', 'border', '#cccccc')
    face.setModeRole!('light', 'background', '#f7f8fa')
    face.setModeRole!('dark', 'accent', '#7c9cff')
    face.setModeRole!('dark', 'border', '#333333')

    // Partial light patch without spreading other roles preserves existing light and dark roles.
    face.applyPatch!({
      light: { accent: '#123456', preset: 'custom' },
    })

    const snap1 = store.getSnapshot().settings
    expect(snap1.light.accent).toBe('#123456')
    expect(snap1.light.preset).toBe('custom')
    expect(snap1.light.border).toBe('#cccccc')
    expect(snap1.light.background).toBe('#f7f8fa')
    expect(snap1.dark.accent).toBe('#7c9cff')
    expect(snap1.dark.border).toBe('#333333')

    // Another tab updates localStorage directly before StorageEvent arrives.
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...snap1,
      light: { ...snap1.light, border: '#dddddd', panel: '#fafafa' },
      dark: { ...snap1.dark, border: '#444444', panel: '#1e1e22' },
    }))

    // Partial patch with an explicit undefined role must keep both the cross-tab roles and existing accent.
    face.applyPatch!({
      light: { accent: '#654321', preset: 'custom' },
    })
    const snap2 = store.getSnapshot().settings
    expect(snap2.light.accent).toBe('#654321')
    expect(snap2.light.border).toBe('#dddddd')
    expect(snap2.light.panel).toBe('#fafafa')
    expect(snap2.dark.border).toBe('#444444')
    expect(snap2.dark.panel).toBe('#1e1e22')

    face.applyPatch!({
      light: { accent: undefined, border: '#abcdef' },
    })
    const snap3 = store.getSnapshot().settings
    expect(snap3.light.accent).toBe('#654321')
    expect(snap3.light.border).toBe('#abcdef')
    expect(snap3.light.panel).toBe('#fafafa')
    expect(snap3.dark.border).toBe('#444444')
  })

  it('migrates legacy flat { background: #112233 }, clears dark + top-level mirror on resetMode(dark), and exports empty colors.background', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ background: '#112233' }))
    const { store, face } = mount()

    // Legacy dark color was migrated into dark.background (with top-level mirror)
    expect(store.getSnapshot().settings.dark.background).toBe('#112233')
    expect(buildSnapshotObject(store.getSnapshot().settings).colors.background).toBe('#112233')

    // Resetting dark clears both dark.background and the stale top-level mirror
    face.resetMode!('dark')
    const afterReset = store.getSnapshot().settings
    expect(afterReset.dark.background).toBe('')
    expect(afterReset.background).toBe('')
    expect(buildSnapshotObject(afterReset).colors.background).toBe('')
  })

  it('applyPatch clears stale top-level role mirrors only when explicitly clearing mode roles leaves both empty', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        background: '#112233',
        accent: '#445566',
        light: { ...DEFAULT_SETTINGS.light, background: '', accent: '' },
        dark: { ...DEFAULT_SETTINGS.dark, background: '#112233', accent: '#445566', preset: 'custom' },
      }),
    )
    const { store, face } = mount()

    // Appearance-only patch must preserve legacy role mirrors
    face.applyPatch!({ surfaceAlpha: 0.8 })
    expect(store.getSnapshot().settings.background).toBe('#112233')
    expect(store.getSnapshot().settings.accent).toBe('#445566')

    // Clearing mode roles explicitly to '' when both modes end up '' clears the stale top-level mirror
    face.applyPatch!({
      light: { background: '', accent: '', preset: 'custom' },
      dark: { background: '', accent: '#abcdef', preset: 'custom' },
      preset: 'custom',
    })
    const afterPatch = store.getSnapshot().settings
    expect(afterPatch.background).toBe('')
    expect(afterPatch.light.background).toBe('')
    expect(afterPatch.dark.background).toBe('')
    // accent still set in dark mode, so mirror stays untouched
    expect(afterPatch.accent).toBe('#445566')
    expect(afterPatch.dark.accent).toBe('#abcdef')
    expect(storedSettings()?.background).toBe('')
    expect(buildSnapshotObject(afterPatch).colors.background).toBe('')
  })
})
