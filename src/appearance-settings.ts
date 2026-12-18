/** Appearance customization settings persisted in localStorage. */

/** Settings namespace owned by the appearance plugin (kept for the record). */
export const APPEARANCE_SETTINGS_NAMESPACE = 'ui-appearance'

/** Persisted settings schema version. */
export const SETTINGS_SCHEMA_VERSION = 2

/** Supported background media fit modes. */
export type BackgroundFit = 'cover' | 'contain'

/** Valid background media fit modes. */
export const BACKGROUND_FITS = ['cover', 'contain'] as const

/** Preset IDs that bias the theme toward dark mode. */
const DARK_PRESET_IDS = ['midnight', 'ocean', 'forest', 'rose', 'monochrome']

/** Preset IDs that bias the theme toward light mode. */
const LIGHT_PRESET_IDS: readonly string[] = ['dawn', 'sky', 'mint', 'sakura', 'clay']

/** Max background image blur in px (schema bound). */
export const BACKGROUND_BLUR_MAX = 30

/** Max glass backdrop blur in px (schema bound). */
export const GLASS_BLUR_MAX = 20

/** Max emphasized-text tint alpha (schema bound for the inline-code chips). */
export const EMPHASIS_ALPHA_MAX = 0.45

/** Min emphasized-text tint alpha; 0 = no chip background at all. */
export const EMPHASIS_ALPHA_MIN = 0

/**
 * The color roles the customizer exposes. Each role maps to one or more
 * `--dsw-alias-*` tokens; an empty string means "keep the stock token".
 * Bubble roles were removed: the harness renders its only bubble background
 * on user messages (assistant turns have none), so bubbles follow the
 * panel surface instead of owning separate settings or being forced to accent.
 */
export const APPEARANCE_ROLES = [
  'accent',
  'background',
  'panel',
  'input',
  'text',
  'border',
] as const

/** One customizable color role id. */
export type AppearanceRole = typeof APPEARANCE_ROLES[number]

/** Hex color fields, keyed by role. */
export type AppearanceColors = Record<AppearanceRole, string>

/** Supported low-power degradation modes. */
export type LowPowerMode = 'auto' | 'on' | 'off'

/** Valid low-power mode values. */
export const LOW_POWER_MODES = ['auto', 'on', 'off'] as const

/** Supported appearance theme modes. */
export type ThemeMode = 'light' | 'dark'

/** Color settings and active preset for one theme mode (light or dark). */
export interface ModeThemeSettings extends AppearanceColors {
  /** Last applied preset id for this mode, or 'custom' / '' after manual edits. */
  preset: string
}

/** Stock mode settings. */
export const DEFAULT_MODE_THEME: ModeThemeSettings = {
  accent: '',
  background: '',
  panel: '',
  input: '',
  text: '',
  border: '',
  preset: '',
}

export const DEFAULT_LIGHT_THEME: ModeThemeSettings = { ...DEFAULT_MODE_THEME }
export const DEFAULT_DARK_THEME: ModeThemeSettings = { ...DEFAULT_MODE_THEME }

/**
 * Durable appearance section. Color fields hold `#rrggbb` or `''` (stock);
 * the image field holds an IndexedDB record key (legacy records: an inline
 * data URL); numeric sliders hold finite numbers. Every field uses its
 * stock value as the default.
 */
export interface AppearanceSettings extends AppearanceColors {
  /** Schema version of the persisted settings record. */
  schemaVersion: number
  /** Master toggle; `false` retracts all DOM/token mutations while preserving saved settings & IndexedDB media. */
  enabled: boolean
  /** Performance degradation mode; `'auto'` follows system `prefers-reduced-transparency` / `prefers-reduced-motion`. */
  lowPowerMode: LowPowerMode
  /** Light mode theme configuration. */
  light: ModeThemeSettings
  /** Dark mode theme configuration. */
  dark: ModeThemeSettings
  /** IndexedDB key of the background image (legacy: inline data URL); '' clears it. */
  backgroundImage: string
  /** IndexedDB key of the background video; '' clears the video. */
  backgroundVideo: string
  /** Background media sizing mode ('cover' fills viewport, 'contain' fits whole media). */
  backgroundFit: BackgroundFit
  /** Background media horizontal focal point percentage, 0..100 (default 50). */
  backgroundPositionX: number
  /** Background media vertical focal point percentage, 0..100 (default 50). */
  backgroundPositionY: number
  /** The background image was analyzed as predominantly dark. */
  imageDark: boolean
  /** Background image layer opacity, 0..1. */
  backgroundOpacity: number
  /** Background image blur in px, 0..30. */
  backgroundBlur: number
  /** Bidirectional background readability veil, -1..1 (< 0 darkens with deep veil, 0 = none, > 0 lightens with white veil). */
  scrim: number
  /** UI surface opacity, 0..1 (1 = fully opaque surfaces). */
  surfaceAlpha: number
  /** Sidebar opacity, 0..1; 1 = fully opaque sidebar. */
  sidebarAlpha: number
  /** Modal dialog & settings panel opacity, 0..1; 1 = fully opaque modals. */
  modalAlpha: number
  /** Menu dropdown & popover opacity, 0..1; 1 = fully opaque menus & popovers. */
  popoverAlpha: number
  /** Composer input opacity, 0..1; 1 = follow surfaceAlpha. */
  inputAlpha: number
  /** Code block / inline code opacity, 0..1; 1 = follow surfaceAlpha. */
  codeAlpha: number
  /** Keep the sidebar fill opaque even when surfaceAlpha is below 1 (legacy mirror: sidebarAlpha === 1). */
  sidebarOpaque: boolean
  /** Glass blur in px added to the wallpaper blur, 0..20 (0 = no extra blur). */
  glassBlur: number
  /** Tint alpha of emphasized text chips (inline code), 0..0.45. */
  emphasisAlpha: number
  /** Last applied preset id, or 'custom' after manual edits (legacy mirror). */
  preset: string
}

