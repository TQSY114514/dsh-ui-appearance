/**
 * The Appearance customizer section registered into the `settings.section` slot:
 * master power switch, light/dark mode tabs, preset chips, six color pickers,
 * background upload/drop zone with opacity and blur sliders, low-power mode
 * control, interface transparency/glass sliders, and color-scheme import/export.
 * All writes go through the injected face; the store round-trip reconciles.
 */
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import clsx from 'clsx'
import {
  IconPersonalizationOutline16,
  IconPersonalizationOutlineMedium,
  IconPersonalizationOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import {
  APPEARANCE_ROLES, BACKGROUND_FITS, LOW_POWER_MODES,
  type AppearanceRole, type AppearanceSettings, type AppearanceSettingsPatch, type ThemeMode,
} from '../appearance-settings.ts'
import { formatHex, isHexColor, parseHex } from './color.ts'
import { ACCEPTED_IMAGE_TYPES, derivePalette, MAX_INPUT_BYTES, prepareImage } from './image.ts'
import { getImage, saveImage } from './image-store.ts'
import { ACCEPTED_VIDEO_TYPES, isVideoFile, MAX_VIDEO_BYTES, saveVideo } from './video-store.ts'
import { classifyUrl, loadImageFromUrl, loadVideoFromUrl, urlToName, UrlLoadFailure, type UrlLoadError } from './url-load.ts'
import {
  exportColorScheme, MATERIAL_PRESETS, parseColorScheme,
  type AppearanceVisualSettings, type MaterialPresetId, type MaterialPresetValues,
} from './color-scheme.ts'
import {
  deleteSavedPreset, loadSavedPresets, MAX_PRESET_NAME_LENGTH, MAX_SAVED_PRESETS,
  saveNamedPreset, subscribeSavedPresets, type SavedPreset,
} from './saved-presets.ts'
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
  setImage: (image: { url: string; imageDark: boolean } | null) => void
  /** Set or clear the background video by its IndexedDB record key. */
  setVideo: (key: string | null) => void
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

/** Material preset chip order in the Interface section. */
const MATERIAL_PRESET_IDS: readonly MaterialPresetId[] = ['solid', 'frosted', 'translucent', 'clear']

const MATERIAL_PRESET_FIELDS: ReadonlyArray<keyof MaterialPresetValues> = [
  'surfaceAlpha',
  'sidebarAlpha',
  'modalAlpha',
  'popoverAlpha',
  'inputAlpha',
  'codeAlpha',
  'glassBlur',
]

function isMaterialPresetActive(settings: AppearanceSettings, values: MaterialPresetValues): boolean {
  return MATERIAL_PRESET_FIELDS.every(field => Math.abs(settings[field] - values[field]) < 1e-6)
}

/** Freeze host transitions while a control is being dragged so rapid token
 * updates render at full frame rate (see the applier stylesheet rule). */
const beginDragFreeze = (): void => { document.body.setAttribute('data-dsw-sliding', '') }
const endDragFreeze = (): void => { document.body.removeAttribute('data-dsw-sliding') }

/** One color field row: native swatch + hex text input. */
function ColorField(props: {
  label: string
  value: string
  stock: string
  onChange: (hex: string) => void
}) {
  const { label, value, stock, onChange } = props
  const effectiveValue = value === '' ? stock : value
  const [draft, setDraft] = useState(effectiveValue)
  useEffect(() => { setDraft(effectiveValue) }, [effectiveValue])
  const commit = (): void => {
    const hex = draft.trim().toLowerCase()
    if (hex === effectiveValue.toLowerCase()) return
    if (hex === '' || hex === stock.toLowerCase()) {
      onChange('')
      setDraft(stock)
      return
    }
    if (isHexColor(hex)) {
      onChange(hex)
    } else {
      setDraft(effectiveValue)
    }
  }
  return (
    <label className={css.colorField}>
      <span className={css.colorLabel}>{label}</span>
      <span className={css.colorSwatch} style={{ backgroundColor: effectiveValue }}>
        <input
          type="color"
          className={css.colorSwatchInput}
          aria-label={`${label} (color picker)`}
          value={effectiveValue}
          onPointerDown={beginDragFreeze}
          onPointerCancel={endDragFreeze}
          onBlur={endDragFreeze}
          onChange={event => { onChange(event.target.value) }}
        />
      </span>
      <input
        type="text"
        className={css.colorHex}
        aria-label={`${label} (hex)`}
        placeholder={stock}
        value={draft}
        spellCheck={false}
        onChange={event => { setDraft(event.target.value) }}
        onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') commit() }}
      />
    </label>
  )
}

/** One labeled slider with a formatted value readout. */
function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  onChange: (value: number) => void
}) {
  const { label, value, min, max, step, format, onChange } = props
  return (
    <div className={css.sliderRow}>
      <span className={css.sliderLabel}>{label}</span>
      <input
        type="range"
        className={css.slider}
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={beginDragFreeze}
        onPointerUp={endDragFreeze}
        onPointerCancel={endDragFreeze}
        onChange={event => { onChange(Number(event.target.value)) }}
      />
      <span className={css.sliderValue}>{format(value)}</span>
    </div>
  )
}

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

