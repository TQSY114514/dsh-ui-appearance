/**
 * Named saved appearance presets persisted in browser localStorage.
 * Each preset stores a validated v2 snapshot (colors + non-media visual
 * settings), never media keys or the master `enabled` toggle.
 */
import {
  APPEARANCE_ROLES,
  type AppearanceRole,
  type AppearanceSettings,
  DEFAULT_SETTINGS,
} from '../appearance-settings.ts'
import {
  type AppearanceSnapshotV2,
  type AppearanceVisualSettings,
  buildSnapshotObject,
  parseColorScheme,
} from './color-scheme.ts'

/** localStorage key holding the saved preset list. */
export const SAVED_PRESETS_KEY = 'dsh-ui-appearance.saved-presets'

/** Maximum number of saved user presets retained in localStorage. */
export const MAX_SAVED_PRESETS = 20

/** Maximum character length of a saved preset name after trimming. */
export const MAX_PRESET_NAME_LENGTH = 32

/** A user-saved named appearance preset. */
export interface SavedPreset {
  /** Stable unique preset identifier. */
  id: string
  /** Normalized display name (trimmed, capped at 32 chars). */
  name: string
  /** Unix epoch timestamp (ms) when the preset was last saved. */
  updatedAt: number
  /** Portable v2 snapshot of colors and non-media visual settings. */
  snapshot: AppearanceSnapshotV2
}

/** Result of a saved-preset mutation (save or delete), reporting whether persistence succeeded. */
export interface SavedPresetMutationResult {
  /** Authoritative list of saved presets after the operation (rolled back if persistence failed). */
  items: SavedPreset[]
  /** Whether the change was persisted to browser localStorage. */
  persisted: boolean
}

/** Persisted localStorage envelope for saved presets and delete tombstones. */
export interface SavedPresetsEnvelope {
  version: 1
  items: SavedPreset[]
  deleted?: Record<string, number>
}

const MAX_DELETED_TOMBSTONES = 50
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const DEFAULT_VISUAL_SETTINGS: AppearanceVisualSettings = buildSnapshotObject(DEFAULT_SETTINGS).appearance

let cachedEnvelope: SavedPresetsEnvelope = { version: 1, items: [] }
let lastPersistedRaw: string | null = null
let hasUnpersistedLocal = false

function normalizePresetName(name: string): string {
  return name.trim().slice(0, MAX_PRESET_NAME_LENGTH).trim()
}