/** Partial settings patch supporting partial light and dark mode theme updates. */
export type AppearanceSettingsPatch = Omit<Partial<AppearanceSettings>, 'light' | 'dark'> & {
  light?: Partial<ModeThemeSettings>
  dark?: Partial<ModeThemeSettings>
}

/** The section with every color role left stock and every effect off. */
export const DEFAULT_SETTINGS: AppearanceSettings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  enabled: true,
  lowPowerMode: 'auto',
  accent: '',
  background: '',
  panel: '',
  input: '',
  text: '',
  border: '',
  preset: '',
  light: { ...DEFAULT_LIGHT_THEME },
  dark: { ...DEFAULT_DARK_THEME },
  backgroundImage: '',
  backgroundVideo: '',
  backgroundFit: 'cover',
  backgroundPositionX: 50,
  backgroundPositionY: 50,
  imageDark: false,
  backgroundOpacity: 1,
  backgroundBlur: 0,
  scrim: 0,
  surfaceAlpha: 1,
  sidebarAlpha: 1,
  modalAlpha: 1,
  popoverAlpha: 1,
  inputAlpha: 1,
  codeAlpha: 1,
  sidebarOpaque: true,
  glassBlur: 0,
  emphasisAlpha: 0.22,
}

/** Number fields and their schema bounds, used to sanitize persisted input. */
const NUMERIC_BOUNDS: Record<string, { min: number; max: number }> = {
  backgroundPositionX: { min: 0, max: 100 },
  backgroundPositionY: { min: 0, max: 100 },
  backgroundOpacity: { min: 0, max: 1 },
  backgroundBlur: { min: 0, max: BACKGROUND_BLUR_MAX },
  scrim: { min: -1, max: 1 },
  surfaceAlpha: { min: 0, max: 1 },
  sidebarAlpha: { min: 0, max: 1 },
  modalAlpha: { min: 0, max: 1 },
  popoverAlpha: { min: 0, max: 1 },
  inputAlpha: { min: 0, max: 1 },
  codeAlpha: { min: 0, max: 1 },
  glassBlur: { min: 0, max: GLASS_BLUR_MAX },
  emphasisAlpha: { min: EMPHASIS_ALPHA_MIN, max: EMPHASIS_ALPHA_MAX },
}

/** Boolean fields, used to sanitize persisted input. */
const BOOLEAN_FIELDS = ['enabled', 'imageDark', 'sidebarOpaque'] as const

/** Canonicalize a hex color: lowercase, 3-digit expanded to 6-digit. */
function normalizeHex(value: string): string {
  if (value.length === 4) {
    const [, r, g, b] = value
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return value.toLowerCase()
}

/** Check if a valid 6-digit hex is dark using standard sRGB luminance weights. */
function isDarkHex(hex: string): boolean {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return false
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return (0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)) < 0.18
}

/** Sanitize one mode's theme settings object. */
export function sanitizeModeTheme(raw: unknown, fallback: ModeThemeSettings = DEFAULT_MODE_THEME): ModeThemeSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...fallback }
  }
  const source = raw as Record<string, unknown>
  const result: ModeThemeSettings = { ...fallback }
  for (const role of APPEARANCE_ROLES) {
    const value = source[role]
    if (typeof value === 'string' && (value === '' || /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value))) {
      result[role] = value === '' ? '' : normalizeHex(value)
    }
  }
  if (typeof source.preset === 'string') result.preset = source.preset
  return result
}