/** Map a remote-load failure code to the localized message key. */
function urlErrorText(code: UrlLoadError, t: (key: AppearanceKey) => string): string {
  const key: AppearanceKey = `background.urlError.${code}` as AppearanceKey
  return t(key)
}

/** Map a local-read failure code to the localized message key ('read' keeps
 * the base key as the catch-all). A missing sub-key must never render as a
 * blank hint, so fall back to the catch-all message instead. */
function localErrorText(prefix: 'background.readError' | 'background.videoError', code: 'type' | 'size' | 'read', t: (key: AppearanceKey) => string): string {
  const key: AppearanceKey = (code === 'read' ? prefix : `${prefix}.${code}`) as AppearanceKey
  const text = t(key)
  return text === '' || text === key ? t(prefix) : text
}

/** Thumbnail for the stored wallpaper. Legacy tokens are inline data URLs
 * (rendered directly); current tokens are IndexedDB keys resolved to object
 * URLs, revoked when the token changes or the row unmounts. */
function BackgroundThumb(props: { token: string }) {
  const { token } = props
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (token === '') {
      setSrc('')
      return
    }
    if (token.startsWith('data:')) {
      setSrc(token)
      return
    }
    let stale = false
    let objectUrl: string | undefined
    void getImage(token).then(blob => {
      if (blob === undefined || stale) return
      objectUrl = URL.createObjectURL(blob)
      setSrc(objectUrl)
    })
    return () => {
      stale = true
      if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl)
    }
  }, [token])
  if (src === '') return null
  return <img className={css.thumb} src={src} alt="" />
}

/**
 * Render the appearance customizer row.
 * @param props - composed slot props.
 * @returns the row element tree.
 */
