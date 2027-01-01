/**
 * The Appearance customizer section registered into the `settings.section` slot:
 * master power switch, light/dark mode tabs, preset chips, six color pickers,
 * background upload/drop zone with opacity and blur sliders, low-power mode
 * control, interface transparency/glass sliders, and color-scheme import/export.
 * All writes go through the injected face; the store round-trip reconciles.
 */
import { useEffect, useRef, useState } from 'react'
import { ColorField, Slider } from './AppearanceControls.tsx'
import { useBackgroundLoader } from './useBackgroundLoader.tsx'
import { derivePalette } from './image.ts'
import clsx from 'clsx'
import {
  IconPersonalizationOutline16,
  IconPersonalizationOutlineMedium,
  IconPersonalizationOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import {
  APPEARANCE_ROLES, DEFAULT_SETTINGS, BACKGROUND_FITS, LOW_POWER_MODES,
  type AppearanceRole, type AppearanceSettings, type AppearanceSettingsPatch, type ThemeMode,
} from '../appearance-settings.ts'
import { formatHex, parseHex } from './color.ts'
import {
  exportColorScheme, parseColorScheme,
  type AppearanceVisualSettings,
} from './color-scheme.ts'
import { useSavedPresets } from './SavedPresets.tsx'
import {
  LIGHT_PRESETS, DARK_PRESETS,
  BACKGROUND_BLUR_MAX, EMPHASIS_ALPHA_MAX, EMPHASIS_ALPHA_MIN, GLASS_BLUR_MAX,
} from './tokens.ts'
import type { AppearanceKey } from './locales.ts'
import type { createAppearanceRowStore } from './settings-store.ts'
import css from './AppearanceCustomizerRow.module.css'

/** Injected business face: the section's whole write path. */
export interface AppearanceCustomizerInjected {
  /** Update one settings field (optimistic + debounced persistence). */
  set: (field: keyof AppearanceSettings, value: string | number | boolean) => void
  /** Merge a partial settings patch atomically and flush immediately. */
  applyPatch?: (partial: AppearanceSettingsPatch) => void
  /** Update one role color in a specific mode (light or dark). */
  setModeRole?: (mode: ThemeMode, role: AppearanceRole, value: string) => void
  /** Set or clear the background image (null removes it). */
  setImage: (image: { url: string; imageDark: boolean } | null) => boolean
  /** Set or clear the background video by its IndexedDB record key. */
  setVideo: (key: string | null) => boolean
  /** Check the latest persisted background even before a storage event arrives. */
  backgroundMatches: (image: string, video: string) => boolean
  /** Collect an unpublished record after an interrupted save. */
  discardMedia: (kind: 'image' | 'video', key: string) => void
  /** Apply one shipped preset to a specific mode. */
  applyModePreset?: (mode: ThemeMode, id: string) => void
  /** Apply a batch of role colors to a specific mode in one write. */
  applyModeColors?: (mode: ThemeMode, colors: Partial<Record<AppearanceRole, string>>) => void
  /** Reset one mode's settings to default. */
  resetMode?: (mode: ThemeMode) => void
  /** Apply one shipped preset (colors only). */
  applyPreset: (id: string) => void
  /** Apply a batch of role colors in one write (scheme import). */
  applyColors: (colors: Partial<Record<AppearanceRole, string>>) => void
  /** Restore every setting to its stock value. */
  resetAll: () => void
  undo: () => void
}

/** Full component props: runtime share + store share + locale seat + injected face. */
export type AppearanceCustomizerComponentProps =
  PropsRuntime<'settings.section' | 'settings.general.item'> & PropsStore<ReturnType<typeof createAppearanceRowStore>>
  & PropsLocale<'settings.appearance'> & AppearanceCustomizerInjected

/** Stock display color per role and mode, shown when the role is unset
 * so the swatch always mirrors what the theme actually uses. */
const STOCK_ROLE_COLORS: Record<ThemeMode, Record<AppearanceRole, string>> = {
  light: {
    accent: '#4176e6',
    background: '#ffffff',
    panel: '#ffffff',
    input: '#ffffff',
    text: '#0f1115',
    border: '#d9dde3',
  },
  dark: {
    accent: '#4176e6',
    background: '#151517',
    panel: '#232324',
    input: '#2c2c2e',
    text: '#fafaf9',
    border: '#333338',
  },
}

/**
 * Personalization icon adapter: DSH >= 0.1.7-rc.1 replaced size-suffixed
 * icon exports (`IconPersonalizationOutline16`) with weight-suffixed ones
 * (`IconPersonalizationOutlineRegular` / `IconPersonalizationOutlineMedium`).
 * Resolve whichever the host provides and fall back to an inline SVG so the
 * row never crashes under a future host icon rename.
 */
function PersonalizationIcon() {
  const Icon = IconPersonalizationOutlineRegular
    ?? IconPersonalizationOutlineMedium
    ?? IconPersonalizationOutline16
  if (typeof Icon === 'function') return <Icon size={16} />
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <circle cx="6" cy="6.5" r="0.8" fill="currentColor" />
      <circle cx="10" cy="6.5" r="0.8" fill="currentColor" />
      <circle cx="8" cy="10" r="0.8" fill="currentColor" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  )
}