/**
 * Validate and coerce one parsed settings document against the schema, so
 * hand-edited or stale localStorage can never produce invalid CSS (e.g. a
 * string blur feeding `${value}px` or an alpha outside 0..1). Unknown fields
 * are dropped; every field that fails its check falls back to the default.
 * Legacy persisted `1`/`0` booleans (older checkbox writes) are coerced to
 * real booleans so existing users keep their settings.
 * @param raw - the parsed localStorage section, or any foreign value.
 * @param fallback - optional fallback values when omitted in `raw`.
 * @returns a complete, schema-valid settings section.
 */
export function sanitizeSettings(
  raw: unknown,
  fallback?: Partial<
    Pick<AppearanceSettings, 'enabled' | 'lowPowerMode' | 'backgroundFit' | 'backgroundPositionX' | 'backgroundPositionY'>
  >,
): AppearanceSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      ...DEFAULT_SETTINGS,
      light: { ...DEFAULT_LIGHT_THEME },
      dark: { ...DEFAULT_DARK_THEME },
    }
  }
  const source = raw as Record<string, unknown>
  const result: AppearanceSettings = {
    ...DEFAULT_SETTINGS,
    light: { ...DEFAULT_LIGHT_THEME },
    dark: { ...DEFAULT_DARK_THEME },
  }

  // 1. Sanitize top-level role colors and preset
  for (const role of APPEARANCE_ROLES) {
    const value = source[role]
    if (typeof value === 'string' && (value === '' || /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value))) {
      result[role] = value === '' ? '' : normalizeHex(value)
    }
  }
  if (typeof source.preset === 'string') {
    result.preset = source.preset
  }

  // 2. Sanitize dual-mode settings if present
  if (source.light !== undefined || source.dark !== undefined) {
    result.light = sanitizeModeTheme(source.light, DEFAULT_LIGHT_THEME)
    result.dark = sanitizeModeTheme(source.dark, DEFAULT_DARK_THEME)
  } else {
    // 3. Legacy migration: migrate flat settings into mode configurations
    const isDark = (result.background !== '' && isDarkHex(result.background))
      || DARK_PRESET_IDS.includes(result.preset)
    const legacyTheme: ModeThemeSettings = {
      accent: result.accent,
      background: result.background,
      panel: result.panel,
      input: result.input,
      text: result.text,
      border: result.border,
      preset: result.preset,
    }
    if (isDark) {
      result.dark = { ...legacyTheme }
      result.light = {
        ...DEFAULT_LIGHT_THEME,
        accent: result.accent !== '' ? result.accent : DEFAULT_LIGHT_THEME.accent,
      }
    } else {
      result.light = { ...legacyTheme }
      result.dark = {
        ...DEFAULT_DARK_THEME,
        accent: result.accent !== '' ? result.accent : DEFAULT_DARK_THEME.accent,
      }
    }
  }

  // 4. If top-level fields were not in source, keep them clean when dual-mode is present,
  // or mirror for legacy flat source.
  const hasDualSource = source.light !== undefined || source.dark !== undefined
  for (const role of APPEARANCE_ROLES) {
    if (source[role] === undefined) {
      result[role] = hasDualSource ? '' : (result.dark[role] || result.light[role])
    }
  }
  if (source.preset === undefined) {
    result.preset = hasDualSource ? '' : (result.dark.preset || result.light.preset)
  }
  // Clear legacy default accent mirror from pre-0.1.30 default settings so
  // upgraded default-theme users recover stock host brand & foreground tokens.
  if (
    hasDualSource
    && result.light.accent === ''
    && result.dark.accent === ''
    && result.accent === '#4176e6'
    && ['', 'default', 'custom'].includes(result.preset)
    && ['', 'default', 'custom'].includes(result.light.preset)
    && ['', 'default', 'custom'].includes(result.dark.preset)
  ) {
    result.accent = ''
  }

  const strings: Array<keyof AppearanceSettings> = ['backgroundImage', 'backgroundVideo']
  const index = result as unknown as Record<string, string | number | boolean>
  for (const field of strings) {
    const value = source[field]
    if (typeof value === 'string') index[field] = value
  }
  for (const [field, { min, max }] of Object.entries(NUMERIC_BOUNDS)) {
    const value = source[field]
    if (typeof value === 'number' && Number.isFinite(value)) {
      const clamped = Math.min(max, Math.max(min, value))
      index[field] = clamped === 0 ? 0 : clamped
    }
  }
  for (const field of BOOLEAN_FIELDS) {
    const value = source[field]
    if (typeof value === 'boolean') result[field] = value
    else if (value === 0) result[field] = false
    else if (value === 1) result[field] = true
  }
  if (source.enabled === undefined && typeof fallback?.enabled === 'boolean') {
    result.enabled = fallback.enabled
  }

  const lowPowerMode = source.lowPowerMode
  if (typeof lowPowerMode === 'string' && LOW_POWER_MODES.includes(lowPowerMode as LowPowerMode)) {
    result.lowPowerMode = lowPowerMode as LowPowerMode
  } else if (
    lowPowerMode === undefined
    && typeof fallback?.lowPowerMode === 'string'
    && LOW_POWER_MODES.includes(fallback.lowPowerMode)
  ) {
    result.lowPowerMode = fallback.lowPowerMode
  } else {
    result.lowPowerMode = 'auto'
  }

  const backgroundFit = source.backgroundFit
  if (typeof backgroundFit === 'string' && BACKGROUND_FITS.includes(backgroundFit as BackgroundFit)) {
    result.backgroundFit = backgroundFit as BackgroundFit
  } else if (
    backgroundFit === undefined
    && typeof fallback?.backgroundFit === 'string'
    && BACKGROUND_FITS.includes(fallback.backgroundFit)
  ) {
    result.backgroundFit = fallback.backgroundFit
  } else {
    result.backgroundFit = 'cover'
  }
  if (
    source.backgroundPositionX === undefined
    && typeof fallback?.backgroundPositionX === 'number'
    && Number.isFinite(fallback.backgroundPositionX)
    && fallback.backgroundPositionX >= 0
    && fallback.backgroundPositionX <= 100
  ) {
    result.backgroundPositionX = fallback.backgroundPositionX
  }
  if (
    source.backgroundPositionY === undefined
    && typeof fallback?.backgroundPositionY === 'number'
    && Number.isFinite(fallback.backgroundPositionY)
    && fallback.backgroundPositionY >= 0
    && fallback.backgroundPositionY <= 100
  ) {
    result.backgroundPositionY = fallback.backgroundPositionY
  }

  // Deterministic v1 -> v2 scrim migration: legacy v1 records lacked schemaVersion
  // and stored positive-only scrim whose dark-mode rendering used a dark veil.
  if (
    source.schemaVersion === undefined
    && typeof source.scrim === 'number'
    && Number.isFinite(source.scrim)
    && source.scrim > 0
  ) {
    const isLightActive = LIGHT_PRESET_IDS.includes(result.preset)
    const hasDarkConfig = (result.dark.background !== '' && isDarkHex(result.dark.background))
      || DARK_PRESET_IDS.includes(result.dark.preset)
      || DARK_PRESET_IDS.includes(result.preset)
      || (result.background !== '' && isDarkHex(result.background))
      || result.imageDark
    const isDarkBiased = !isLightActive && hasDarkConfig
    const clampedScrim = Math.min(1, source.scrim)
    result.scrim = isDarkBiased ? -clampedScrim : clampedScrim
  }
  result.schemaVersion = SETTINGS_SCHEMA_VERSION

  // Reconciliation for sidebarAlpha and sidebarOpaque (backward compatibility):
  const clampZeroSafe = (n: number): number => {
    const c = Math.min(1, Math.max(0, n))
    return c === 0 ? 0 : c
  }
  if (typeof source.sidebarAlpha === 'number' && Number.isFinite(source.sidebarAlpha)) {
    result.sidebarAlpha = clampZeroSafe(source.sidebarAlpha)
    result.sidebarOpaque = result.sidebarAlpha === 1
  } else if (source.sidebarOpaque === true) {
    result.sidebarAlpha = 1
    result.sidebarOpaque = true
  } else if (source.sidebarOpaque === false && typeof source.surfaceAlpha === 'number') {
    result.sidebarAlpha = Number.isFinite(source.surfaceAlpha) ? clampZeroSafe(source.surfaceAlpha) : 1
    result.sidebarOpaque = result.sidebarAlpha === 1
  } else {
    result.sidebarAlpha = 1
    result.sidebarOpaque = true
  }

  // Reconciliation for modalAlpha (defaults to 1 for readability):
  if (typeof source.modalAlpha === 'number' && Number.isFinite(source.modalAlpha)) {
    result.modalAlpha = clampZeroSafe(source.modalAlpha)
  } else {
    result.modalAlpha = 1
  }

  // Reconciliation for popoverAlpha (defaults to 1 for readability):
  if (typeof source.popoverAlpha === 'number' && Number.isFinite(source.popoverAlpha)) {
    result.popoverAlpha = clampZeroSafe(source.popoverAlpha)
  } else {
    result.popoverAlpha = 1
  }

  return result
}
