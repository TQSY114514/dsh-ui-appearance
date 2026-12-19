/** Color scheme & v2 appearance snapshot export/import: JSON format, validation, sanitization, backward compatibility. */
import { describe, expect, it } from 'vitest'
import {
  BACKGROUND_BLUR_MAX,
  DEFAULT_SETTINGS,
  EMPHASIS_ALPHA_MAX,
  GLASS_BLUR_MAX,
  type AppearanceSettings,
} from '../src/appearance-settings.ts'
import {
  type AppearanceVisualSettings,
  MATERIAL_PRESETS,
  SCHEME_VERSION,
  buildSnapshotObject,
  exportAppearanceSnapshot,
  exportColorScheme,
  parseAppearanceSnapshot,
  parseColorScheme,
} from '../src/client/color-scheme.ts'

const full = (partial: Partial<AppearanceSettings> = {}): AppearanceSettings => ({ ...DEFAULT_SETTINGS, ...partial })

const VISUAL_KEYS: ReadonlyArray<keyof AppearanceVisualSettings> = [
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
]

describe('MATERIAL_PRESETS', () => {
  it('defines solid, frosted, translucent, and clear material presets with exact alpha and blur values', () => {
    expect(MATERIAL_PRESETS.solid).toEqual({
      surfaceAlpha: 1,
      sidebarAlpha: 1,
      modalAlpha: 1,
      popoverAlpha: 1,
      inputAlpha: 1,
      codeAlpha: 1,
      glassBlur: 0,
    })
    expect(MATERIAL_PRESETS.frosted).toEqual({
      surfaceAlpha: 0.72,
      sidebarAlpha: 0.78,
      modalAlpha: 0.88,
      popoverAlpha: 0.92,
      inputAlpha: 0.78,
      codeAlpha: 0.76,
      glassBlur: 12,
    })
    expect(MATERIAL_PRESETS.translucent).toEqual({
      surfaceAlpha: 0.35,
      sidebarAlpha: 0.45,
      modalAlpha: 0.82,
      popoverAlpha: 0.9,
      inputAlpha: 0.55,
      codeAlpha: 0.45,
      glassBlur: 6,
    })
    expect(MATERIAL_PRESETS.clear).toEqual({
      surfaceAlpha: 0,
      sidebarAlpha: 0,
      modalAlpha: 0,
      popoverAlpha: 0,
      inputAlpha: 0,
      codeAlpha: 0,
      glassBlur: 5,
    })
  })
})

