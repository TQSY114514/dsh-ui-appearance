/**
 * Appearance snapshot & color scheme export/import: a portable JSON carrier for
 * color roles (v1) and non-media visual settings (v2), plus material presets.
 * Pure functions — no DOM, no storage — so the format is unit-testable and
 * shared by the settings row and saved presets.
 */
import {
  APPEARANCE_ROLES,
  type AppearanceRole,
  type AppearanceSettings,
  DEFAULT_SETTINGS,
  SETTINGS_SCHEMA_VERSION,
  sanitizeSettings,
} from '../appearance-settings.ts'
import { isHexColor } from './color.ts'

/** Current scheme / snapshot format version. */
export const SCHEME_VERSION = 2

/** Ordered list of non-media visual setting keys included in v2 snapshots. */
const APPEARANCE_VISUAL_FIELDS = [
  'backgroundOpacity',
  'backgroundBlur',
  'scrim',
  'backgroundFit',
  'backgroundPositionX',
  'backgroundPositionY',
  'surfaceAlpha',
  'sidebarAlpha',
  'modalAlpha',
  'popoverAlpha',
  'inputAlpha',
  'codeAlpha',
  'glassBlur',
  'emphasisAlpha',
  'lowPowerMode',
] as const

/** Non-media visual settings carried by a v2 appearance snapshot. */
export type AppearanceVisualSettings = Pick<
  AppearanceSettings,
  typeof APPEARANCE_VISUAL_FIELDS[number]
>

/** Portable v2 appearance snapshot envelope (colors + non-media visual settings). */
export interface AppearanceSnapshotV2 {
  /** Format version. */
  version: 2
  /** Role colors; absent roles keep the current value on import. */
  colors: Partial<Record<AppearanceRole, string>>
  /** Light mode colors. */
  light: Partial<Record<AppearanceRole, string>>
  /** Dark mode colors. */
  dark: Partial<Record<AppearanceRole, string>>
  /** Non-media visual settings (never includes backgroundImage/Video/imageDark/enabled). */
  appearance: AppearanceVisualSettings
}

/** Parsed color scheme envelope (v1 or v2). */
export interface ColorScheme {
  /** Format version (forward-compatible guard). */
  version: number
  /** Role colors; absent roles keep the current value on import. */
  colors: Partial<Record<AppearanceRole, string>>
  /** Light mode colors. */
  light?: Partial<Record<AppearanceRole, string>>
  /** Dark mode colors. */
  dark?: Partial<Record<AppearanceRole, string>>
  /** Optional v2 non-media visual settings. */
  appearance?: Partial<AppearanceVisualSettings>
}

/**
 * Result of parsing an imported scheme or snapshot: role colors at top level
 * for backward compatibility, plus optional mode-specific sections, v2 visual
 * settings, and numeric format version.
 */
export interface ParsedColorSchemeResult extends Partial<Record<AppearanceRole, string>> {
  colors?: Partial<Record<AppearanceRole, string>>
  light?: Partial<Record<AppearanceRole, string>>
  dark?: Partial<Record<AppearanceRole, string>>
  appearance?: Partial<AppearanceVisualSettings>
  version?: number
}

/** Material preset identifiers for glass/translucency quick-picks. */
export type MaterialPresetId = 'solid' | 'frosted' | 'translucent' | 'clear'

/** Visual token subset controlled by a material preset. */
export type MaterialPresetValues = Pick<
  AppearanceVisualSettings,
  'surfaceAlpha' | 'sidebarAlpha' | 'modalAlpha' | 'popoverAlpha' | 'inputAlpha' | 'codeAlpha' | 'glassBlur'
>

/** Built-in surface material presets. */
export const MATERIAL_PRESETS: Record<MaterialPresetId, MaterialPresetValues> = {
  solid: {
    surfaceAlpha: 1,
    sidebarAlpha: 1,
    modalAlpha: 1,
    popoverAlpha: 1,
    inputAlpha: 1,
    codeAlpha: 1,
    glassBlur: 0,
  },
  frosted: {
    surfaceAlpha: 0.72,
    sidebarAlpha: 0.78,
    modalAlpha: 0.88,
    popoverAlpha: 0.92,
    inputAlpha: 0.78,
    codeAlpha: 0.76,
    glassBlur: 12,
  },
  translucent: {
    surfaceAlpha: 0.35,
    sidebarAlpha: 0.45,
    modalAlpha: 0.82,
    popoverAlpha: 0.9,
    inputAlpha: 0.55,
    codeAlpha: 0.45,
    glassBlur: 6,
  },
  clear: {
    surfaceAlpha: 0,
    sidebarAlpha: 0,
    modalAlpha: 0,
    popoverAlpha: 0,
    inputAlpha: 0,
    codeAlpha: 0,
    glassBlur: 5,
  },
}

/**
 * Build a portable v2 snapshot object from the current settings, excluding
 * media keys (`backgroundImage`, `backgroundVideo`, `imageDark`) and `enabled`.
 * @param settings - current appearance settings.
 * @returns the structured v2 snapshot object.
 */
