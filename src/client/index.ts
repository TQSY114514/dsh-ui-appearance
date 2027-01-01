/**
 * Appearance customization plugin, browser half. Persists the `ui-appearance`
 * settings section in localStorage (the harness settings gateway only exposes
 * its hard-coded product namespaces to browser clients, so a third-party
 * namespace cannot be written through the settings RPC), projects every
 * change onto the document through the DOM applier (theme token overrides +
 * background layer), and registers the customizer section into the settings
 * section slot. Settings writes are synchronous: update the section,
 * persist it, publish to the store and the applier. Background media live in
 * IndexedDB as blobs (settings only carry record keys) and resolve
 * asynchronously inside the applier. Cross-tab sync rides the `storage`
 * event.
 */
import type { BoundActions } from '@deepseek-ai/dsh-client-ui-slots'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the locale and theme Context merges plus the settings
// slot declarations ('settings.section' lives in the settings domain's
// client contract). No settings scope: the gateway refuses non-product
// namespaces, so settings persist in localStorage instead.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import type { AppearanceCustomizerInjected } from './AppearanceCustomizerRow.tsx'
import { AppearanceCustomizerRow } from './AppearanceCustomizerRow.tsx'
import { createAppearanceRowStore, type UndoLocation } from './settings-store.ts'
import { en, zh, type AppearanceKey } from './locales.ts'
import {
  APPEARANCE_ROLES, DEFAULT_SETTINGS, DEFAULT_LIGHT_THEME, DEFAULT_DARK_THEME, sanitizeSettings,
  type AppearanceRole, type AppearanceSettings, type AppearanceSettingsPatch, type ModeThemeSettings, type ThemeMode,
} from '../appearance-settings.ts'
import { APPEARANCE_PRESETS, LIGHT_PRESETS, DARK_PRESETS } from './tokens.ts'
import { AppearanceApplier } from './applier.ts'
import { deleteImage, saveImage } from './image-store.ts'
import { deleteVideo } from './video-store.ts'
import { inspectBackground, newBlobKey } from './blob-db.ts'

export type { AppearanceCustomizerComponentProps, AppearanceCustomizerInjected } from './AppearanceCustomizerRow.tsx'
export type { AppearanceRowState } from './settings-store.ts'
export type { AppearanceKey } from './locales.ts'
export type { AppearanceSettings, AppearanceSettingsPatch } from '../appearance-settings.ts'

/** Namespace owning this feature's settings-row copy. */
export const SETTINGS_NS = 'settings.appearance'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The appearance customizer row's copy. */
    'settings.appearance': AppearanceKey
  }
}

/** Required services: slots/locale for the row, theme for token overrides. */
export const inject = ['slots', 'locale', 'theme']

/** localStorage key holding the whole settings section. */
export const STORAGE_KEY = 'dsh-ui-appearance.settings'
const RELOAD_CLEANUP_KEY = 'dsh-ui-appearance.reload-cleanup'
const UNDO_MS = 15000

/** Create a fresh clone of DEFAULT_SETTINGS with isolated nested mode objects. */
function defaultClone(): AppearanceSettings {
  return {
    ...DEFAULT_SETTINGS,
    light: { ...DEFAULT_LIGHT_THEME },
    dark: { ...DEFAULT_DARK_THEME },
  }
}

/**
 * Read the raw serialized section from localStorage, returning null when
 * missing or undefined when storage access throws.
 */
function readRawStorage(): string | null | undefined {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch (_unreadableStorage) {
    return undefined
  }
}

/**
 * Parse and validate one raw persisted settings string, tolerating a missing,
 * corrupt, or out-of-schema entry: parse failures fall back to defaults, and
 * optional fallback preserves newer fields (`enabled`, `lowPowerMode`) when
 * an older plugin client omits them.
 * @param raw - raw localStorage JSON string, null, or undefined.
 * @param fallback - optional settings snapshot to preserve omitted `enabled`/`lowPowerMode`.
 * @returns the stored settings, or the stock defaults.
 */
function parseStoredSettings(raw: string | null | undefined, fallback?: AppearanceSettings): AppearanceSettings {
  if (raw === null || raw === undefined) return defaultClone()
  try {
    return sanitizeSettings(JSON.parse(raw), fallback)
  } catch (_unreadableStorage) {
    return defaultClone()
  }
}