describe('exportColorScheme / buildSnapshotObject (v2)', () => {
  it('exports version 2 envelope with all 6 color roles and all 15 visual fields, excluding media and enabled', () => {
    const settings = full({
      enabled: false,
      accent: '#4176e6',
      background: '#101418',
      preset: 'midnight',
      backgroundImage: 'img-key-123',
      backgroundVideo: 'vid-key-456',
      imageDark: true,
      backgroundOpacity: 0.85,
      backgroundBlur: 8,
      scrim: -0.35,
      backgroundFit: 'contain',
      backgroundPositionX: 25,
      backgroundPositionY: 75,
      surfaceAlpha: 0.72,
      sidebarAlpha: 0.78,
      modalAlpha: 0.88,
      popoverAlpha: 0.92,
      inputAlpha: 0.78,
      codeAlpha: 0.76,
      glassBlur: 12,
      emphasisAlpha: 0.3,
      lowPowerMode: 'off',
    })

    const snapshot = buildSnapshotObject(settings)
    const exportedJson = exportColorScheme(settings)
    expect(exportAppearanceSnapshot).toBe(exportColorScheme)
    expect(parseAppearanceSnapshot).toBe(parseColorScheme)

    const parsed = JSON.parse(exportedJson) as Record<string, unknown> & {
      version: number
      colors: Record<string, string>
      appearance: Record<string, unknown>
    }
    expect(SCHEME_VERSION).toBe(2)
    expect(parsed).toEqual(snapshot)
    expect(parsed.version).toBe(2)
    expect(parsed.colors.accent).toBe('#4176e6')
    expect(parsed.colors.background).toBe('#101418')
    expect(Object.keys(parsed.colors)).toHaveLength(6)

    expect(Object.keys(parsed.appearance).sort()).toEqual([...VISUAL_KEYS].sort())
    expect(parsed.appearance).toEqual({
      backgroundOpacity: 0.85,
      backgroundBlur: 8,
      scrim: -0.35,
      backgroundFit: 'contain',
      backgroundPositionX: 25,
      backgroundPositionY: 75,
      surfaceAlpha: 0.72,
      sidebarAlpha: 0.78,
      modalAlpha: 0.88,
      popoverAlpha: 0.92,
      inputAlpha: 0.78,
      codeAlpha: 0.76,
      glassBlur: 12,
      emphasisAlpha: 0.3,
      lowPowerMode: 'off',
    })

    for (const forbidden of ['backgroundImage', 'backgroundVideo', 'imageDark', 'enabled']) {
      expect(forbidden in parsed).toBe(false)
      expect(forbidden in parsed.colors).toBe(false)
      expect(forbidden in parsed.appearance).toBe(false)
    }
  })

  it('exports both light and dark mode colors when customized', () => {
    const settings = full({
      light: { accent: '#d97706', background: '#fbfaf8', panel: '#f4f1ea', input: '#ffffff', text: '#292524', border: '#e7e5e4', preset: 'dawn' },
      dark: { accent: '#7c9cff', background: '#1b1e2c', panel: '#232737', input: '#202435', text: '#e6e9f4', border: '#343a52', preset: 'midnight' },
    })
    const parsed = JSON.parse(exportColorScheme(settings)) as {
      version: number
      colors: Record<string, string>
      light?: Record<string, string>
      dark?: Record<string, string>
    }
    expect(parsed.version).toBe(2)
    expect(parsed.light?.accent).toBe('#d97706')
    expect(parsed.light?.background).toBe('#fbfaf8')
    expect(parsed.dark?.accent).toBe('#7c9cff')
    expect(parsed.dark?.background).toBe('#1b1e2c')
  })

  it('exports empty per-mode roles as empty string without leaking top-level role fields', () => {
    const settings = full({
      accent: '#ff00aa',
      background: '#121212',
      light: { ...DEFAULT_SETTINGS.light, accent: '#224466', background: '' },
      dark: { ...DEFAULT_SETTINGS.dark, accent: '', background: '#0b0e14' },
    })

    const snapshot = buildSnapshotObject(settings)
    expect(snapshot.light.accent).toBe('#224466')
    expect(snapshot.light.background).toBe('')
    expect(snapshot.dark.accent).toBe('')
    expect(snapshot.dark.background).toBe('#0b0e14')
    expect(snapshot.colors.accent).toBe('#224466')
    expect(snapshot.colors.background).toBe('#0b0e14')

    const legacyFallback = buildSnapshotObject({
      ...DEFAULT_SETTINGS,
      accent: '#4176e6',
      light: undefined as unknown as AppearanceSettings['light'],
      dark: undefined as unknown as AppearanceSettings['dark'],
    })
    expect(legacyFallback.light.accent).toBe('#4176e6')
    expect(legacyFallback.dark.accent).toBe('#4176e6')
  })
})