export function buildSnapshotObject(settings: AppearanceSettings): AppearanceSnapshotV2 {
  const colors: Partial<Record<AppearanceRole, string>> = {}
  const light: Partial<Record<AppearanceRole, string>> = {}
  const dark: Partial<Record<AppearanceRole, string>> = {}
  for (const role of APPEARANCE_ROLES) {
    colors[role] = settings.dark?.[role] || settings.light?.[role] || settings[role] || ''
    light[role] = settings.light !== undefined ? (settings.light[role] || '') : (settings[role] || '')
    dark[role] = settings.dark !== undefined ? (settings.dark[role] || '') : (settings[role] || '')
  }

  const sanitized = sanitizeSettings({
    ...DEFAULT_SETTINGS,
    ...settings,
    schemaVersion: SETTINGS_SCHEMA_VERSION,
  })
  const appearance = {} as AppearanceVisualSettings
  const appearanceIndex = appearance as unknown as Record<string, unknown>
  for (const field of APPEARANCE_VISUAL_FIELDS) {
    appearanceIndex[field] = sanitized[field]
  }

  return {
    version: SCHEME_VERSION,
    colors,
    light,
    dark,
    appearance,
  }
}

/**
 * Serialize the current color roles and non-media visual settings into a
 * portable v2 snapshot JSON string.
 * @param settings - current appearance settings.
 * @returns the snapshot JSON string.
 */
export function exportColorScheme(settings: AppearanceSettings): string {
  return JSON.stringify(buildSnapshotObject(settings), null, 2)
}

/** Alias for `exportColorScheme` reflecting v2 full visual snapshot export. */
export const exportAppearanceSnapshot = exportColorScheme

function parseRoleMap(source: unknown, fieldName: string): Partial<Record<AppearanceRole, string>> {
  if (typeof source !== 'object' || source === null || Array.isArray(source)) {
    throw new Error(`scheme.${fieldName} must be an object`)
  }
  const result: Partial<Record<AppearanceRole, string>> = {}
  for (const [role, value] of Object.entries(source)) {
    if (!APPEARANCE_ROLES.includes(role as AppearanceRole)) continue
    if (value !== '' && !(typeof value === 'string' && isHexColor(value))) {
      throw new Error(`role "${role}" has an invalid color: ${JSON.stringify(value)}`)
    }
    result[role as AppearanceRole] = value as string
  }
  return result
}

function parseVisualAppearance(rawAppearance: unknown): Partial<AppearanceVisualSettings> {
  if (typeof rawAppearance !== 'object' || rawAppearance === null || Array.isArray(rawAppearance)) {
    throw new Error('scheme.appearance must be an object')
  }
  const source = rawAppearance as Record<string, unknown>
  const presentFields: Array<keyof AppearanceVisualSettings> = []
  const visualInput: Record<string, unknown> = {}
  for (const field of APPEARANCE_VISUAL_FIELDS) {
    if (Object.hasOwn(source, field) && source[field] !== undefined) {
      presentFields.push(field)
      visualInput[field] = source[field]
    }
  }

  const sanitized = sanitizeSettings({
    ...DEFAULT_SETTINGS,
    ...visualInput,
    schemaVersion: SETTINGS_SCHEMA_VERSION,
  })

  const appearance: Partial<AppearanceVisualSettings> = {}
  const appearanceIndex = appearance as unknown as Record<string, unknown>
  for (const field of presentFields) {
    appearanceIndex[field] = sanitized[field]
  }
  return appearance
}

/**
 * Parse and validate an imported v1 color scheme or v2 appearance snapshot JSON.
 * @param json - the pasted scheme/snapshot text.
 * @returns the validated role colors and optional v2 visual appearance, or throws with a descriptive message.
 */
export function parseColorScheme(json: string): ParsedColorSchemeResult {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('not valid JSON')
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('scheme root must be an object')
  }
  const root = raw as {
    version?: unknown
    colors?: unknown
    light?: unknown
    dark?: unknown
    appearance?: unknown
  }
  if (root.version !== undefined && root.version !== 1 && root.version !== 2) {
    throw new Error(`unsupported scheme version: ${String(root.version)}`)
  }
  const rawColors = root.colors
  const rawLight = root.light
  const rawDark = root.dark
  const rawAppearance = root.appearance

  if (
    rawColors === undefined
    && rawLight === undefined
    && rawDark === undefined
    && rawAppearance === undefined
  ) {
    throw new Error('scheme.colors must be an object')
  }

  const parsedColors = rawColors !== undefined ? parseRoleMap(rawColors, 'colors') : {}
  const parsedLight = rawLight !== undefined ? parseRoleMap(rawLight, 'light') : undefined
  const parsedDark = rawDark !== undefined ? parseRoleMap(rawDark, 'dark') : undefined
  const parsedAppearance = rawAppearance !== undefined ? parseVisualAppearance(rawAppearance) : undefined

  const result: ParsedColorSchemeResult = {
    ...parsedColors,
  }
  if (root.version !== undefined) {
    result.version = root.version
  }
  if (parsedLight !== undefined) result.light = parsedLight
  if (parsedDark !== undefined) result.dark = parsedDark
  if (parsedAppearance !== undefined) result.appearance = parsedAppearance
  return result
}

/** Alias for `parseColorScheme` reflecting v2 full visual snapshot parsing. */
export const parseAppearanceSnapshot = parseColorScheme
