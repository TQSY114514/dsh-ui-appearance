/** Persistence sanitizer: schema validation and clamping of stored settings. */
import { describe, expect, it } from 'vitest'
import {
  BACKGROUND_BLUR_MAX, BACKGROUND_FITS, DEFAULT_SETTINGS, EMPHASIS_ALPHA_MAX, SETTINGS_SCHEMA_VERSION, sanitizeSettings,
} from '../src/appearance-settings.ts'

describe('sanitizeSettings', () => {
  it('returns the defaults for a non-object input', () => {
    for (const raw of [null, undefined, 'nope', 42, [], true]) {
      expect(sanitizeSettings(raw)).toEqual(DEFAULT_SETTINGS)
    }
  })

  it('keeps a complete valid section untouched', () => {
    const valid = {
      ...DEFAULT_SETTINGS,
      accent: '#4176e6', text: '#111111',
      backgroundOpacity: 0.5, backgroundBlur: 12, scrim: 0.4, surfaceAlpha: 0.8, glassBlur: 8,
      sidebarOpaque: true, preset: 'midnight',
    }
    expect(sanitizeSettings(valid)).toEqual(valid)
  })

  it('drops invalid role colors and normalizes case', () => {
    const sanitized = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      accent: '#FFAA00', background: 'not-a-color', panel: '#abc', text: 42,
    })
    expect(sanitized.accent).toBe('#ffaa00')
    expect(sanitized.panel).toBe('#aabbcc')
    expect(sanitized.background).toBe('')
    expect(sanitized.text).toBe('')
  })

  it('clamps numbers to the schema bounds', () => {
    const sanitized = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      backgroundOpacity: 5, scrim: -2.5, surfaceAlpha: Number.NaN,
      backgroundBlur: 999, glassBlur: -3, emphasisAlpha: 9,
      inputAlpha: 5, codeAlpha: -1,
      sidebarAlpha: 2, modalAlpha: -0.5, popoverAlpha: 1.5,
      backgroundPositionX: -10, backgroundPositionY: 150,
    })
    expect(sanitized.backgroundOpacity).toBe(1)
    expect(sanitized.scrim).toBe(-1)
    expect(sanitized.surfaceAlpha).toBe(DEFAULT_SETTINGS.surfaceAlpha)
    expect(sanitized.backgroundBlur).toBe(BACKGROUND_BLUR_MAX)
    expect(sanitized.glassBlur).toBe(0)
    expect(sanitized.emphasisAlpha).toBe(EMPHASIS_ALPHA_MAX)
    expect(sanitized.inputAlpha).toBe(1)
    expect(sanitized.codeAlpha).toBe(0)
    expect(sanitized.sidebarAlpha).toBe(1)
    expect(sanitized.modalAlpha).toBe(0)
    expect(sanitized.popoverAlpha).toBe(1)
    expect(sanitized.backgroundPositionX).toBe(0)
    expect(sanitized.backgroundPositionY).toBe(100)

    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, scrim: 2.5 }).scrim).toBe(1)
  })

  it('rejects non-number numerics instead of feeding them into CSS', () => {
    const sanitized = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      backgroundBlur: '30px', glassBlur: '8', backgroundOpacity: '0.5',
    })
    expect(sanitized.backgroundBlur).toBe(DEFAULT_SETTINGS.backgroundBlur)
    expect(sanitized.glassBlur).toBe(DEFAULT_SETTINGS.glassBlur)
    expect(sanitized.backgroundOpacity).toBe(DEFAULT_SETTINGS.backgroundOpacity)
  })

  it('coerces legacy 1/0 booleans and reconciles sidebarAlpha and modalAlpha', () => {
    const sanitized = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      sidebarOpaque: 1, imageDark: 0,
    })
    expect(sanitized.sidebarOpaque).toBe(true)
    expect(sanitized.sidebarAlpha).toBe(1)
    expect(sanitized.modalAlpha).toBe(1)
    expect(sanitized.imageDark).toBe(false)

    // Legacy record with sidebarOpaque: false and surfaceAlpha: 0.6 migrates sidebarAlpha
    const legacyTranslucent = sanitizeSettings({
      surfaceAlpha: 0.6,
      sidebarOpaque: false,
    })
    expect(legacyTranslucent.sidebarAlpha).toBe(0.6)
    expect(legacyTranslucent.sidebarOpaque).toBe(false)
    expect(legacyTranslucent.modalAlpha).toBe(1)
    expect(legacyTranslucent.popoverAlpha).toBe(1)
  })

  it('drops unknown fields and keeps known strings', () => {
    const sanitized = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      backgroundImage: 'data:image/png;base64,AAAA',
      backgroundVideo: 'key-1', preset: 'ocean', hackerField: 'x',
    })
    expect(sanitized.backgroundImage).toBe('data:image/png;base64,AAAA')
    expect(sanitized.backgroundVideo).toBe('key-1')
    expect(sanitized.preset).toBe('ocean')
    expect('hackerField' in sanitized).toBe(false)
  })

  it('migrates legacy flat settings into mode-specific configurations', () => {
    const legacyDark = sanitizeSettings({
      accent: '#7c9cff',
      background: '#1b1e2c',
      panel: '#232737',
      preset: 'midnight',
    })
    expect(legacyDark.dark.accent).toBe('#7c9cff')
    expect(legacyDark.dark.background).toBe('#1b1e2c')
    expect(legacyDark.dark.panel).toBe('#232737')
    expect(legacyDark.dark.preset).toBe('midnight')
    expect(legacyDark.light.accent).toBe('#7c9cff')
    expect(legacyDark.light.background).toBe('')

    const legacyLight = sanitizeSettings({
      accent: '#0284c7',
      background: '#f0f9ff',
      panel: '#e0f2fe',
      preset: 'sky',
    })
    expect(legacyLight.light.accent).toBe('#0284c7')
    expect(legacyLight.light.background).toBe('#f0f9ff')
    expect(legacyLight.light.preset).toBe('sky')
    expect(legacyLight.dark.accent).toBe('#0284c7')
    expect(legacyLight.dark.background).toBe('')
  })

  it('sanitizes independent light and dark configurations', () => {
    const dual = sanitizeSettings({
      light: { accent: '#d97706', background: '#fbfaf8', preset: 'dawn' },
      dark: { accent: '#7c9cff', background: '#1b1e2c', preset: 'midnight' },
    })
    expect(dual.light.accent).toBe('#d97706')
    expect(dual.light.background).toBe('#fbfaf8')
    expect(dual.light.preset).toBe('dawn')
    expect(dual.dark.accent).toBe('#7c9cff')
    expect(dual.dark.background).toBe('#1b1e2c')
    expect(dual.dark.preset).toBe('midnight')
  })

  it('does not contaminate top-level role fields across modes when dual-mode source is present', () => {
    const sanitized = sanitizeSettings({
      light: { text: '#000000', preset: 'dawn' },
      dark: { text: '', preset: 'default' },
    })
    expect(sanitized.light.text).toBe('#000000')
    expect(sanitized.dark.text).toBe('')
    expect(sanitized.text).toBe('')
  })

  it('strips legacy invert flags and clears stale default #4176e6 top-level mirror in dual-mode default configs', () => {
    const legacyDefault = sanitizeSettings({
      accent: '#4176e6',
      preset: 'default',
      light: { accent: '', preset: 'default', invert: { accent: true, background: true } },
      dark: { accent: '', preset: '', invert: { accent: false, background: true } },
    })
    expect(legacyDefault.accent).toBe('')
    expect('invert' in legacyDefault.light).toBe(false)
    expect('invert' in legacyDefault.dark).toBe(false)

    // Genuinely customized #4176e6 inside a mode or non-default preset stays intact.
    const explicitModeAccent = sanitizeSettings({
      accent: '#4176e6',
      preset: 'custom',
      light: { accent: '#4176e6', preset: 'custom' },
      dark: { accent: '', preset: '' },
    })
    expect(explicitModeAccent.light.accent).toBe('#4176e6')
    expect(explicitModeAccent.accent).toBe('#4176e6')

    const customTopAccent = sanitizeSettings({
      accent: '#ff00aa',
      preset: '',
      light: { accent: '', preset: '' },
      dark: { accent: '', preset: '' },
    })
    expect(customTopAccent.accent).toBe('#ff00aa')

    // Upgraded dual-mode custom preset where another role was edited (e.g. panel)
    // while both modes kept accent unset must also drop the legacy #4176e6 residue.
    const legacyCustomOtherRole = sanitizeSettings({
      accent: '#4176e6',
      preset: 'custom',
      light: { accent: '', preset: '' },
      dark: { accent: '', panel: '#203040', preset: 'custom' },
    })
    expect(legacyCustomOtherRole.accent).toBe('')
    expect(legacyCustomOtherRole.dark.panel).toBe('#203040')
  })

  it('defaults enabled to true and lowPowerMode to auto, and validates persisted values', () => {
    expect(DEFAULT_SETTINGS.enabled).toBe(true)
    expect(DEFAULT_SETTINGS.lowPowerMode).toBe('auto')

    expect(sanitizeSettings({ enabled: false }).enabled).toBe(false)
    expect(sanitizeSettings({ enabled: 0 }).enabled).toBe(false)
    expect(sanitizeSettings({ enabled: 1 }).enabled).toBe(true)
    expect(sanitizeSettings({ enabled: 'invalid' }).enabled).toBe(true)
    expect(sanitizeSettings({}).enabled).toBe(true)

    expect(sanitizeSettings({ lowPowerMode: 'auto' }).lowPowerMode).toBe('auto')
    expect(sanitizeSettings({ lowPowerMode: 'on' }).lowPowerMode).toBe('on')
    expect(sanitizeSettings({ lowPowerMode: 'off' }).lowPowerMode).toBe('off')
    expect(sanitizeSettings({ lowPowerMode: 'extreme' }).lowPowerMode).toBe('auto')
    expect(sanitizeSettings({ lowPowerMode: 123 }).lowPowerMode).toBe('auto')
  })

  it('preserves fallback values only when omitted on a valid object', () => {
    // Omitted keys in an older-client write preserve fallback values
    const fromOlder = sanitizeSettings(
      { accent: '#123456' },
      {
        enabled: false,
        lowPowerMode: 'on',
        backgroundFit: 'contain',
        backgroundPositionX: 0,
        backgroundPositionY: 100,
      },
    )
    expect(fromOlder.accent).toBe('#123456')
    expect(fromOlder.enabled).toBe(false)
    expect(fromOlder.lowPowerMode).toBe('on')
    expect(fromOlder.backgroundFit).toBe('contain')
    expect(fromOlder.backgroundPositionX).toBe(0)
    expect(fromOlder.backgroundPositionY).toBe(100)

    // Explicit valid values override fallback
    const explicitValid = sanitizeSettings(
      {
        enabled: true,
        lowPowerMode: 'off',
        backgroundFit: 'cover',
        backgroundPositionX: 25,
        backgroundPositionY: 75,
      },
      {
        enabled: false,
        lowPowerMode: 'on',
        backgroundFit: 'contain',
        backgroundPositionX: 0,
        backgroundPositionY: 100,
      },
    )
    expect(explicitValid.enabled).toBe(true)
    expect(explicitValid.lowPowerMode).toBe('off')
    expect(explicitValid.backgroundFit).toBe('cover')
    expect(explicitValid.backgroundPositionX).toBe(25)
    expect(explicitValid.backgroundPositionY).toBe(75)

    // Explicit invalid values reset to schema defaults instead of using fallback
    const explicitInvalid = sanitizeSettings(
      {
        enabled: 'nope',
        lowPowerMode: 'extreme',
        backgroundFit: 'stretch',
        backgroundPositionX: '25%',
        backgroundPositionY: Number.NaN,
      },
      {
        enabled: false,
        lowPowerMode: 'on',
        backgroundFit: 'contain',
        backgroundPositionX: 0,
        backgroundPositionY: 100,
      },
    )
    expect(explicitInvalid.enabled).toBe(true)
    expect(explicitInvalid.lowPowerMode).toBe('auto')
    expect(explicitInvalid.backgroundFit).toBe('cover')
    expect(explicitInvalid.backgroundPositionX).toBe(50)
    expect(explicitInvalid.backgroundPositionY).toBe(50)

    // Invalid fallback values also default cleanly when omitted in raw
    const invalidFallback = sanitizeSettings(
      {},
      {
        backgroundFit: 'stretch' as 'cover',
        backgroundPositionX: -10,
        backgroundPositionY: Number.NaN,
      },
    )
    expect(invalidFallback.backgroundFit).toBe('cover')
    expect(invalidFallback.backgroundPositionX).toBe(50)
    expect(invalidFallback.backgroundPositionY).toBe(50)

    // Non-object inputs ignore fallback and return defaults
    for (const nonObj of [null, undefined, 'bad', 42, [], false]) {
      const result = sanitizeSettings(nonObj, {
        enabled: false,
        lowPowerMode: 'on',
        backgroundFit: 'contain',
        backgroundPositionX: 0,
        backgroundPositionY: 100,
      })
      expect(result.enabled).toBe(true)
      expect(result.lowPowerMode).toBe('auto')
      expect(result.backgroundFit).toBe('cover')
      expect(result.backgroundPositionX).toBe(50)
      expect(result.backgroundPositionY).toBe(50)
    }
  })

  it('validates schemaVersion, backgroundFit, and backgroundPositionX/Y defaults and bounds', () => {
    expect(SETTINGS_SCHEMA_VERSION).toBe(2)
    expect(BACKGROUND_FITS).toEqual(['cover', 'contain'])
    expect(DEFAULT_SETTINGS.schemaVersion).toBe(2)
    expect(DEFAULT_SETTINGS.backgroundFit).toBe('cover')
    expect(DEFAULT_SETTINGS.backgroundPositionX).toBe(50)
    expect(DEFAULT_SETTINGS.backgroundPositionY).toBe(50)

    expect(sanitizeSettings({ schemaVersion: 1 }).schemaVersion).toBe(2)
    expect(sanitizeSettings({}).schemaVersion).toBe(2)

    expect(sanitizeSettings({ backgroundFit: 'cover' }).backgroundFit).toBe('cover')
    expect(sanitizeSettings({ backgroundFit: 'contain' }).backgroundFit).toBe('contain')
    expect(sanitizeSettings({ backgroundFit: 'fill' }).backgroundFit).toBe('cover')
    expect(sanitizeSettings({ backgroundFit: 99 }).backgroundFit).toBe('cover')

    const positioned = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      backgroundPositionX: 25,
      backgroundPositionY: 75,
    })
    expect(positioned.backgroundPositionX).toBe(25)
    expect(positioned.backgroundPositionY).toBe(75)

    const invalidPos = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      backgroundPositionX: '25%',
      backgroundPositionY: Number.POSITIVE_INFINITY,
    })
    expect(invalidPos.backgroundPositionX).toBe(50)
    expect(invalidPos.backgroundPositionY).toBe(50)
  })

  it('migrates legacy v1 scrim deterministically based on dark/light bias and leaves v2 untouched', () => {
    // Dark-biased legacy v1 configs flip positive scrim to negative
    const darkPreset = sanitizeSettings({
      scrim: 0.4,
      light: { preset: '' },
      dark: { preset: 'midnight' },
    })
    expect(darkPreset.scrim).toBe(-0.4)
    expect(darkPreset.schemaVersion).toBe(2)

    const darkBg = sanitizeSettings({
      scrim: 0.6,
      light: { background: '' },
      dark: { background: '#10141c' },
    })
    expect(darkBg.scrim).toBe(-0.6)

    const legacyFlatDark = sanitizeSettings({
      scrim: 2.5,
      background: '#0b0e14',
    })
    expect(legacyFlatDark.scrim).toBe(-1)

    const legacyFlatPreset = sanitizeSettings({
      scrim: 0.35,
      preset: 'ocean',
    })
    expect(legacyFlatPreset.scrim).toBe(-0.35)

    // Dual-mode with both light & dark populated (without explicit active light preset)
    // migrates positive scrim to negative so dark mode does not flip into a white veil
    const dualBothPopulated = sanitizeSettings({
      scrim: 0.4,
      light: { preset: 'dawn' },
      dark: { preset: 'midnight' },
    })
    expect(dualBothPopulated.scrim).toBe(-0.4)

    const dualBgBothPopulated = sanitizeSettings({
      scrim: 0.5,
      preset: 'custom',
      light: { background: '#f8fafc' },
      dark: { background: '#10141c' },
    })
    expect(dualBgBothPopulated.scrim).toBe(-0.5)

    // imageDark: true with neutral colors migrates positive scrim to negative
    const darkImageNeutral = sanitizeSettings({
      scrim: 0.45,
      imageDark: true,
    })
    expect(darkImageNeutral.scrim).toBe(-0.45)

    // Explicit light-active preset or light-only config keeps positive scrim
    const explicitLightPreset = sanitizeSettings({
      scrim: 0.4,
      preset: 'dawn',
      light: { preset: 'dawn' },
      dark: { preset: 'midnight' },
    })
    expect(explicitLightPreset.scrim).toBe(0.4)

    const lightOnlyPreset = sanitizeSettings({
      scrim: 0.4,
      light: { preset: 'dawn' },
    })
    expect(lightOnlyPreset.scrim).toBe(0.4)

    const lightOnlyBg = sanitizeSettings({
      scrim: 0.5,
      light: { background: '#f8fafc' },
    })
    expect(lightOnlyBg.scrim).toBe(0.5)

    const neutralLegacy = sanitizeSettings({ scrim: 0.4 })
    expect(neutralLegacy.scrim).toBe(0.4)

    // Non-positive v1 scrim is never flipped
    expect(sanitizeSettings({ scrim: 0, dark: { preset: 'midnight' } }).scrim).toBe(0)
    expect(sanitizeSettings({ scrim: -0.3, dark: { preset: 'midnight' } }).scrim).toBe(-0.3)

    // Explicit v2 config preserves positive scrim even with dark preset or imageDark
    const v2Explicit = sanitizeSettings({
      schemaVersion: 2,
      scrim: 0.4,
      light: { preset: '' },
      dark: { preset: 'midnight' },
    })
    expect(v2Explicit.scrim).toBe(0.4)
    expect(v2Explicit.schemaVersion).toBe(2)

    const v2ExplicitImageDark = sanitizeSettings({
      schemaVersion: 2,
      scrim: 0.4,
      imageDark: true,
    })
    expect(v2ExplicitImageDark.scrim).toBe(0.4)
    expect(v2ExplicitImageDark.schemaVersion).toBe(2)
  })

  it('normalizes negative zero (-0) numeric fields to +0', () => {
    const sanitized = sanitizeSettings({
      backgroundOpacity: -0,
      backgroundBlur: -0,
      scrim: -0,
      surfaceAlpha: -0,
      glassBlur: -0,
      emphasisAlpha: -0,
      inputAlpha: -0,
      codeAlpha: -0,
      sidebarAlpha: -0,
      modalAlpha: -0,
      popoverAlpha: -0,
      backgroundPositionX: -0,
      backgroundPositionY: -0,
    })

    for (const field of [
      'backgroundOpacity',
      'backgroundBlur',
      'scrim',
      'surfaceAlpha',
      'glassBlur',
      'emphasisAlpha',
      'inputAlpha',
      'codeAlpha',
      'sidebarAlpha',
      'modalAlpha',
      'popoverAlpha',
      'backgroundPositionX',
      'backgroundPositionY',
    ] as const) {
      expect(Object.is(sanitized[field], 0)).toBe(true)
    }
  })
})