describe('parseColorScheme / parseAppearanceSnapshot', () => {
  it('round-trips a v2 snapshot with colors, dual-mode colors, and all 15 visual fields', () => {
    const settings = full({
      light: { accent: '#d97706', background: '#fbfaf8', panel: '#f4f1ea', input: '#ffffff', text: '#292524', border: '#e7e5e4', preset: 'dawn' },
      dark: { accent: '#7c9cff', background: '#1b1e2c', panel: '#232737', input: '#202435', text: '#e6e9f4', border: '#343a52', preset: 'midnight' },
      backgroundOpacity: 0.65,
      backgroundBlur: 14,
      scrim: 0.45,
      backgroundFit: 'contain',
      backgroundPositionX: 10,
      backgroundPositionY: 90,
      surfaceAlpha: 0.5,
      sidebarAlpha: 0.6,
      modalAlpha: 0.85,
      popoverAlpha: 0.95,
      inputAlpha: 0.7,
      codeAlpha: 0.65,
      glassBlur: 10,
      emphasisAlpha: 0.35,
      lowPowerMode: 'on',
    })

    const roundTripped = parseAppearanceSnapshot(exportAppearanceSnapshot(settings))
    expect(roundTripped.version).toBe(2)
    expect(roundTripped.light?.accent).toBe('#d97706')
    expect(roundTripped.dark?.accent).toBe('#7c9cff')
    expect(roundTripped.accent).toBe('#7c9cff')
    expect(roundTripped.appearance).toEqual({
      backgroundOpacity: 0.65,
      backgroundBlur: 14,
      scrim: 0.45,
      backgroundFit: 'contain',
      backgroundPositionX: 10,
      backgroundPositionY: 90,
      surfaceAlpha: 0.5,
      sidebarAlpha: 0.6,
      modalAlpha: 0.85,
      popoverAlpha: 0.95,
      inputAlpha: 0.7,
      codeAlpha: 0.65,
      glassBlur: 10,
      emphasisAlpha: 0.35,
      lowPowerMode: 'on',
    })
  })

  it('clamps out-of-range numbers, coerces invalid enums, keeps only present visual keys, and drops unknown/media fields', () => {
    const result = parseColorScheme(JSON.stringify({
      version: 2,
      colors: { accent: '#4176e6' },
      appearance: {
        backgroundOpacity: 5,
        backgroundBlur: 999,
        scrim: -4,
        backgroundFit: 'stretch',
        backgroundPositionX: -10,
        backgroundPositionY: 180,
        surfaceAlpha: '0.5',
        sidebarAlpha: -0.2,
        glassBlur: GLASS_BLUR_MAX + 15,
        emphasisAlpha: 2,
        lowPowerMode: 'turbo',
        backgroundImage: 'evil-img',
        backgroundVideo: 'evil-vid',
        imageDark: true,
        enabled: false,
        sidebarOpaque: false,
        unknownSetting: 'ignored',
      },
    }))

    expect(result.version).toBe(2)
    expect(result.appearance).toEqual({
      backgroundOpacity: 1,
      backgroundBlur: BACKGROUND_BLUR_MAX,
      scrim: -1,
      backgroundFit: 'cover',
      backgroundPositionX: 0,
      backgroundPositionY: 100,
      surfaceAlpha: DEFAULT_SETTINGS.surfaceAlpha,
      sidebarAlpha: 0,
      glassBlur: GLASS_BLUR_MAX,
      emphasisAlpha: EMPHASIS_ALPHA_MAX,
      lowPowerMode: 'auto',
    })
    expect('modalAlpha' in (result.appearance ?? {})).toBe(false)
    expect('popoverAlpha' in (result.appearance ?? {})).toBe(false)
    expect('backgroundImage' in (result.appearance ?? {})).toBe(false)
    expect('backgroundVideo' in (result.appearance ?? {})).toBe(false)
    expect('imageDark' in (result.appearance ?? {})).toBe(false)
    expect('enabled' in (result.appearance ?? {})).toBe(false)
    expect('unknownSetting' in (result.appearance ?? {})).toBe(false)
  })

  it('keeps positive scrim as positive in v2 without triggering v1 dark-bias migration', () => {
    const result = parseColorScheme(JSON.stringify({
      version: 2,
      dark: { background: '#10141c' },
      appearance: { scrim: 0.4 },
    }))
    expect(result.appearance?.scrim).toBe(0.4)
  })

  it('rejects a non-object appearance section', () => {
    for (const invalidAppearance of [null, [], 'frosted', 42, true]) {
      expect(() => parseColorScheme(JSON.stringify({
        version: 2,
        colors: { accent: '#4176e6' },
        appearance: invalidAppearance,
      }))).toThrow(/appearance/)
    }
  })

  it('maintains full v1 backward compatibility with appearance omitted', () => {
    const colors = parseColorScheme(JSON.stringify({
      version: 1,
      colors: { accent: '#4176e6', background: '', panel: '#203040' },
    }))
    expect(colors.version).toBe(1)
    expect(colors.accent).toBe('#4176e6')
    expect(colors.background).toBe('')
    expect(colors.panel).toBe('#203040')
    expect(colors.appearance).toBeUndefined()
  })

  it('accepts dual-mode v1 scheme with light and dark sub-sections', () => {
    const result = parseColorScheme(JSON.stringify({
      version: 1,
      light: { accent: '#d97706', background: '#fbfaf8' },
      dark: { accent: '#7c9cff', background: '#1b1e2c' },
    }))
    expect(result.version).toBe(1)
    expect(result.light?.accent).toBe('#d97706')
    expect(result.light?.background).toBe('#fbfaf8')
    expect(result.dark?.accent).toBe('#7c9cff')
    expect(result.dark?.background).toBe('#1b1e2c')
    expect(result.appearance).toBeUndefined()
  })

  it('ignores unknown roles', () => {
    const colors = parseColorScheme(JSON.stringify({
      version: 1,
      colors: { accent: '#4176e6', nonsense: '#000000' },
    })) as Record<string, string>
    expect(colors.accent).toBe('#4176e6')
    expect(colors.nonsense).toBeUndefined()
  })

  it('rejects malformed JSON', () => {
    expect(() => parseColorScheme('{not json')).toThrow(/JSON/)
  })

  it('rejects a non-object root or colors', () => {
    expect(() => parseColorScheme('[1,2]')).toThrow(/root/)
    expect(() => parseColorScheme('{"version":1,"colors":"x"}')).toThrow(/colors/)
    expect(() => parseColorScheme('{"version":1}')).toThrow(/colors/)
  })

  it('rejects an invalid role color value', () => {
    expect(() => parseColorScheme(JSON.stringify({ version: 1, colors: { accent: 'red' } })))
      .toThrow(/invalid color/)
  })

  it('rejects unsupported scheme versions in parseColorScheme and parseAppearanceSnapshot', () => {
    for (const badVersion of [0, 3, 99, 1.5, '2', null]) {
      const payload = JSON.stringify({ version: badVersion, colors: { accent: '#4176e6' } })
      expect(() => parseColorScheme(payload)).toThrow(/unsupported scheme version/)
      expect(() => parseAppearanceSnapshot(payload)).toThrow(/unsupported scheme version/)
    }
  })
})