/** 3x3 focal point percentage stops for background media positioning. */
const FOCAL_STOPS = [0, 50, 100] as const

/** Whether the host document currently activates dark mode. */
function detectHostDark(): boolean {
  if (typeof document === 'undefined') return false
  return document.body?.hasAttribute('data-ds-dark-theme')
    || document.documentElement?.hasAttribute('data-ds-dark-theme')
    || (document.documentElement?.getAttribute('data-theme') === 'dark')
}

/** Whether the OS/browser currently prefers reduced motion or reduced transparency. */
function detectSystemReduced(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return Boolean(
    window.matchMedia('(prefers-reduced-motion: reduce)')?.matches
    || window.matchMedia('(prefers-reduced-transparency: reduce)')?.matches,
  )
}

/**
 * Render the appearance customizer row.
 * @param props - composed slot props.
 * @returns the row element tree.
 */
export function AppearanceCustomizerRow({
  t, useStore, set, applyPatch, setModeRole, setImage, setVideo, backgroundMatches, discardMedia,
  applyModePreset, applyModeColors, resetMode,
  applyPreset, applyColors, resetAll, undo,
}: AppearanceCustomizerComponentProps) {
  const settings = useStore(s => s.settings)
  const canUndo = useStore(s => s.canUndo)
  const [undoAt, setUndoAt] = useState<'theme' | 'snapshot' | 'reset'>('theme')
  const videoPlaybackError = useStore(s => s.videoPlaybackError)
  const [schemeOpen, setSchemeOpen] = useState(false)
  const [schemeDraft, setSchemeDraft] = useState('')
  const [schemeError, setSchemeError] = useState(false)
  const [exported, setExported] = useState(false)
  const exportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => () => {
    if (exportTimerRef.current !== null) clearTimeout(exportTimerRef.current)
  }, [])

  const [hostDarkMode, setHostDarkMode] = useState(detectHostDark)
  const currentHostMode: ThemeMode = hostDarkMode ? 'dark' : 'light'
  const [activeMode, setActiveMode] = useState<ThemeMode>(() => (detectHostDark() ? 'dark' : 'light'))
  const [systemReduced, setSystemReduced] = useState(detectSystemReduced)

  useEffect(() => {
    const update = (): void => { setHostDarkMode(detectHostDark()) }
    const observer = new MutationObserver(update)
    if (document.body) {
      observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'data-theme', 'class'] })
    }
    if (document.documentElement) {
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'data-theme', 'class'] })
    }
    const mql = window.matchMedia?.('(prefers-color-scheme: dark)')
    mql?.addEventListener?.('change', update)
    return () => {
      observer.disconnect()
      mql?.removeEventListener?.('change', update)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const update = (): void => { setSystemReduced(detectSystemReduced()) }
    const motionMql = window.matchMedia('(prefers-reduced-motion: reduce)')
    const transparencyMql = window.matchMedia('(prefers-reduced-transparency: reduce)')
    motionMql?.addEventListener?.('change', update)
    transparencyMql?.addEventListener?.('change', update)
    return () => {
      motionMql?.removeEventListener?.('change', update)
      transparencyMql?.removeEventListener?.('change', update)
    }
  }, [])

  // Keep the edited mode in sync with the host's actual theme mode so the
  // palette swatches always reflect the colors currently on screen. The user
  // can still manually switch tabs to edit the other mode; this only fires
  // when the host genuinely changes (light <-> dark / follow-system).
  useEffect(() => {
    setActiveMode(hostDarkMode ? 'dark' : 'light')
  }, [hostDarkMode])

  const currentModeTheme = settings[activeMode] ?? (activeMode === 'light' ? settings.light : settings.dark)
  const activePreset = currentModeTheme?.preset || (activeMode === 'dark' ? settings.preset : '')
  const presetsCatalog = activeMode === 'light' ? LIGHT_PRESETS : DARK_PRESETS

  const applyWallpaperPalette = (accentHex: string, isDark: boolean): void => {
    const currentSettings = settingsRef.current
    const targetMode: ThemeMode = isDark ? 'dark' : 'light'
    const targetTheme = currentSettings[targetMode]
    if (setModeRole) {
      setModeRole(targetMode, 'accent', accentHex)
    } else {
      set('accent', accentHex)
    }
    const palette = derivePalette(accentHex, isDark)
    for (const [role, hex] of Object.entries(palette)) {
      if ((targetTheme?.[role as AppearanceRole] ?? currentSettings[role as AppearanceRole]) === '') {
        if (setModeRole) setModeRole(targetMode, role as AppearanceRole, hex)
        else set(role as AppearanceRole, hex)
      }
    }
    setActiveMode(targetMode)
    if (!setModeRole) {
      set('preset', 'custom')
    }
  }

  const { controls, cancel, dragging, setDragging, onDrop } = useBackgroundLoader(
    settings, t, { setImage, setVideo, backgroundMatches, discardMedia }, applyWallpaperPalette, videoPlaybackError,
  )

  const changeRole = (role: AppearanceRole, hex: string): void => {
    const normalized = hex.length === 4 ? formatHex(parseHex(hex)) : hex.toLowerCase()
    if (setModeRole) {
      setModeRole(activeMode, role, normalized)
    } else {
      set(role, normalized)
      set('preset', 'custom')
    }
  }
  const onPresetClick = (presetId: string): void => {
    setUndoAt('theme')
    if (applyModePreset) {
      applyModePreset(activeMode, presetId)
    } else {
      applyPreset(presetId)
    }
  }
  const doExport = async (): Promise<void> => {
    if (exportTimerRef.current !== null) {
      clearTimeout(exportTimerRef.current)
      exportTimerRef.current = null
    }
    setExported(false)
    try {
      await navigator.clipboard.writeText(exportColorScheme(settings))
      setExported(true)
      exportTimerRef.current = setTimeout(() => {
        setExported(false)
        exportTimerRef.current = null
      }, 2500)
    } catch {
      setSchemeError(true)
    }
  }
  const applySnapshotPayload = (payload: {
    version?: number
    light?: Partial<Record<AppearanceRole, string>>
    dark?: Partial<Record<AppearanceRole, string>>
    colors?: Partial<Record<AppearanceRole, string>>
    appearance?: Partial<AppearanceVisualSettings>
  }): void => {
    setUndoAt('snapshot')
    const hasLight = payload.light !== undefined
    const hasDark = payload.dark !== undefined
    const hasColors = payload.colors !== undefined && Object.keys(payload.colors).length > 0
    const isV1 = payload.version === 1 || payload.version === undefined
    const useLegacyTopLevelColors = isV1 && hasColors && !(hasLight && hasDark)
    if (applyPatch && (payload.appearance !== undefined || hasLight || hasDark || hasColors)) {
      const patch: AppearanceSettingsPatch = {
        ...(payload.appearance ?? {}),
      }
      if (hasLight) {
        patch.light = {
          ...(useLegacyTopLevelColors && activeMode === 'light' ? payload.colors : {}),
          ...payload.light,
          preset: 'custom',
        }
      }
      if (hasDark) {
        patch.dark = {
          ...(useLegacyTopLevelColors && activeMode === 'dark' ? payload.colors : {}),
          ...payload.dark,
          preset: 'custom',
        }
      }
      if (useLegacyTopLevelColors && patch[activeMode] === undefined) {
        patch[activeMode] = { ...payload.colors, preset: 'custom' }
      }
      if (hasLight || hasDark || hasColors) {
        patch.preset = 'custom'
      }
      applyPatch(patch)
      return
    }
    const lightColors = useLegacyTopLevelColors && activeMode === 'light'
      ? { ...payload.colors, ...(payload.light ?? {}) }
      : payload.light
    const darkColors = useLegacyTopLevelColors && activeMode === 'dark'
      ? { ...payload.colors, ...(payload.dark ?? {}) }
      : payload.dark
    const applyLight = lightColors !== undefined
    const applyDark = darkColors !== undefined
    if (applyLight) {
      if (applyModeColors) {
        applyModeColors('light', lightColors)
      } else if (!applyDark) {
        applyColors(lightColors)
      }
    }
    if (applyDark) {
      if (applyModeColors) {
        applyModeColors('dark', darkColors)
      } else {
        applyColors(darkColors)
      }
    }
    if (payload.appearance !== undefined) {
      for (const [field, value] of Object.entries(payload.appearance)) {
        if (value !== undefined) {
          set(field as keyof AppearanceSettings, value)
        }
      }
    }
  }
  const doImport = (): void => {
    setSchemeError(false)
    try {
      const parsed = parseColorScheme(schemeDraft)
      const roleColors: Partial<Record<AppearanceRole, string>> = {}
      for (const role of APPEARANCE_ROLES) {
        if (parsed[role] !== undefined) roleColors[role] = parsed[role]
      }
      applySnapshotPayload({
        version: parsed.version,
        light: parsed.light,
        dark: parsed.dark,
        colors: roleColors,
        appearance: parsed.appearance,
      })
      setSchemeOpen(false)
      setSchemeDraft('')
    } catch {
      setSchemeError(true)
    }
  }
  const savedPresets = useSavedPresets({ settings, t, applySnapshotPayload })
  const setFocalPosition = (x: number, y: number): void => {
    if (applyPatch) {
      applyPatch({ backgroundPositionX: x, backgroundPositionY: y })
      return
    }
    set('backgroundPositionX', x)
    set('backgroundPositionY', y)
  }

  const undoButton = canUndo && (
    <button type="button" className={css.undo} onClick={() => { cancel(); undo() }}>
      {t('actions.undo')}
    </button>
  )

  return (
    <div className={css.page}>
      <div className={css.pageHeader}>
        <div className={css.pageHeaderText}>
          <div className={css.headingRow}>
            <span className={css.headingIcon}><PersonalizationIcon /></span>
            <h2 className={css.heading}>{t('nav.title')}</h2>
          </div>
          <p className={css.subtitle}>{t('page.subtitle')}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.enabled}
          aria-label={t('toggle.enabled')}
          className={clsx(css.switch, settings.enabled && css.switchOn)}
          onClick={() => { cancel(); set('enabled', !settings.enabled) }}
        >
          <span className={css.switchThumb} aria-hidden="true" />
        </button>
      </div>

      {!settings.enabled ? (
        <div className={css.disabledNotice} role="status">
          {t('toggle.disabledHint')}
        </div>
      ) : (
        <div className={css.body}>
          <div className={css.modeSelectorRow}>
            <div className={css.modeSegmented} role="tablist" aria-label={t('nav.title')}>
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'light'}
                className={clsx(css.modeTab, activeMode === 'light' && css.modeTabActive)}
                onClick={() => { setActiveMode('light') }}
              >
                <span className={css.modeTabIcon}><SunIcon /></span>
                <span>{t('mode.light')}</span>
                {currentHostMode === 'light' && <span className={css.activeBadge} data-dsw-accent-surface="">{t('mode.active')}</span>}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'dark'}
                className={clsx(css.modeTab, activeMode === 'dark' && css.modeTabActive)}
                onClick={() => { setActiveMode('dark') }}
              >
                <span className={css.modeTabIcon}><MoonIcon /></span>
                <span>{t('mode.dark')}</span>
                {currentHostMode === 'dark' && <span className={css.activeBadge} data-dsw-accent-surface="">{t('mode.active')}</span>}
              </button>
            </div>
          </div>
          <div className={css.hint}>{t('mode.hint' as AppearanceKey)}</div>

          <div className={css.section}>
            <div className={css.sectionTitle}>
              {t('presets.title')}
              {undoAt === 'theme' && undoButton}
            </div>
            <div className={css.chipRow} role="group">
              {presetsCatalog.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  className={clsx(css.chip, activePreset === preset.id && css.chipSelected)}
                  aria-pressed={activePreset === preset.id}
                  onClick={() => { onPresetClick(preset.id) }}
                >
                  {t(`preset.${preset.id}` as AppearanceKey)}
                </button>
              ))}
            </div>
          </div>

          <div className={css.section}>
            <div className={css.sectionTitle}>{t('colors.title')}</div>
            <div className={css.colorGrid}>
              {APPEARANCE_ROLES.map(role => (
                <ColorField
                  key={`${activeMode}-${role}`}
                  label={t(`color.${role}` as AppearanceKey)}
                  value={currentModeTheme?.[role] ?? ''}
                  stock={STOCK_ROLE_COLORS[activeMode][role]}
                  onChange={hex => { changeRole(role, hex) }}
                />
              ))}
            </div>
          </div>

          <div
            className={clsx(css.section, dragging && css.dragging)}
            onDragOver={event => { event.preventDefault(); setDragging(true) }}
            onDragLeave={() => { setDragging(false) }}
            onDrop={onDrop}
          >
            <div className={css.sectionTitle}>{t('background.title')}</div>
            {controls}
            <Slider
              label={t('background.opacity')}
              value={settings.backgroundOpacity}
              defaultValue={DEFAULT_SETTINGS.backgroundOpacity}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('backgroundOpacity', value) }}
            />
            <div className={css.hint}>{t('background.opacityHint')}</div>
            <Slider
              label={t('background.blur')}
              value={settings.backgroundBlur}
              defaultValue={DEFAULT_SETTINGS.backgroundBlur}
              min={0}
              max={BACKGROUND_BLUR_MAX}
              step={1}
              format={value => `${value}px`}
              onChange={value => { set('backgroundBlur', value) }}
            />
            <Slider
              label={t('background.scrim')}
              value={settings.scrim}
              defaultValue={DEFAULT_SETTINGS.scrim}
              min={-1}
              max={1}
              step={0.01}
              format={value => (value === 0 ? '0%' : `${value > 0 ? '+' : ''}${Math.round(value * 100)}%`)}
              onChange={value => { set('scrim', value) }}
            />
            <div className={css.hint}>{t('background.scrimHint')}</div>
            <div className={css.controlRow}>
              <span className={css.controlLabel}>{t('background.fit')}</span>
              <div className={css.segmented} role="radiogroup" aria-label={t('background.fit')}>
                {BACKGROUND_FITS.map(fit => (
                  <button
                    key={fit}
                    type="button"
                    role="radio"
                    aria-checked={settings.backgroundFit === fit}
                    className={clsx(css.segmentedBtn, settings.backgroundFit === fit && css.segmentedBtnActive)}
                    onClick={() => { set('backgroundFit', fit) }}
                  >
                    {fit === 'cover' ? t('background.fitCover') : t('background.fitContain')}
                  </button>
                ))}
              </div>
            </div>
            <div className={css.controlRow}>
              <span className={css.controlLabel}>{t('background.position')}</span>
              <div className={css.focalGrid} role="radiogroup" aria-label={t('background.position')}>
                {FOCAL_STOPS.flatMap(y => FOCAL_STOPS.map(x => {
                  const active = settings.backgroundPositionX === x && settings.backgroundPositionY === y
                  const label = t(`background.pos.${x}-${y}` as AppearanceKey)
                  return (
                    <button
                      key={`${x}-${y}`}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={label}
                      title={label}
                      className={clsx(css.focalCell, active && css.focalCellActive)}
                      onClick={() => { setFocalPosition(x, y) }}
                    >
                      <span className={css.focalDot} aria-hidden="true" />
                    </button>
                  )
                }))}
              </div>
            </div>
            <div className={css.hint}>{t('background.posHint')}</div>
          </div>

          <div className={css.section}>
            <div className={css.sectionTitle}>{t('surface.title')}</div>
            <div className={css.lowPowerRow}>
              <span className={css.lowPowerLabel}>{t('lowPower.title')}</span>
              <div className={css.segmented} role="radiogroup" aria-label={t('lowPower.title')}>
                {LOW_POWER_MODES.map(mode => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={settings.lowPowerMode === mode}
                    className={clsx(css.segmentedBtn, settings.lowPowerMode === mode && css.segmentedBtnActive)}
                    onClick={() => { set('lowPowerMode', mode) }}
                  >
                    {t(`lowPower.${mode}` as AppearanceKey)}
                  </button>
                ))}
              </div>
            </div>
            <div className={css.hint}>{t('lowPower.hint')}</div>
            {settings.lowPowerMode === 'auto' && systemReduced && (
              <div className={css.autoActiveHint} role="status">{t('lowPower.autoActiveHint')}</div>
            )}
            <Slider
              label={t('surface.opacity')}
              value={settings.surfaceAlpha}
              defaultValue={DEFAULT_SETTINGS.surfaceAlpha}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('surfaceAlpha', value) }}
            />
            <Slider
              label={t('surface.sidebarOpacity')}
              value={settings.sidebarAlpha}
              defaultValue={DEFAULT_SETTINGS.sidebarAlpha}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => {
                set('sidebarAlpha', value)
              }}
            />
            <Slider
              label={t('surface.modalOpacity')}
              value={settings.modalAlpha}
              defaultValue={DEFAULT_SETTINGS.modalAlpha}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('modalAlpha', value) }}
            />
            <Slider
              label={t('surface.popoverOpacity')}
              value={settings.popoverAlpha}
              defaultValue={DEFAULT_SETTINGS.popoverAlpha}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('popoverAlpha', value) }}
            />
            <Slider
              label={t('surface.inputOpacity')}
              value={settings.inputAlpha}
              defaultValue={DEFAULT_SETTINGS.inputAlpha}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('inputAlpha', value) }}
            />
            <Slider
              label={t('surface.codeOpacity')}
              value={settings.codeAlpha}
              defaultValue={DEFAULT_SETTINGS.codeAlpha}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('codeAlpha', value) }}
            />
            <Slider
              label={t('surface.emphasis')}
              value={settings.emphasisAlpha}
              defaultValue={DEFAULT_SETTINGS.emphasisAlpha}
              min={EMPHASIS_ALPHA_MIN}
              max={EMPHASIS_ALPHA_MAX}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('emphasisAlpha', value) }}
            />
            <Slider
              label={t('surface.glass')}
              value={settings.glassBlur}
              defaultValue={DEFAULT_SETTINGS.glassBlur}
              min={0}
              max={GLASS_BLUR_MAX}
              step={1}
              format={value => `${value}px`}
              onChange={value => { set('glassBlur', value) }}
            />
            <div className={css.hint}>{t('surface.hint')}</div>
          </div>

          <div className={css.section}>
            <div className={css.sectionTitle}>
              {t('scheme.title')}
              {undoAt === 'snapshot' && undoButton}
            </div>
            <div className={css.uploadRow}>
              <button type="button" className={css.ghostButton} onClick={() => { void doExport() }}>
                {t('scheme.export')}
              </button>
              <button
                type="button"
                className={css.ghostButton}
                onClick={() => { setSchemeOpen(value => !value) }}
              >
                {t('scheme.import')}
              </button>
              {exported && <span className={css.hint}>{t('scheme.exported')}</span>}
            </div>
            {schemeOpen && (
              <div className={css.schemePanel}>
                <textarea
                  className={css.schemeInput}
                  aria-label={t('scheme.import')}
                  rows={4}
                  placeholder={t('scheme.importPlaceholder')}
                  value={schemeDraft}
                  onChange={event => { setSchemeDraft(event.target.value); setSchemeError(false) }}
                />
                {schemeError && <div className={css.hint}>{t('scheme.invalid')}</div>}
                <div className={css.uploadRow}>
                  <button type="button" className={css.ghostButton} onClick={doImport}>
                    {t('scheme.apply')}
                  </button>
                  <button
                    type="button"
                    className={css.ghostButton}
                    onClick={() => { setSchemeOpen(false); setSchemeDraft(''); setSchemeError(false) }}
                  >
                    {t('scheme.cancel')}
                  </button>
                </div>
              </div>
            )}
            {savedPresets}
          </div>

          <div className={css.footer}>
            <button type="button" className={css.ghostButton} onClick={() => { setUndoAt('reset'); resetMode?.(activeMode) }}>
              {t('actions.resetMode')}
            </button>
            <button type="button" className={css.ghostButton} onClick={() => { cancel(); setUndoAt('reset'); resetAll() }}>
              {t('actions.reset')}
            </button>
            {undoAt === 'reset' && undoButton}
          </div>
        </div>
      )}
    </div>
  )
}

/** Alias exported for the upgraded `settings.section` slot registration. */
export const AppearanceSettingsSection = AppearanceCustomizerRow