export function AppearanceCustomizerRow({
  t, useStore, set, applyPatch, setModeRole, setImage, setVideo,
  applyModePreset, applyModeColors, resetMode,
  applyPreset, applyColors, resetAll,
}: AppearanceCustomizerComponentProps) {
  const settings = useStore(s => s.settings)
  const videoPlaybackError = useStore(s => s.videoPlaybackError)
  const [reading, setReading] = useState(false)
  const [readError, setReadError] = useState<'type' | 'size' | 'read' | null>(null)
  const [videoReading, setVideoReading] = useState(false)
  const [videoError, setVideoError] = useState<'type' | 'size' | 'read' | null>(null)
  const [dragging, setDragging] = useState(false)
  const [urlDraft, setUrlDraft] = useState('')
  const [urlReading, setUrlReading] = useState(false)
  const [urlError, setUrlError] = useState<UrlLoadError | null>(null)
  const [schemeOpen, setSchemeOpen] = useState(false)
  const [schemeDraft, setSchemeDraft] = useState('')
  const [schemeError, setSchemeError] = useState(false)
  const [exported, setExported] = useState(false)
  const [savedPresets, setSavedPresets] = useState<SavedPreset[]>(() => loadSavedPresets())
  const [presetName, setPresetName] = useState('')
  const [presetError, setPresetError] = useState(false)
  const exportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const videoRef = useRef<HTMLInputElement | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => () => {
    if (exportTimerRef.current !== null) clearTimeout(exportTimerRef.current)
  }, [])

  useEffect(() => subscribeSavedPresets(items => {
    setSavedPresets(items)
  }), [])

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

  const clearBackgroundErrors = (): void => {
    setReadError(null)
    setVideoError(null)
    setUrlError(null)
  }

  const readFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return
    clearBackgroundErrors()
    // Pre-classify the common failures so the hint can say why; the same
    // guards stay authoritative inside readImageFile.
    if (!file.type.startsWith('image/')) {
      setReadError('type')
      return
    }
    if (file.size > MAX_INPUT_BYTES) {
      setReadError('size')
      return
    }
    setReading(true)
    try {
      const payload = await prepareImage(file)
      // Store by reference; the settings only carry the record key.
      const key = await saveImage(payload.blob, file.name)
      setImage({ url: key, imageDark: payload.imageDark })
      // Auto-palette: the wallpaper's dominant hue becomes the accent color
      // and fills the untouched surface roles.
      if (payload.accent !== null) applyWallpaperPalette(payload.accent, payload.imageDark)
    } catch {
      setReadError('read')
    } finally {
      setReading(false)
    }
  }
  const readVideo = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return
    clearBackgroundErrors()
    if (!isVideoFile(file)) {
      setVideoError('type')
      return
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setVideoError('size')
      return
    }
    setVideoReading(true)
    try {
      const key = await saveVideo(file, file.name)
      setVideo(key)
    } catch {
      setVideoError('read')
    } finally {
      setVideoReading(false)
    }
  }
  const removeVideo = (): void => {
    clearBackgroundErrors()
    setVideo(null)
  }
  const loadFromUrl = async (): Promise<void> => {
    const url = urlDraft.trim()
    if (url === '') return
    clearBackgroundErrors()
    setUrlReading(true)
    try {
      if (classifyUrl(url) === 'video') {
        const file = await loadVideoFromUrl(url)
        const key = await saveVideo(file, file.name)
        setVideo(key)
      } else {
        const payload = await loadImageFromUrl(url)
        // Store by reference (same rule as uploads).
        const key = await saveImage(payload.blob, urlToName(url))
        setImage({ url: key, imageDark: payload.imageDark })
        // Auto-palette, same rule as uploads.
        if (payload.accent !== null) applyWallpaperPalette(payload.accent, payload.imageDark)
      }
      setUrlDraft('')
    } catch (error) {
      setUrlError(error instanceof UrlLoadFailure ? error.code : 'network')
    } finally {
      setUrlReading(false)
    }
  }
  const onPick = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    event.target.value = ''
    void readFile(file)
  }
  const onPickVideo = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    event.target.value = ''
    void readVideo(file)
  }
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files?.[0]
    // Route by video-ness (MIME or extension), not MIME alone: empty-MIME
    // containers like .mkv used to fall into the image path and die there.
    if (file !== undefined && isVideoFile(file)) void readVideo(file)
    else void readFile(file)
  }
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
  const trimmedPresetName = presetName.trim()
  const normalizedPresetKey = trimmedPresetName.slice(0, MAX_PRESET_NAME_LENGTH).trim().toLowerCase()
  const isDuplicatePresetName = normalizedPresetKey !== '' && savedPresets.some(
    preset => preset.name.toLowerCase() === normalizedPresetKey,
  )
  const isPresetsFull = savedPresets.length >= MAX_SAVED_PRESETS
  const canSavePreset = normalizedPresetKey !== '' && (!isPresetsFull || isDuplicatePresetName)
  const saveCurrentPreset = (): void => {
    if (!canSavePreset) return
    const result = saveNamedPreset(presetName, settings)
    setSavedPresets(result.items)
    if (!result.persisted) {
      const matchedExisting = result.items.some(
        preset => preset.name.toLowerCase() === normalizedPresetKey,
      )
      setPresetError(result.items.length < MAX_SAVED_PRESETS || matchedExisting)
      return
    }
    setPresetError(false)
    setPresetName('')
  }
  const applyMaterialPreset = (values: MaterialPresetValues): void => {
    if (applyPatch) {
      applyPatch({ ...values, sidebarOpaque: values.sidebarAlpha === 1 })
      return
    }
    for (const field of MATERIAL_PRESET_FIELDS) {
      set(field, values[field])
    }
  }
  const setFocalPosition = (x: number, y: number): void => {
    if (applyPatch) {
      applyPatch({ backgroundPositionX: x, backgroundPositionY: y })
      return
    }
    set('backgroundPositionX', x)
    set('backgroundPositionY', y)
  }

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
          onClick={() => { set('enabled', !settings.enabled) }}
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
            <div className={css.sectionTitle}>{t('presets.title')}</div>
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
            <div className={css.uploadRow}>
              <input
                ref={fileRef}
                className={css.fileInput}
                type="file"
                accept={ACCEPTED_IMAGE_TYPES.join(',')}
                onChange={onPick}
              />
              <button
                type="button"
                className={css.ghostButton}
                disabled={reading}
                onClick={() => { fileRef.current?.click() }}
              >
                {reading
                  ? t('background.reading')
                  : settings.backgroundImage === ''
                    ? t('background.upload')
                    : t('background.replace')}
              </button>
              {settings.backgroundImage !== '' && (
                <>
                  <BackgroundThumb token={settings.backgroundImage} />
                  <button type="button" className={css.ghostButton} onClick={() => { clearBackgroundErrors(); setImage(null) }}>
                    {t('background.remove')}
                  </button>
                </>
              )}
              <input
                ref={videoRef}
                className={css.fileInput}
                type="file"
                accept={ACCEPTED_VIDEO_TYPES.join(',')}
                onChange={onPickVideo}
              />
              <button
                type="button"
                className={css.ghostButton}
                disabled={videoReading}
                onClick={() => { videoRef.current?.click() }}
              >
                {videoReading
                  ? t('background.reading')
                  : settings.backgroundVideo !== ''
                    ? t('background.videoReplace')
                    : t('background.videoUpload')}
              </button>
              {settings.backgroundVideo !== '' && (
                <button type="button" className={css.ghostButton} onClick={removeVideo}>
                  {t('background.videoRemove')}
                </button>
              )}
            </div>
            <div className={css.urlRow}>
              <input
                type="url"
                className={css.urlInput}
                aria-label={t('background.url')}
                placeholder={t('background.urlPlaceholder')}
                value={urlDraft}
                spellCheck={false}
                onChange={event => { setUrlDraft(event.target.value); setUrlError(null) }}
                onKeyDown={event => { if (event.key === 'Enter') void loadFromUrl() }}
              />
              <button
                type="button"
                className={css.ghostButton}
                disabled={urlReading || urlDraft.trim() === ''}
                onClick={() => { void loadFromUrl() }}
              >
                {urlReading ? t('background.urlLoading') : t('background.urlLoad')}
              </button>
            </div>
            <div className={css.hint}>
              {urlError !== null
                ? urlErrorText(urlError, t)
                : videoError !== null
                  ? localErrorText('background.videoError', videoError, t)
                  : videoPlaybackError && settings.backgroundVideo !== ''
                    ? t('background.videoUnsupported')
                    : settings.backgroundVideo !== ''
                      ? t('background.videoHint')
                      : readError !== null
                        ? localErrorText('background.readError', readError, t)
                        : t('background.dropHint')}
            </div>
            <Slider
              label={t('background.opacity')}
              value={settings.backgroundOpacity}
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
              min={0}
              max={BACKGROUND_BLUR_MAX}
              step={1}
              format={value => `${value}px`}
              onChange={value => { set('backgroundBlur', value) }}
            />
            <Slider
              label={t('background.scrim')}
              value={settings.scrim}
              min={-1}
              max={1}
              step={0.05}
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
            <div className={css.controlRow}>
              <span className={css.controlLabel}>{t('surface.material')}</span>
              <div className={css.chipRow} role="group" aria-label={t('surface.material')}>
                {MATERIAL_PRESET_IDS.map(id => {
                  const values = MATERIAL_PRESETS[id]
                  const active = isMaterialPresetActive(settings, values)
                  return (
                    <button
                      key={id}
                      type="button"
                      className={clsx(css.chip, active && css.chipSelected)}
                      aria-pressed={active}
                      onClick={() => { applyMaterialPreset(values) }}
                    >
                      {t(`material.${id}` as AppearanceKey)}
                    </button>
                  )
                })}
              </div>
            </div>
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
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('surfaceAlpha', value) }}
            />
            <Slider
              label={t('surface.sidebarOpacity')}
              value={settings.sidebarAlpha}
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
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('modalAlpha', value) }}
            />
            <Slider
              label={t('surface.popoverOpacity')}
              value={settings.popoverAlpha}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('popoverAlpha', value) }}
            />
            <Slider
              label={t('surface.inputOpacity')}
              value={settings.inputAlpha}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('inputAlpha', value) }}
            />
            <Slider
              label={t('surface.codeOpacity')}
              value={settings.codeAlpha}
              min={0}
              max={1}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('codeAlpha', value) }}
            />
            <Slider
              label={t('surface.emphasis')}
              value={settings.emphasisAlpha}
              min={EMPHASIS_ALPHA_MIN}
              max={EMPHASIS_ALPHA_MAX}
              step={0.01}
              format={value => `${Math.round(value * 100)}%`}
              onChange={value => { set('emphasisAlpha', value) }}
            />
            <Slider
              label={t('surface.glass')}
              value={settings.glassBlur}
              min={0}
              max={GLASS_BLUR_MAX}
              step={1}
              format={value => `${value}px`}
              onChange={value => { set('glassBlur', value) }}
            />
            <div className={css.hint}>{t('surface.hint')}</div>
          </div>

          <div className={css.section}>
            <div className={css.sectionTitle}>{t('scheme.title')}</div>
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
            <div className={css.savedPresetsBlock}>
              <div className={css.sectionTitle}>{t('savedPresets.title')}</div>
              <div className={css.presetSaveRow}>
                <input
                  type="text"
                  className={css.presetInput}
                  aria-label={t('savedPresets.title')}
                  placeholder={t('savedPresets.placeholder')}
                  maxLength={MAX_PRESET_NAME_LENGTH}
                  value={presetName}
                  onChange={event => { setPresetName(event.target.value); setPresetError(false) }}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent?.isComposing) {
                      event.preventDefault()
                      saveCurrentPreset()
                    }
                  }}
                />
                <button
                  type="button"
                  className={css.ghostButton}
                  disabled={!canSavePreset}
                  onClick={saveCurrentPreset}
                >
                  {t('savedPresets.save')}
                </button>
              </div>
              {isPresetsFull && <div className={css.hint}>{t('savedPresets.full')}</div>}
              {presetError && <div className={css.error} role="alert">{t('savedPresets.storageError')}</div>}
              {savedPresets.length === 0 ? (
                <div className={css.hint}>{t('savedPresets.empty')}</div>
              ) : (
                <div className={css.savedPresetList} role="group" aria-label={t('savedPresets.title')}>
                  {savedPresets.map(preset => (
                    <div key={preset.id} className={css.savedPresetItem}>
                      <button
                        type="button"
                        className={css.savedPresetApply}
                        onClick={() => { applySnapshotPayload(preset.snapshot) }}
                      >
                        {preset.name}
                      </button>
                      <button
                        type="button"
                        className={css.savedPresetDelete}
                        aria-label={`${t('savedPresets.delete')}: ${preset.name}`}
                        title={t('savedPresets.delete')}
                        onClick={() => {
                          const result = deleteSavedPreset(preset.id)
                          setSavedPresets(result.items)
                          setPresetError(!result.persisted)
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className={css.footer}>
            <button type="button" className={css.ghostButton} onClick={() => { resetMode?.(activeMode) }}>
              {t('actions.resetMode')}
            </button>
            <button type="button" className={css.ghostButton} onClick={resetAll}>
              {t('actions.reset')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Alias exported for the upgraded `settings.section` slot registration. */
export const AppearanceSettingsSection = AppearanceCustomizerRow
