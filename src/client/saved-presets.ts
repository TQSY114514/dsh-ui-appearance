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

interface SavedPresetsEnvelope {
  version: 1
  items: SavedPreset[]
}

const DEFAULT_VISUAL_SETTINGS: AppearanceVisualSettings = buildSnapshotObject(DEFAULT_SETTINGS).appearance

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
    const colors: Partial<Record<AppearanceRole, string>> = {}
    const light: Partial<Record<AppearanceRole, string>> = {}
    const dark: Partial<Record<AppearanceRole, string>> = {}
    for (const role of APPEARANCE_ROLES) {
      const top = parsed[role] ?? ''
      const lightVal = parsed.light?.[role] ?? top
      const darkVal = parsed.dark?.[role] ?? top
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

/**
 * Validate and normalize a raw parsed preset list or `{ version, items }` envelope.
 * Drops corrupt entries cleanly, validates every snapshot via `parseColorScheme`,
 * normalizes names, and caps the list to `MAX_SAVED_PRESETS`.
 * @param raw - parsed JSON value from localStorage or foreign source.
 * @returns sanitized list of saved presets.
 */
export function sanitizeSavedPresets(raw: unknown): SavedPreset[] {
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
    if (sanitized.length >= MAX_SAVED_PRESETS) break
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const record = entry as {
      id?: unknown
      name?: unknown
      updatedAt?: unknown
      snapshot?: unknown
    }
    if (typeof record.id !== 'string' || record.id.trim().length === 0) continue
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

function persistSavedPresets(items: SavedPreset[]): void {
  try {
    if (typeof localStorage === 'undefined') return
    const payload: SavedPresetsEnvelope = { version: 1, items }
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify(payload))
  } catch {
    // Storage quota exceeded or restricted; return updated in-memory list safely.
  }
}

/**
 * Load saved presets from localStorage, tolerating missing, unreadable, or corrupt data.
 * @returns sanitized list of saved presets.
 */
export function loadSavedPresets(): SavedPreset[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(SAVED_PRESETS_KEY)
    if (raw === null) return []
    return sanitizeSavedPresets(JSON.parse(raw))
  } catch {
    return []
  }
}

/**
 * Save or overwrite a named preset from the current appearance settings.
 * Trims and caps names at `MAX_PRESET_NAME_LENGTH` (32), ignores empty names,
 * overwrites existing presets matching case-insensitively, caps the list at
 * `MAX_SAVED_PRESETS` (20), and safely catches storage quota errors.
 * @param name - user-entered preset name.
 * @param settings - current appearance settings to snapshot.
 * @returns updated list of saved presets.
 */
export function saveNamedPreset(name: string, settings: AppearanceSettings): SavedPreset[] {
  const current = loadSavedPresets()
  const normalizedName = normalizePresetName(name)
  if (normalizedName.length === 0) return current

  const snapshot = buildSnapshotObject(settings)
  const now = Date.now()
  const targetKey = normalizedName.toLowerCase()
  const existingIndex = current.findIndex((item) => item.name.toLowerCase() === targetKey)

  let next: SavedPreset[]
  if (existingIndex >= 0) {
    const existing = current[existingIndex]
    const updated: SavedPreset = {
      id: existing.id,
      name: normalizedName,
      updatedAt: now,
      snapshot,
    }
    next = [updated, ...current.filter((_, index) => index !== existingIndex)]
  } else {
    const created: SavedPreset = {
      id: generatePresetId(),
      name: normalizedName,
      updatedAt: now,
      snapshot,
    }
    next = [created, ...current].slice(0, MAX_SAVED_PRESETS)
  }

  persistSavedPresets(next)
  return next
}

/**
 * Delete a saved preset by its id and persist the updated list.
 * @param id - preset id to remove.
 * @returns updated list of saved presets.
 */
export function deleteSavedPreset(id: string): SavedPreset[] {
  const current = loadSavedPresets()
  const next = current.filter((item) => item.id !== id)
  if (next.length !== current.length) {
    persistSavedPresets(next)
  }
  return next
}