function generatePresetId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return `preset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function sanitizeSnapshot(rawSnapshot: unknown): AppearanceSnapshotV2 | null {
  if (typeof rawSnapshot !== 'object' || rawSnapshot === null || Array.isArray(rawSnapshot)) {
    return null
  }
  try {
    const parsed = parseColorScheme(JSON.stringify(rawSnapshot))
    const hasPerMode = parsed.light !== undefined || parsed.dark !== undefined
    const colors: Partial<Record<AppearanceRole, string>> = {}
    const light: Partial<Record<AppearanceRole, string>> = {}
    const dark: Partial<Record<AppearanceRole, string>> = {}
    for (const role of APPEARANCE_ROLES) {
      const top = parsed[role] ?? ''
      const lightVal = hasPerMode ? (parsed.light?.[role] ?? '') : top
      const darkVal = hasPerMode ? (parsed.dark?.[role] ?? '') : top
      colors[role] = top || darkVal || lightVal || ''
      light[role] = lightVal
      dark[role] = darkVal
    }
    const appearance: AppearanceVisualSettings = {
      ...DEFAULT_VISUAL_SETTINGS,
      ...parsed.appearance,
    }
    return {
      version: 2,
      colors,
      light,
      dark,
      appearance,
    }
  } catch {
    return null
  }
}

function pruneDeletedEntries(entries: Array<[string, number]>): Record<string, number> | undefined {
  if (entries.length === 0) return undefined
  entries.sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1]
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
  })
  return Object.fromEntries(entries.slice(0, MAX_DELETED_TOMBSTONES))
}

function sanitizeDeletedMap(raw: unknown): Record<string, number> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined
  }
  const entries: Array<[string, number]> = []
  for (const [id, ts] of Object.entries(raw)) {
    if (id.trim().length === 0) continue
    if (FORBIDDEN_KEYS.has(id)) continue
    if (typeof ts !== 'number' || !Number.isFinite(ts)) continue
    entries.push([id, ts])
  }
  return pruneDeletedEntries(entries)
}

function buildEnvelope(items: SavedPreset[], deleted?: Record<string, number>): SavedPresetsEnvelope {
  const prunedDeleted = deleted ? sanitizeDeletedMap(deleted) : undefined
  if (prunedDeleted === undefined) {
    return { version: 1, items }
  }
  return { version: 1, items, deleted: prunedDeleted }
}

function cloneEnvelope(env: SavedPresetsEnvelope): SavedPresetsEnvelope {
  return buildEnvelope([...env.items], env.deleted ? { ...env.deleted } : undefined)
}

function sanitizePresetEntries(raw: unknown): SavedPreset[] {
  let rawItems: unknown[]
  if (Array.isArray(raw)) {
    rawItems = raw
  } else if (typeof raw === 'object' && raw !== null && Array.isArray((raw as { items?: unknown }).items)) {
    rawItems = (raw as { items: unknown[] }).items
  } else {
    return []
  }

  const sanitized: SavedPreset[] = []
  for (const entry of rawItems) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const record = entry as {
      id?: unknown
      name?: unknown
      updatedAt?: unknown
      snapshot?: unknown
    }
    if (typeof record.id !== 'string' || record.id.trim().length === 0 || FORBIDDEN_KEYS.has(record.id)) continue
    if (typeof record.name !== 'string') continue
    const name = normalizePresetName(record.name)
    if (name.length === 0) continue
    if (typeof record.updatedAt !== 'number' || !Number.isFinite(record.updatedAt)) continue

    const snapshot = sanitizeSnapshot(record.snapshot)
    if (snapshot === null) continue

    sanitized.push({
      id: record.id,
      name,
      updatedAt: record.updatedAt,
      snapshot,
    })
  }
  return sanitized
}

/**
 * Validate and normalize a raw parsed preset list or `{ version, items }` envelope.
 * Drops corrupt entries cleanly, validates every snapshot via `parseColorScheme`,
 * normalizes names, and caps the list to `MAX_SAVED_PRESETS`.
 * @param raw - parsed JSON value from localStorage or foreign source.
 * @returns sanitized list of saved presets.
 */
export function sanitizeSavedPresets(raw: unknown): SavedPreset[] {
  return sanitizePresetEntries(raw).slice(0, MAX_SAVED_PRESETS)
}

function presetTimestampOrder(a: SavedPreset, b: SavedPreset): number {
  if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * Pure deterministic LWW-Element-Set merge between two preset envelopes.
 * Collects maximum tombstones, resolves per-id updates by `updatedAt`, drops
 * items shadowed by a tombstone (`deleted[id] >= item.updatedAt`), deduplicates
 * case-insensitive name conflicts deterministically, sorts descending by
 * `updatedAt`, caps items to `MAX_SAVED_PRESETS`, and prunes tombstones to 50.
 * @param local - local preset envelope.
 * @param remote - remote preset envelope.
 * @returns merged canonical preset envelope.
 */
export function mergeSavedPresetEnvelopes(
  local: SavedPresetsEnvelope,
  remote: SavedPresetsEnvelope,
): SavedPresetsEnvelope {
  const deletedMap = new Map<string, number>()
  for (const source of [local.deleted, remote.deleted]) {
    if (!source) continue
    for (const [id, ts] of Object.entries(source)) {
      if (id.trim().length === 0) continue
      if (FORBIDDEN_KEYS.has(id)) continue
      if (typeof ts !== 'number' || !Number.isFinite(ts)) continue
      const prev = deletedMap.get(id)
      if (prev === undefined || ts > prev) {
        deletedMap.set(id, ts)
      }
    }
  }
  const mergedDeleted = pruneDeletedEntries([...deletedMap.entries()])

  const byId = new Map<string, SavedPreset>()
  for (const item of [...local.items, ...remote.items]) {
    const existing = byId.get(item.id)
    if (!existing || item.updatedAt > existing.updatedAt) {
      byId.set(item.id, item)
    } else if (item.updatedAt === existing.updatedAt && JSON.stringify(item) > JSON.stringify(existing)) {
      byId.set(item.id, item)
    }
  }

  const alive: SavedPreset[] = []
  for (const item of byId.values()) {
    const deletedAt = deletedMap.get(item.id)
    if (deletedAt !== undefined && deletedAt >= item.updatedAt) {
      continue
    }
    alive.push(item)
  }

  alive.sort(presetTimestampOrder)
  const seenNames = new Set<string>()
  const deduped: SavedPreset[] = []
  for (const item of alive) {
    const nameKey = item.name.toLowerCase()
    if (seenNames.has(nameKey)) continue
    seenNames.add(nameKey)
    deduped.push(item)
    if (deduped.length >= MAX_SAVED_PRESETS) break
  }

  return buildEnvelope(deduped, mergedDeleted)
}

function parseEnvelope(raw: string): SavedPresetsEnvelope {
  try {
    const parsed: unknown = JSON.parse(raw)
    const items = sanitizePresetEntries(parsed)
    let deleted: Record<string, number> | undefined
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      deleted = sanitizeDeletedMap((parsed as { deleted?: unknown }).deleted)
    }
    return buildEnvelope(items, deleted)
  } catch {
    return { version: 1, items: [] }
  }
}

function canonicalEnvelopeString(env: SavedPresetsEnvelope): string {
  const sortedDeleted = env.deleted
    ? Object.fromEntries(
        Object.entries(env.deleted).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
      )
    : undefined
  return JSON.stringify(
    sortedDeleted && Object.keys(sortedDeleted).length > 0
      ? { version: 1, items: env.items, deleted: sortedDeleted }
      : { version: 1, items: env.items },
  )
}

function envelopesEqual(a: SavedPresetsEnvelope, b: SavedPresetsEnvelope): boolean {
  return canonicalEnvelopeString(a) === canonicalEnvelopeString(b)
}

function getMaxTimestamp(env: SavedPresetsEnvelope): number {
  let max = 0
  for (const item of env.items) {
    if (Number.isFinite(item.updatedAt) && item.updatedAt > max) {
      max = item.updatedAt
    }
  }
  if (env.deleted) {
    for (const ts of Object.values(env.deleted)) {
      if (Number.isFinite(ts) && ts > max) {
        max = ts
      }
    }
  }
  return max
}

function persistSavedPresets(envelope: SavedPresetsEnvelope): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    const clean = buildEnvelope(envelope.items, envelope.deleted)
    const serialized = JSON.stringify(clean)
    localStorage.setItem(SAVED_PRESETS_KEY, serialized)
    cachedEnvelope = clean
    lastPersistedRaw = serialized
    hasUnpersistedLocal = false
    return true
  } catch {
    return false
  }
}

function syncEnvelopeFromStorage(): SavedPresetsEnvelope {
  try {
    if (typeof localStorage === 'undefined') return cachedEnvelope
    const raw = localStorage.getItem(SAVED_PRESETS_KEY)
    if (raw === null) {
      cachedEnvelope = { version: 1, items: [] }
      lastPersistedRaw = null
      hasUnpersistedLocal = false
      return cachedEnvelope
    }
    if (raw === lastPersistedRaw) {
      return cachedEnvelope
    }
    const remote = parseEnvelope(raw)
    const merged = mergeSavedPresetEnvelopes(cachedEnvelope, remote)
    cachedEnvelope = merged
    if (envelopesEqual(merged, remote)) {
      lastPersistedRaw = raw
      hasUnpersistedLocal = false
    }
    return merged
  } catch {
    return cachedEnvelope
  }
}

/**
 * Load saved presets from localStorage, tolerating missing, unreadable, or corrupt data.
 * Adopts the stored envelope directly when there are no unpersisted local changes so
 * remounted tabs do not resurrect presets whose tombstones were pruned while unmounted.
 * @returns sanitized list of saved presets.
 */
export function loadSavedPresets(): SavedPreset[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(SAVED_PRESETS_KEY)
    if (raw === null) {
      cachedEnvelope = { version: 1, items: [] }
      lastPersistedRaw = null
      hasUnpersistedLocal = false
      return []
    }
    if (raw === lastPersistedRaw) {
      return cachedEnvelope.items
    }
    const remote = parseEnvelope(raw)
    if (!hasUnpersistedLocal) {
      cachedEnvelope = remote
      lastPersistedRaw = raw
      return remote.items
    }
    const merged = mergeSavedPresetEnvelopes(cachedEnvelope, remote)
    cachedEnvelope = merged
    if (envelopesEqual(merged, remote)) {
      lastPersistedRaw = raw
      hasUnpersistedLocal = false
    }
    return merged.items
  } catch {
    return []
  }
}

/**
 * Reconcile the cached envelope with localStorage using LWW-Element-Set merge,
 * writing back to storage only when the merged result differs canonically from remote.
 * @returns converged list of saved presets.
 */
export function reconcileSavedPresets(): SavedPreset[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(SAVED_PRESETS_KEY)
    if (raw === null) {
      cachedEnvelope = { version: 1, items: [] }
      lastPersistedRaw = null
      hasUnpersistedLocal = false
      return []
    }
    if (raw === lastPersistedRaw) {
      return cachedEnvelope.items
    }
    const remote = parseEnvelope(raw)
    const merged = mergeSavedPresetEnvelopes(cachedEnvelope, remote)
    if (!envelopesEqual(merged, remote)) {
      if (!persistSavedPresets(merged)) {
        cachedEnvelope = merged
        hasUnpersistedLocal = true
      }
    } else {
      cachedEnvelope = merged
      lastPersistedRaw = raw
      hasUnpersistedLocal = false
    }
    return merged.items
  } catch {
    return cachedEnvelope.items
  }
}

/**
 * Subscribe to cross-tab `storage` updates on `SAVED_PRESETS_KEY` (or storage clear),
 * reconciling concurrent changes before invoking `onChange`.
 * @param onChange - callback receiving the reconciled preset list.
 * @returns unsubscribe function.
 */
export function subscribeSavedPresets(onChange: (items: SavedPreset[]) => void): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {}
  }
  const listener = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== SAVED_PRESETS_KEY) return
    onChange(reconcileSavedPresets())
  }
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener('storage', listener)
  }
}

/**
 * Save or overwrite a named preset from the current appearance settings.
 * Trims and caps names at `MAX_PRESET_NAME_LENGTH` (32), ignores empty names,
 * overwrites existing presets matching case-insensitively, refuses new names
 * when `MAX_SAVED_PRESETS` (20) is already reached (never evicting existing
 * entries), and rolls back cleanly on storage quota errors.
 * @param name - user-entered preset name.
 * @param settings - current appearance settings to snapshot.
 * @returns authoritative preset list and whether persistence succeeded.
 */
export function saveNamedPreset(name: string, settings: AppearanceSettings): SavedPresetMutationResult {
  const current = syncEnvelopeFromStorage()
  const normalizedName = normalizePresetName(name)
  if (normalizedName.length === 0) {
    return { items: current.items, persisted: true }
  }

  const prevEnvelope = cloneEnvelope(current)
  const prevRaw = lastPersistedRaw
  const snapshot = buildSnapshotObject(settings)
  const now = Math.max(Date.now(), getMaxTimestamp(current) + 1)
  const targetKey = normalizedName.toLowerCase()
  const existingIndex = current.items.findIndex((item) => item.name.toLowerCase() === targetKey)

  let targetId: string
  let nextItems: SavedPreset[]
  if (existingIndex >= 0) {
    const existing = current.items[existingIndex]
    targetId = existing.id
    const updated: SavedPreset = {
      id: targetId,
      name: normalizedName,
      updatedAt: now,
      snapshot,
    }
    nextItems = [updated, ...current.items.filter((_, index) => index !== existingIndex)]
  } else {
    if (current.items.length >= MAX_SAVED_PRESETS) {
      return { items: current.items, persisted: false }
    }
    targetId = generatePresetId()
    const created: SavedPreset = {
      id: targetId,
      name: normalizedName,
      updatedAt: now,
      snapshot,
    }
    nextItems = [created, ...current.items]
  }

  const nextDeleted = current.deleted ? { ...current.deleted } : undefined
  if (nextDeleted) {
    delete nextDeleted[targetId]
  }
  const nextEnvelope = buildEnvelope(nextItems, nextDeleted)
  if (!persistSavedPresets(nextEnvelope)) {
    cachedEnvelope = prevEnvelope
    lastPersistedRaw = prevRaw
    return { items: prevEnvelope.items, persisted: false }
  }
  return { items: nextEnvelope.items, persisted: true }
}

/**
 * Delete a saved preset by its id, record an LWW tombstone, and persist the updated list.
 * Rolls back cleanly if storage persistence fails.
 * @param id - preset id to remove.
 * @returns authoritative preset list and whether persistence succeeded.
 */
export function deleteSavedPreset(id: string): SavedPresetMutationResult {
  const current = syncEnvelopeFromStorage()
  const target = current.items.find((item) => item.id === id)
  if (!target) {
    return { items: current.items, persisted: true }
  }

  const prevEnvelope = cloneEnvelope(current)
  const prevRaw = lastPersistedRaw
  const deletedAt = Math.max(Date.now(), target.updatedAt, getMaxTimestamp(current) + 1)
  const nextItems = current.items.filter((item) => item.id !== id)
  const nextDeleted = { ...(current.deleted ?? {}), [id]: deletedAt }
  const nextEnvelope = buildEnvelope(nextItems, nextDeleted)

  if (!persistSavedPresets(nextEnvelope)) {
    cachedEnvelope = prevEnvelope
    lastPersistedRaw = prevRaw
    return { items: prevEnvelope.items, persisted: false }
  }
  return { items: nextEnvelope.items, persisted: true }
}