/**
 * One-shot migration: move a legacy inline data-URL wallpaper into the
 * IndexedDB image store and swap the settings field to its record key.
 * Failures keep the legacy value — the applier passes inline data URLs
 * through untouched, so nothing breaks either way.
 * @param read - sync and read the live backgroundImage token (detects races).
 * @param commitSwap - persist the swapped-in record key.
 */
function migrateLegacyImage(read: () => string, commitSwap: (key: string) => void, signal: AbortSignal): void {
  const legacy = read()
  if (!legacy.startsWith('data:')) return
  void (async (): Promise<void> => {
    try {
      const blob = await (await fetch(legacy, { signal })).blob()
      const key = await saveImage(blob, 'background', signal)
      // The user picked another background (or another tab updated storage)
      // while migrating: drop our record, their choice is already persisted.
      if (signal.aborted || read() !== legacy) {
        await deleteImage(key)
        return
      }
      commitSwap(key)
    } catch (_migrationFailed) {
      // Keep the legacy inline value; retry on the next load.
    }
  })()
}

/**
 * Client plugin body: load the persisted section, mount the DOM applier, and
 * register the customizer into the settings section slot.
 * @param ctx - client cordis context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(SETTINGS_NS, { zh, en }), 'ui-appearance: settings row dictionaries')

  const store = createAppearanceRowStore()
  let bound: BoundActions<typeof store> | undefined
  let lastPersistedRaw: string | null = readRawStorage() ?? null
  let current: AppearanceSettings = parseStoredSettings(lastPersistedRaw)
  let revision = 0
  type UndoSnapshot = { settings: AppearanceSettings; location: UndoLocation }
  let undoState: UndoSnapshot | undefined
  let undoInFlight: AbortController | undefined
  let migratedImageKey: string | undefined
  let undoDeadline = 0
  let undoTimer: ReturnType<typeof setTimeout> | undefined
  const clearUndo = (): void => {
    if (undoTimer !== undefined) clearTimeout(undoTimer)
    undoTimer = undefined
    undoState = undefined
    undoInFlight?.abort()
    undoInFlight = undefined
  }
  let applier: AppearanceApplier | undefined
  // Decode failures can fire during the initial apply, before the slot has
  // bound the row's store; stash the latest state and replay it when bound.
  let videoPlaybackError = false
  // Token override rebuilds (applier.apply) are the expensive part of a
  // commit. Drag-style writes fire on every pointermove / color-picker input,
  // so coalesce rebuilds onto the animation frame: at most one rebuild per
  // rendered frame, aligned with vsync. The trailing edge still applies the
  // very last value one frame later, so a drag never drops its final position.
  // localStorage and the store sync stay synchronous so swatches, React rows,
  // and persistence never lag behind the drag.
  let applyRaf: number | undefined

  const scheduleApply = (): void => {
    if (applyRaf !== undefined) {
      return
    }
    applyRaf = requestAnimationFrame(() => {
      applyRaf = undefined
      applier?.apply(current)
    })
  }

  /** Cancel any pending frame and apply the latest state right now. */
  const flushApply = (): void => {
    if (applyRaf !== undefined) {
      cancelAnimationFrame(applyRaf)
      applyRaf = undefined
    }
    applier?.apply(current)
  }

  const publish = (): void => {
    revision += 1
    bound?.sync(current, revision, undoState?.location ?? null)
    scheduleApply()
  }

  const pendingDeleteImages = new Set<string>()
  const pendingDeleteVideos = new Set<string>()

  const queueImageDelete = (key: string): void => {
    if (key !== '' && !key.startsWith('data:')) {
      pendingDeleteImages.add(key)
    }
  }

  const queueVideoDelete = (key: string): void => {
    if (key !== '') {
      pendingDeleteVideos.add(key)
    }
  }

  const retainActiveMedia = (): void => {
    pendingDeleteImages.delete(current.backgroundImage)
    pendingDeleteVideos.delete(current.backgroundVideo)
  }

  const readCleanupJournal = (): { images: Map<string, string>; videos: Map<string, string> } => {
    const raw = sessionStorage.getItem(RELOAD_CLEANUP_KEY)
    let parsed: { images?: unknown; videos?: unknown; imageOwners?: unknown; videoOwners?: unknown } | null = null
    try { parsed = raw ? JSON.parse(raw) : null } catch { /* Rewrite malformed journal data. */ }
    const keys = (value: unknown, owners: unknown): Map<string, string> => {
      const records = new Map<string, string>()
      if (!Array.isArray(value)) return records
      for (const key of value) {
        if (typeof key !== 'string') continue
        const token = owners && typeof owners === 'object' && Object.hasOwn(owners, key)
          ? (owners as Record<string, unknown>)[key] : undefined
        records.set(key, typeof token === 'string' ? token : '')
      }
      return records
    }
    return {
      images: keys(parsed?.images, parsed?.imageOwners),
      videos: keys(parsed?.videos, parsed?.videoOwners),
    }
  }
  // Update one key so a completion from an older instance cannot erase work
  // added to the journal or a newer attempt for the same key.
  const checkpoint = (kind: 'image' | 'video', key: string, token: string | null, expected?: string): void => {
    if (key === '') return
    try {
      const { images, videos } = readCleanupJournal()
      const keys = kind === 'image' ? images : videos
      if (expected !== undefined && keys.get(key) !== expected) return
      if (token !== null) keys.set(key, token)
      else keys.delete(key)
      if (!images.size && !videos.size) sessionStorage.removeItem(RELOAD_CLEANUP_KEY)
      else sessionStorage.setItem(RELOAD_CLEANUP_KEY, JSON.stringify({
        images: [...images.keys()], videos: [...videos.keys()],
        imageOwners: Object.fromEntries(images), videoOwners: Object.fromEntries(videos),
      }))
    } catch { /* Session storage can be disabled or contain malformed data. */ }
  }
  const discardMedia = (kind: 'image' | 'video', key: string): void => {
    const image = kind === 'image'
    const pending = image ? pendingDeleteImages : pendingDeleteVideos
    const remove = image ? deleteImage : deleteVideo
    const token = newBlobKey()
    checkpoint(kind, key, token)
    let storageUnavailable = false
    void remove(key, () => {
      const raw = readRawStorage()
      storageUnavailable = raw === undefined
      if (storageUnavailable) return false
      const saved = parseStoredSettings(raw)
      return key !== (image ? saved.backgroundImage : saved.backgroundVideo)
        && key !== (image ? current.backgroundImage : current.backgroundVideo)
    }).then(() => {
      if (storageUnavailable) {
        pending.add(key)
        return
      }
      checkpoint(kind, key, null, token)
    }, () => { pending.add(key) })
  }
  const flushPendingMediaDeletes = (): void => {
    for (const key of pendingDeleteImages) {
      if (key === undoState?.settings.backgroundImage) continue
      pendingDeleteImages.delete(key)
      if (key !== current.backgroundImage) discardMedia('image', key)
    }
    for (const key of pendingDeleteVideos) {
      if (key === undoState?.settings.backgroundVideo) continue
      pendingDeleteVideos.delete(key)
      if (key !== current.backgroundVideo) discardMedia('video', key)
    }
  }

  // Validate only the references that authorize collection. Field order and
  // unrelated normalization in the stored JSON must not affect cleanup.
  const mediaPersisted = (raw: string | null | undefined): boolean => {
    if (!raw) return false
    try {
      const saved = JSON.parse(raw)
      return saved?.backgroundImage === current.backgroundImage && saved?.backgroundVideo === current.backgroundVideo
    } catch {
      return false
    }
  }

  const adoptStored = (raw: string | null): void => {
    const released = undoState
    clearUndo()
    current = parseStoredSettings(raw, current)
    lastPersistedRaw = raw
    retainActiveMedia()
    // A remote commit may end the undo window before its timer runs.
    if (released && mediaPersisted(raw)) flushPendingMediaDeletes()
  }

  /**
   * Reconcile `current` against external localStorage writes (e.g. another tab
   * persisting before its StorageEvent arrives here), while leaving in-memory
   * quota-fallback edits intact when storage did not change (`latestRaw === lastPersistedRaw`).
   */
  const syncLatestStoredBase = (): void => {
    const latestRaw = readRawStorage()
    if (latestRaw === undefined || latestRaw === lastPersistedRaw) return
    adoptStored(latestRaw)
  }

  // Only release retained media when the committed state is still authoritative.
  const expireUndo = (): void => {
    if (!undoState) return
    const before = current
    syncLatestStoredBase()
    if (current !== before) scheduleApply()
    clearUndo()
    if (mediaPersisted(readRawStorage())) flushPendingMediaDeletes()
    revision += 1
    bound?.sync(current, revision, null)
  }

  const persistSettings = (serialized: string): boolean => {
    try {
      localStorage.setItem(STORAGE_KEY, serialized)
      lastPersistedRaw = serialized
      return true
    } catch {
      return false
    }
  }

  const commit = (previous?: UndoSnapshot | 'preserve'): boolean => {
    const serialized = JSON.stringify(current)
    const retained = undoState?.settings
    if (previous !== 'preserve' && (!previous || JSON.stringify(previous.settings) !== serialized)) {
      clearUndo()
      if (previous) {
        undoState = previous
        undoDeadline = Date.now() + UNDO_MS
        undoTimer = setTimeout(expireUndo, UNDO_MS)
      }
    }
    // Ordinary edits stay usable in memory even if the saved settings cannot be written.
    const persisted = persistSettings(serialized)
    if (persisted) {
      flushPendingMediaDeletes()
    } else if (retained && undoState?.settings !== retained) {
      // A failed edit may invalidate the undo for an earlier saved reset.
      // Release only that reset's media, checking both saved and live references.
      const raw = readRawStorage()
      if (raw !== undefined) {
        const saved = parseStoredSettings(raw)
        const { backgroundImage, backgroundVideo } = retained
        if (backgroundImage !== saved.backgroundImage && backgroundImage !== current.backgroundImage
          && backgroundImage !== undoState?.settings.backgroundImage && pendingDeleteImages.delete(backgroundImage)) {
          discardMedia('image', backgroundImage)
        }
        if (backgroundVideo !== saved.backgroundVideo && backgroundVideo !== current.backgroundVideo
          && backgroundVideo !== undoState?.settings.backgroundVideo && pendingDeleteVideos.delete(backgroundVideo)) {
          discardMedia('video', backgroundVideo)
        }
      }
    }
    publish()
    return persisted
  }

  // DOM applier: created once, retracts everything on dispose. Storage
  // persistence is best-effort: ask the browser not to evict the IndexedDB
  // media records under storage pressure (unsupported environments skip).
  ctx.effect(() => {
    try {
      void navigator.storage?.persist?.().catch(() => { /* not grantable */ })
    } catch (_storageUnsupported) {
      // Environments without navigator.storage: nothing to persist anyway.
    }
    applier = new AppearanceApplier(ctx)
    // The applier is the only place that learns a video failed to decode; push
    // that onto the row's store so the background section can explain the
    // blank background instead of staying silent.
    applier.onVideoPlaybackError = failed => {
      videoPlaybackError = failed
      bound?.setVideoPlaybackError(failed)
    }
    applier.apply(current)
    // One-shot migration of a legacy inline wallpaper into IndexedDB; the
    // applier shows the inline value until the swap lands.
    const migration = new AbortController()
    migrateLegacyImage(
      () => {
        syncLatestStoredBase()
        return current.backgroundImage
      },
      key => {
        syncLatestStoredBase()
        const legacy = current.backgroundImage
        migratedImageKey = key
        if (undoState?.settings.backgroundImage === legacy) {
          undoState.settings = { ...undoState.settings, backgroundImage: key }
        }
        current = { ...current, backgroundImage: key }
        commit('preserve')
        flushApply()
      },
      migration.signal,
    )
    return () => {
      migration.abort()
      expireUndo()
      if (applyRaf !== undefined) {
        cancelAnimationFrame(applyRaf)
        applyRaf = undefined
      }
      applier?.dispose()
      applier = undefined
    }
  }, 'ui-appearance: DOM applier')

  // Cross-tab sync: another tab persisted a section change.
  ctx.effect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== null && event.key !== STORAGE_KEY) return
      const latestRaw = readRawStorage()
      // A delayed event may already have been reconciled before a local edit.
      if (latestRaw === undefined || (latestRaw === lastPersistedRaw && latestRaw === JSON.stringify(current))) return
      adoptStored(latestRaw)
      publish()
    }
    const onPageHide = (event: PageTransitionEvent): void => {
      if (!event.persisted) expireUndo()
    }
    const onPageShow = (event: PageTransitionEvent): void => {
      if (!event.persisted) return
      syncLatestStoredBase()
      if (undoState && !undoInFlight) {
        clearTimeout(undoTimer)
        const remaining = undoDeadline - Date.now()
        if (remaining <= 0) expireUndo()
        else undoTimer = setTimeout(expireUndo, remaining)
      }
      publish()
    }
    try {
      const { images, videos } = readCleanupJournal()
      if (images.size || videos.size) {
        for (const key of images.keys()) queueImageDelete(key)
        for (const key of videos.keys()) queueVideoDelete(key)
        // The journal contains only previously committed deletions. Missing
        // or legacy settings are valid. Never guess if storage is inaccessible.
        const stored = readRawStorage()
        if (stored !== undefined && stored !== lastPersistedRaw) {
          adoptStored(stored)
          publish()
        }
        retainActiveMedia()
        if (stored !== undefined) {
          if (images.has(current.backgroundImage)) checkpoint('image', current.backgroundImage, null)
          if (videos.has(current.backgroundVideo)) checkpoint('video', current.backgroundVideo, null)
          flushPendingMediaDeletes()
        }
      }
    } catch { /* Missing or malformed cleanup data must not block registration. */ }
    window.addEventListener('storage', onStorage)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, 'ui-appearance: storage sync')

  const set = (field: keyof AppearanceSettings, value: string | number | boolean): void => {
    syncLatestStoredBase()
    const patch = { ...current }
    // The union key cannot be assigned through the keyed type (mixed string /
    // number / boolean fields intersect to never), so write through an index view.
    ;(patch as unknown as Record<string, string | number | boolean>)[field] = value
    if (APPEARANCE_ROLES.includes(field as AppearanceRole)) {
      const hex = typeof value === 'string' ? value : ''
      patch.light = { ...patch.light, [field]: hex }
      patch.dark = { ...patch.dark, [field]: hex }
    } else if (field === 'preset') {
      const presetId = typeof value === 'string' ? value : ''
      patch.light = { ...patch.light, preset: presetId }
      patch.dark = { ...patch.dark, preset: presetId }
    } else if (field === 'sidebarAlpha') {
      const alpha = typeof value === 'number' ? value : 1
      patch.sidebarOpaque = alpha === 1
    } else if (field === 'sidebarOpaque') {
      const opaque = !!value
      patch.sidebarAlpha = opaque ? 1 : patch.surfaceAlpha
    }
    current = patch
    commit()
    if (
      field === 'enabled'
      || field === 'lowPowerMode'
      || field === 'backgroundFit'
      || field === 'backgroundPositionX'
      || field === 'backgroundPositionY'
    ) {
      flushApply()
    }
  }
  const applyPatch = (partial: AppearanceSettingsPatch, recordUndo = true): void => {
    if (partial === null || typeof partial !== 'object') return
    syncLatestStoredBase()
    const prevImage = current.backgroundImage
    const prevVideo = current.backgroundVideo
    const definedPartial: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(partial)) {
      if (value !== undefined) definedPartial[key] = value
    }
    const mergeMode = (base: ModeThemeSettings, incoming: unknown): ModeThemeSettings => {
      if (incoming === null || typeof incoming !== 'object' || Array.isArray(incoming)) {
        return { ...base }
      }
      const next: ModeThemeSettings = { ...base }
      for (const [key, value] of Object.entries(incoming)) {
        if (value !== undefined) {
          (next as unknown as Record<string, unknown>)[key] = value
        }
      }
      return next
    }
    const merged: Record<string, unknown> = {
      ...current,
      ...definedPartial,
      light: definedPartial.light !== undefined ? mergeMode(current.light, definedPartial.light) : { ...current.light },
      dark: definedPartial.dark !== undefined ? mergeMode(current.dark, definedPartial.dark) : { ...current.dark },
    }
    if (
      'sidebarOpaque' in definedPartial
      && !('sidebarAlpha' in definedPartial)
      && typeof definedPartial.sidebarOpaque === 'boolean'
    ) {
      const surfaceAlpha = typeof merged.surfaceAlpha === 'number' && Number.isFinite(merged.surfaceAlpha)
        ? Math.min(1, Math.max(0, merged.surfaceAlpha))
        : current.surfaceAlpha
      merged.sidebarAlpha = definedPartial.sidebarOpaque ? 1 : surfaceAlpha
    }
    const next = sanitizeSettings(merged, current)
    const incomingLight = definedPartial.light !== null && typeof definedPartial.light === 'object' && !Array.isArray(definedPartial.light)
      ? (definedPartial.light as Record<string, unknown>)
      : undefined
    const incomingDark = definedPartial.dark !== null && typeof definedPartial.dark === 'object' && !Array.isArray(definedPartial.dark)
      ? (definedPartial.dark as Record<string, unknown>)
      : undefined
    for (const role of APPEARANCE_ROLES) {
      if (
        !(role in definedPartial)
        && (incomingLight?.[role] === '' || incomingDark?.[role] === '')
        && next.light[role] === ''
        && next.dark[role] === ''
      ) {
        next[role] = ''
      }
    }
    if ('backgroundVideo' in definedPartial && next.backgroundVideo !== '') {
      next.backgroundImage = ''
      next.imageDark = false
    } else if ('backgroundImage' in definedPartial) {
      if (next.backgroundImage !== '') {
        next.backgroundVideo = ''
      } else {
        next.imageDark = false
      }
    }
    if (prevImage !== '' && prevImage !== next.backgroundImage) {
      queueImageDelete(prevImage)
    }
    if (prevVideo !== '' && prevVideo !== next.backgroundVideo) {
      queueVideoDelete(prevVideo)
    }
    const previous = current
    current = next
    const sameMedia = prevImage === next.backgroundImage && prevVideo === next.backgroundVideo
    if (recordUndo && sameMedia) {
      commit({ settings: previous, location: 'snapshot' })
    } else {
      commit(JSON.stringify(previous) === JSON.stringify(next) ? 'preserve' : undefined)
    }
    flushApply()
  }
  const setModeRole = (mode: ThemeMode, role: AppearanceRole, value: string): void => {
    syncLatestStoredBase()
    const patch = { ...current }
    patch[mode] = {
      ...patch[mode],
      [role]: value,
      preset: 'custom',
    }
    // Clear the legacy top-level mirror when both modes are stock so stale
    // migrated flat colors do not resurrect after clearing per-mode edits.
    if (value === '' && patch.light[role] === '' && patch.dark[role] === '') {
      patch[role] = ''
    }
    // Top-level role fields are a legacy mirror only: dual-mode writes must
    // NOT pollute them, or the untouched mode falls back to this value via
    // getRole() and shows the wrong color (e.g. light mode leaks dark edits).
    patch.preset = 'custom'
    current = patch
    commit()
  }
  const backgroundMatches = (image: string, video: string): boolean => {
    const raw = readRawStorage()
    const latest = raw === undefined || raw === lastPersistedRaw ? current : parseStoredSettings(raw, current)
    const sameImage = latest.backgroundImage === image
      || (image.startsWith('data:') && latest.backgroundImage === migratedImageKey)
    return sameImage && latest.backgroundVideo === video && latest.enabled
  }
  const setImage = (image: { url: string; imageDark: boolean } | null): boolean => {
    syncLatestStoredBase()
    const patch = { ...current }
    // A replacement supersedes the previous record; queue cleanup until settings
    // persist so storage quota failures cannot leave dangling keys (inline
    // legacy data URLs need no cleanup — they never entered IndexedDB).
    const old = patch.backgroundImage
    if (old !== '' && old !== (image?.url ?? '')) {
      queueImageDelete(old)
    }
    patch.backgroundImage = image?.url ?? ''
    patch.imageDark = image?.imageDark ?? false
    // Image and video backgrounds are mutually exclusive.
    if (image !== null) {
      if (patch.backgroundVideo !== '') queueVideoDelete(patch.backgroundVideo)
      patch.backgroundVideo = ''
    }
    current = patch
    const persisted = commit()
    flushApply()
    return persisted
  }
  const setVideo = (key: string | null): boolean => {
    syncLatestStoredBase()
    // A replacement or clear supersedes the previous record; queue cleanup
    // until settings persist so storage quota failures never orphan saved settings.
    const nextKey = key ?? ''
    if (current.backgroundVideo !== '' && current.backgroundVideo !== nextKey) {
      queueVideoDelete(current.backgroundVideo)
    }
    const patch = { ...current }
    patch.backgroundVideo = nextKey
    // Image and video backgrounds are mutually exclusive. Dropping the image
    // also queues its IndexedDB record cleanup (inline data URLs need none).
    if (key !== null) {
      const oldImage = patch.backgroundImage
      if (oldImage !== '') queueImageDelete(oldImage)
      patch.backgroundImage = ''
      patch.imageDark = false
    }
    current = patch
    const persisted = commit()
    flushApply()
    return persisted
  }
  const applyModePreset = (mode: ThemeMode, id: string): void => {
    syncLatestStoredBase()
    const catalog = mode === 'light' ? LIGHT_PRESETS : DARK_PRESETS
    const preset = catalog.find(candidate => candidate.id === id)
      ?? APPEARANCE_PRESETS.find(candidate => candidate.id === id)
    if (preset === undefined) return
    const updatedTheme = { ...current[mode], preset: id }
    if (id === 'default') {
      for (const role of APPEARANCE_ROLES) updatedTheme[role] = ''
    } else {
      for (const [role, hex] of Object.entries(preset.colors)) {
        if (hex === undefined) continue
        updatedTheme[role as AppearanceRole] = hex
      }
    }
    const patch = { ...current, [mode]: updatedTheme }
    if (id === 'default') {
      for (const role of APPEARANCE_ROLES) {
        if (patch.light[role] === '' && patch.dark[role] === '') patch[role] = ''
      }
    }
    patch.preset = id
    const previous = current
    current = patch
    commit({ settings: previous, location: 'theme' })
    flushApply()
  }
  const applyModeColors = (mode: ThemeMode, colors: Partial<Record<AppearanceRole, string>>): void => {
    syncLatestStoredBase()
    const entries = Object.entries(colors).filter(
      (entry): entry is [string, string] =>
        APPEARANCE_ROLES.includes(entry[0] as AppearanceRole) && entry[1] !== undefined && entry[1] !== '',
    )
    if (entries.length === 0) return
    const updatedTheme = { ...current[mode], preset: 'custom' }
    for (const [role, hex] of entries) updatedTheme[role as AppearanceRole] = hex
    const patch = { ...current, [mode]: updatedTheme }
    patch.preset = 'custom'
    current = patch
    commit()
    flushApply()
  }
  const resetMode = (mode: ThemeMode): void => {
    syncLatestStoredBase()
    const defaultMode = mode === 'light' ? DEFAULT_LIGHT_THEME : DEFAULT_DARK_THEME
    const patch = { ...current, [mode]: { ...defaultMode, preset: 'default' } }
    for (const role of APPEARANCE_ROLES) {
      if (patch.light[role] === '' && patch.dark[role] === '') patch[role] = ''
    }
    patch.preset = 'default'
    const previous = current
    current = patch
    commit({ settings: previous, location: 'reset' })
    flushApply()
  }
  const applyPreset = (id: string): void => {
    applyModePreset('dark', id)
  }
  // One commit for a whole batch of role colors (scheme import), instead of a
  // per-role set() storm of localStorage writes and override rebuilds.
  const applyColors = (colors: Partial<Record<AppearanceRole, string>>): void => {
    applyModeColors('dark', colors)
  }
  const resetAll = (): void => {
    syncLatestStoredBase()
    const previous = current
    queueImageDelete(current.backgroundImage)
    queueVideoDelete(current.backgroundVideo)
    current = {
      ...defaultClone(),
      preset: 'default',
    }
    commit({ settings: previous, location: 'reset' })
    flushApply()
  }

  const undo = (): void | Promise<void> => {
    syncLatestStoredBase()
    if (undoInFlight) return
    if (undoState && Date.now() >= undoDeadline) expireUndo()
    if (!undoState) {
      publish()
      return
    }
    const snapshot = undoState
    const { backgroundImage, backgroundVideo } = snapshot.settings
    const imageToCheck = backgroundImage === current.backgroundImage ? '' : backgroundImage
    const videoToCheck = backgroundVideo === current.backgroundVideo ? '' : backgroundVideo
    const restore = (imageExists: boolean, videoExists: boolean): void => {
      syncLatestStoredBase()
      if (undoState !== snapshot) {
        publish()
        return
      }
      const restored = {
        ...snapshot.settings,
        backgroundImage: imageExists ? backgroundImage : '',
        imageDark: imageExists && snapshot.settings.imageDark,
        backgroundVideo: videoExists ? backgroundVideo : '',
      }
      // Keep undo available if its restored references cannot be saved.
      const serialized = JSON.stringify(restored)
      const raw = readRawStorage()
      const alreadySaved = raw !== undefined
        && (raw === serialized || JSON.stringify(parseStoredSettings(raw)) === serialized)
      if (!alreadySaved && !persistSettings(serialized)) {
        publish()
        return
      }
      current = restored
      clearUndo()
      flushPendingMediaDeletes()
      publish()
      flushApply()
    }
    if ((imageToCheck !== '' && !imageToCheck.startsWith('data:')) || videoToCheck !== '') {
      // A click within the undo window owns this attempt until the lookup settles.
      clearTimeout(undoTimer)
      undoTimer = undefined
      const attempt = new AbortController()
      undoInFlight = attempt
      const timeout = setTimeout(() => { attempt.abort() }, 5000)
      const stopped = new Promise<void>(resolve => {
        attempt.signal.addEventListener('abort', () => { resolve() }, { once: true })
      })
      const lookup = inspectBackground(imageToCheck, videoToCheck, (imageExists, videoExists) => {
        if (!attempt.signal.aborted) restore(imageExists, videoExists)
      }, attempt.signal).catch(() => {
        // IndexedDB may be unavailable. Keep the snapshot for retry.
      })
      return Promise.race([lookup, stopped]).finally(() => {
        clearTimeout(timeout)
        if (undoInFlight !== attempt) return
        undoInFlight = undefined
        const remaining = undoDeadline - Date.now()
        if (remaining <= 0) expireUndo()
        else undoTimer = setTimeout(expireUndo, remaining)
      })
    }
    restore(true, true)
  }

  const injected = (actions: BoundActions<typeof store>): AppearanceCustomizerInjected => {
    bound = actions
    // Push the initial section so the row renders the persisted values.
    publish()
    // Replay a decode failure that landed before the row's store was bound.
    if (videoPlaybackError) actions.setVideoPlaybackError(true)
    return {
      set, applyPatch, setModeRole, setImage, setVideo, backgroundMatches, discardMedia,
      applyModePreset, applyModeColors, resetMode,
      applyPreset, applyColors, resetAll, undo,
      cancelPendingUndo: () => { undoInFlight?.abort() },
    }
  }

  const fallbackTranslate = (key: AppearanceKey): string => zh[key] ?? en[key] ?? key
  let boundTranslate: ((key: AppearanceKey) => string) | undefined
  if (typeof ctx.locale.bind === 'function') {
    try {
      boundTranslate = ctx.locale.bind(SETTINGS_NS)
    } catch (error) {
      console.warn('[dsh-ui-appearance] Failed to bind settings locale namespace:', error)
    }
  }
  const translate = (key: AppearanceKey): string => {
    if (boundTranslate === undefined) return fallbackTranslate(key)
    try {
      const value = boundTranslate(key)
      return typeof value === 'string' && value.length > 0 ? value : fallbackTranslate(key)
    } catch (error) {
      console.warn('[dsh-ui-appearance] Failed to translate settings label:', error)
      return fallbackTranslate(key)
    }
  }

  let fallbackAttempted = false
  const registerLegacyFallback = (): unknown => {
    if (fallbackAttempted) return undefined
    fallbackAttempted = true
    try {
      return ctx.slots.inject('settings.general.item', () => {
        try {
          return ctx.slots.register({
            name: 'settings.general.item',
            id: 'appearance-custom',
            order: 1000,
            store,
            locale: SETTINGS_NS,
            inject: injected,
          }, AppearanceCustomizerRow)
        } catch (error) {
          console.warn('[dsh-ui-appearance] Failed to register fallback general settings item:', error)
          return undefined
        }
      })
    } catch (error) {
      console.warn('[dsh-ui-appearance] Failed to inject fallback general settings item:', error)
      return undefined
    }
  }

  try {
    ctx.slots.inject('settings.section', () => {
      try {
        return ctx.slots.register({
          name: 'settings.section',
          id: 'appearance',
          order: 5,
          label: () => translate('nav.title'),
          locale: SETTINGS_NS,
          store,
          inject: injected,
        }, AppearanceCustomizerRow)
      } catch (error) {
        console.warn('[dsh-ui-appearance] Failed to register settings section:', error)
        return registerLegacyFallback()
      }
    })
  } catch (error) {
    console.warn('[dsh-ui-appearance] Failed to inject settings section:', error)
    registerLegacyFallback()
  }
}
