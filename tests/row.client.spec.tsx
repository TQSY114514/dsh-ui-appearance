// @vitest-environment jsdom
/** Appearance customizer settings section: header switch, preset chips, color
 * fields, sliders, low-power mode, image/video upload via drop, and reset. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createSnapshotStore, type SessionListState, type WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-web-react'
import {
  AppearanceCustomizerRow, AppearanceSettingsSection,
  type AppearanceCustomizerComponentProps,
} from '../src/client/AppearanceCustomizerRow.tsx'
import { buildSnapshotObject } from '../src/client/color-scheme.ts'
import { loadSavedPresets, MAX_PRESET_NAME_LENGTH, SAVED_PRESETS_KEY } from '../src/client/saved-presets.ts'
import { createAppearanceRowStore } from '../src/client/settings-store.ts'
import { prepareImage } from '../src/client/image.ts'
import { deleteVideo, saveVideo } from '../src/client/video-store.ts'
import type { AppearanceRole, AppearanceSettingsPatch, ThemeMode } from '../src/appearance-settings.ts'
// Pulls the settings.appearance LocaleNamespaceMap augmentation into the program.
import type {} from '../src/client/index.ts'

vi.mock('../src/client/image.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/client/image.ts')>()
  return {
    ...actual,
    prepareImage: vi.fn(async () => ({ blob: new Blob(['x'], { type: 'image/png' }), imageDark: true, accent: null })),
  }
})

vi.mock('../src/client/image-store.ts', () => ({
  saveImage: vi.fn(async () => 'img-key-1'),
  getImage: vi.fn(async () => undefined),
  deleteImage: vi.fn(async () => {}),
}))

vi.mock('../src/client/video-store.ts', () => ({
  ACCEPTED_VIDEO_TYPES: ['video/mp4', 'video/webm', 'video/ogg', '.mp4', '.webm', '.ogv', '.ogg', '.mov', '.mkv', '.m4v'],
  MAX_VIDEO_BYTES: 200 * 1024 * 1024,
  isVideoFile: (file: File): boolean =>
    file.type.startsWith('video/') || /\.(mp4|webm|ogv|ogg|mov|mkv|m4v)$/i.test(file.name),
  saveVideo: vi.fn(async () => 'video-key-1'),
  deleteVideo: vi.fn(async () => {}),
}))

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

const COPY: Record<string, string> = {
  'nav.title': 'Appearance',
  'page.subtitle': 'Customize theme palette, image/video background, per-surface opacity, and glass blur',
  'toggle.enabled': 'Enable appearance customization',
  'toggle.disabledHint': 'Appearance customization is paused and the stock UI is restored.',
  'row.title': 'Appearance',
  'mode.light': 'Light Mode',
  'mode.dark': 'Dark Mode',
  'mode.active': 'Active',
  'mode.hint': 'Customize light and dark palettes',
  'presets.title': 'Presets',
  'preset.default': 'Default',
  'preset.midnight': 'Midnight',
  'colors.title': 'Theme colors',
  'color.accent': 'Accent',
  'color.background': 'Background color',
  'background.title': 'Background',
  'background.upload': 'Upload image',
  'background.remove': 'Remove image',
  'background.dropHint': 'drop an image here',
  'background.reading': 'Reading…',
  'background.replace': 'Replace image',
  'background.videoUpload': 'Upload video',
  'background.videoReplace': 'Replace video',
  'background.videoRemove': 'Remove video',
  'background.videoError': 'Could not read that video, try another one',
  'background.videoError.type': 'That is not a video file',
  'background.videoHint': 'video plays muted in a loop',
  'background.videoUnsupported': 'this browser cannot play that codec',
  'background.url': 'Load background from URL',
  'background.urlPlaceholder': 'Paste an image or video URL',
  'background.urlLoad': 'Load',
  'background.urlError.storage': 'Cannot save background',
  'background.cancel': 'Cancel download',
  'background.retry': 'Retry download',
  'background.urlLoading': 'Loading…',
  'background.urlError.network': 'Could not load that URL — check the network or the address',
  'background.opacity': 'Image opacity',
  'background.blur': 'Background blur',
  'background.scrim': 'Background scrim (darken / lighten)',
  'background.scrimHint': 'Negative darkens the background, 0% is off, positive lightens it to keep text legible',
  'background.fit': 'Background fit',
  'background.fitCover': 'Cover',
  'background.fitContain': 'Contain',
  'background.position': 'Focal position',
  'background.posHint': 'Choose the alignment focal point for the image or video',
  'background.pos.0-0': 'Top left',
  'background.pos.50-0': 'Top center',
  'background.pos.100-0': 'Top right',
  'background.pos.0-50': 'Middle left',
  'background.pos.50-50': 'Center',
  'background.pos.100-50': 'Middle right',
  'background.pos.0-100': 'Bottom left',
  'background.pos.50-100': 'Bottom center',
  'background.pos.100-100': 'Bottom right',
  'surface.title': 'Interface',
  'lowPower.title': 'Low-power mode',
  'lowPower.auto': 'Auto',
  'lowPower.on': 'On',
  'lowPower.off': 'Off',
  'lowPower.hint': 'Disables glass/background blur and pauses background video on its first frame',
  'lowPower.autoActiveHint': 'Low-power mode is currently active via your system accessibility preference',
  'surface.opacity': 'Panel opacity',
  'surface.sidebarOpacity': 'Sidebar opacity',
  'surface.modalOpacity': 'Settings & modal opacity',
  'surface.popoverOpacity': 'Menu & popover opacity',
  'surface.glass': 'Glass blur',
  'surface.hint': 'Lower panel opacity',
  'scheme.title': 'Snapshots & presets',
  'scheme.export': 'Export snapshot',
  'scheme.import': 'Import snapshot',
  'scheme.importPlaceholder': 'Paste an exported snapshot or color scheme JSON…',
  'scheme.apply': 'Apply',
  'scheme.cancel': 'Cancel',
  'scheme.invalid': 'Invalid snapshot JSON, check and retry',
  'scheme.exported': 'Snapshot copied to clipboard',
  'savedPresets.title': 'Saved presets',
  'savedPresets.placeholder': 'Preset name (e.g. Night Glass)',
  'savedPresets.save': 'Save current',
  'savedPresets.delete': 'Delete preset',
  'savedPresets.empty': 'No saved presets yet — save your current palette and opacities to switch anytime',
  'savedPresets.full': 'Reached the 20 saved presets limit',
  'savedPresets.storageError': 'Could not save preset to browser storage (quota or privacy mode restriction)',
  'actions.reset': 'Reset to default',
  'actions.resetMode': 'Reset current mode',
}

/** Empty global standard-kit hooks (the row reads neither). */
function emptySessions() {
  const store = createSnapshotStore<SessionListState>(
    { ids: [], byId: {}, current: undefined, phase: 'ready', subagentsByParent: {}, jobsBySession: {}, currentAddress: undefined })
  return bindSnapshotSelector(store)
}
function emptyWorkspaces() {
  const store = createSnapshotStore<WorkspaceListState>({
    items: [], archivedSessionIds: [], state: 'idle', phase: 'ready', error: null,
    baselinesReady: true, recentWorkspaceId: undefined,
  })
  return bindSnapshotSelector(store)
}

function mount(options?: { withApplyPatch?: boolean; withApplyModeColors?: boolean }) {
  const store = createAppearanceRowStore().create()
  const set = vi.fn()
  const applyPatch = options?.withApplyPatch
    ? vi.fn((partial: AppearanceSettingsPatch) => {
        const current = store.getSnapshot().settings
        const { light: lightPatch, dark: darkPatch, ...rest } = partial
        store.actions.patch({
          ...rest,
          ...(lightPatch !== undefined ? { light: { ...current.light, ...lightPatch } } : {}),
          ...(darkPatch !== undefined ? { dark: { ...current.dark, ...darkPatch } } : {}),
        })
      })
    : undefined
  const setModeRole = vi.fn((mode: ThemeMode, role: AppearanceRole, hex: string) => {
    store.actions.patch({ [mode]: { ...store.getSnapshot().settings[mode], [role]: hex, preset: 'custom' } })
  })
  const setImage = vi.fn(() => true)
  const setVideo = vi.fn(() => true)
  const discardMedia = vi.fn()
  const applyPreset = vi.fn()
  const applyColors = vi.fn()
  const applyModeColors = options?.withApplyModeColors
    ? vi.fn((mode: ThemeMode, colors: Partial<Record<AppearanceRole, string>>) => {
        const current = store.getSnapshot().settings
        store.actions.patch({ [mode]: { ...current[mode], ...colors, preset: 'custom' }, preset: 'custom' })
      })
    : undefined
  const undo = vi.fn()
  const cancelPendingUndo = vi.fn()
  const resetAll = vi.fn()
  const resetMode = vi.fn((mode) => {
    const cleared = { accent: '', background: '', panel: '', input: '', text: '', border: '', preset: 'default' }
    store.actions.patch({ [mode]: cleared, preset: 'default' })
  })
  const props: AppearanceCustomizerComponentProps = {
    useSessions: emptySessions(),
    useWorkspaces: emptyWorkspaces(),
    useStore: bindSnapshotSelector(store),
    actions: store.actions,
    t: (key: string) => COPY[key] ?? key,
    set,
    ...(applyPatch !== undefined ? { applyPatch } : {}),
    ...(applyModeColors !== undefined ? { applyModeColors } : {}),
    setModeRole,
    setImage,
    setVideo,
    backgroundMatches: (image, video) => {
      const { settings } = store.getSnapshot()
      return settings.backgroundImage === image && settings.backgroundVideo === video
    },
    discardMedia,
    applyPreset,
    applyColors,
    resetAll,
    undo,
    cancelPendingUndo,
    resetMode,
  }
  render(<AppearanceCustomizerRow {...props} />)
  return { store, set, applyPatch, applyModeColors, setModeRole, setImage, setVideo, applyPreset, applyColors, resetAll, resetMode, undo, discardMedia, cancelPendingUndo }
}

describe('AppearanceCustomizerRow', () => {
  it('renders the settings section page directly with header, switch, and all sections', () => {
    expect(AppearanceSettingsSection).toBe(AppearanceCustomizerRow)
    mount()
    expect(screen.getByRole('heading', { name: 'Appearance' })).toBeDefined()
    expect(screen.getByText('Customize theme palette, image/video background, per-surface opacity, and glass blur')).toBeDefined()
    expect(screen.getByRole('switch', { name: 'Enable appearance customization' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Presets')).toBeDefined()
    expect(screen.getByText('Theme colors')).toBeDefined()
    expect(screen.getByText('Background')).toBeDefined()
    expect(screen.getByText('Interface')).toBeDefined()
  })

  it('master switch toggles enabled and hides customization controls when disabled', () => {
    const b = mount()
    const toggle = screen.getByRole('switch', { name: 'Enable appearance customization' })
    fireEvent.click(toggle)
    expect(b.set).toHaveBeenCalledWith('enabled', false)

    act(() => { b.store.actions.patch({ enabled: false }) })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Appearance customization is paused and the stock UI is restored.')).toBeDefined()
    expect(screen.queryByText('Presets')).toBeNull()
    expect(screen.queryByText('Theme colors')).toBeNull()
    expect(screen.queryByText('Interface')).toBeNull()

    fireEvent.click(toggle)
    expect(b.set).toHaveBeenCalledWith('enabled', true)
  })

  it('low-power mode radio buttons drive set(lowPowerMode) and reflect active state', () => {
    const b = mount()
    const autoBtn = screen.getByRole('radio', { name: 'Auto' })
    const onBtn = screen.getByRole('radio', { name: 'On' })
    const offBtn = screen.getByRole('radio', { name: 'Off' })

    expect(autoBtn.getAttribute('aria-checked')).toBe('true')
    expect(onBtn.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(onBtn)
    expect(b.set).toHaveBeenCalledWith('lowPowerMode', 'on')

    act(() => { b.store.actions.patch({ lowPowerMode: 'on' }) })
    expect(onBtn.getAttribute('aria-checked')).toBe('true')
    expect(autoBtn.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(offBtn)
    expect(b.set).toHaveBeenCalledWith('lowPowerMode', 'off')
  })

  it('shows autoActiveHint when lowPowerMode is auto and system prefers reduced motion/transparency', () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = vi.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia
    try {
      const b = mount()
      expect(screen.getByText('Low-power mode is currently active via your system accessibility preference')).toBeDefined()
      act(() => { b.store.actions.patch({ lowPowerMode: 'off' }) })
      expect(screen.queryByText('Low-power mode is currently active via your system accessibility preference')).toBeNull()
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  it('preset chips drive applyPreset and the selected chip follows the store', () => {
    const b = mount()
    fireEvent.click(screen.getByRole('tab', { name: /Dark Mode/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Midnight' }))
    expect(b.applyPreset).toHaveBeenCalledWith('midnight')
    act(() => { b.store.actions.patch({ preset: 'midnight' }) })
    expect(screen.getByRole('button', { name: 'Midnight' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('a color picker change writes the role and marks the preset custom', () => {
    const b = mount()
    const accent = document.querySelector('input[type="color"]')
    expect(accent).not.toBeNull()
    fireEvent.change(accent as HTMLInputElement, { target: { value: '#ff0000' } })
    expect(b.setModeRole).toHaveBeenCalledWith('light', 'accent', '#ff0000')
  })

  it('shows the stock color for unset roles in swatch, picker, and hex text box', () => {
    const b = mount()
    act(() => { b.store.actions.patch({ accent: '', background: '' }) })
    const colorPickers = document.querySelectorAll('input[type="color"]') as NodeListOf<HTMLInputElement>
    const hexInputs = document.querySelectorAll('input[type="text"]') as NodeListOf<HTMLInputElement>
    // Accent role (index 0)
    expect(screen.getByText('Accent')).toBeDefined()
    expect(screen.getByText('Background color')).toBeDefined()
    expect(colorPickers[0]?.value).toBe('#4176e6')
    expect(colorPickers[0]?.parentElement?.getAttribute('style')).toBe('background-color: rgb(65, 118, 230);')
    expect(hexInputs[0]?.value).toBe('#4176e6')
    expect(hexInputs[0]?.placeholder).toBe('#4176e6')
    // Background role (index 1) in light mode is #ffffff
    expect(colorPickers[1]?.value).toBe('#ffffff')
    expect(hexInputs[1]?.value).toBe('#ffffff')
    expect(hexInputs[1]?.placeholder).toBe('#ffffff')
  })

  it('a hex text commit normalizes three-digit input', () => {
    const b = mount()
    const hex = document.querySelector('input[type="text"]')
    expect(hex).not.toBeNull()
    fireEvent.change(hex as HTMLInputElement, { target: { value: '#F0A' } })
    fireEvent.keyDown(hex as HTMLInputElement, { key: 'Enter' })
    expect(b.setModeRole).toHaveBeenCalledWith('light', 'accent', '#ff00aa')
  })

  it('clearing hex input or entering the stock color resets the role to stock', () => {
    const b = mount()
    const hex = document.querySelector('input[type="text"]') as HTMLInputElement
    // Clear the box and commit with Enter
    fireEvent.change(hex, { target: { value: '' } })
    fireEvent.keyDown(hex, { key: 'Enter' })
    expect(b.setModeRole).toHaveBeenCalledWith('light', 'accent', '')
  })

  it('an invalid hex commit reverts the text box to the effective value', () => {
    mount()
    const hex = document.querySelector('input[type="text"]') as HTMLInputElement
    fireEvent.change(hex, { target: { value: 'not-a-color' } })
    fireEvent.keyDown(hex, { key: 'Enter' })
    expect(hex.value).toBe('#4176e6')
  })

  it('edits percentages inline, clamps input and restores the slider default', () => {
    const { set } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Panel opacity 100%' }))
    const input = screen.getByLabelText('Panel opacity (%)')
    fireEvent.change(input, { target: { value: '37' } })
    expect(set).toHaveBeenLastCalledWith('surfaceAlpha', 0.37)
    fireEvent.change(input, { target: { value: '-10' } })
    expect(set).toHaveBeenLastCalledWith('surfaceAlpha', 0)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Panel opacity 100%' }))
    fireEvent.doubleClick(screen.getByRole('slider', { name: 'Panel opacity' }))
    expect(set).toHaveBeenLastCalledWith('surfaceAlpha', 1)
  })

  it('ignores duplicate Enter, aborts on cancel and preserves a newer URL draft', async () => {
    const { setVideo } = mount()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))
    const input = screen.getByLabelText('Load background from URL') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/a.mp4' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('Cancel download'))
    expect(fetchSpy.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
    fetchSpy.mockResolvedValueOnce({
      ok: true, blob: async () => new Blob(['b'], { type: 'video/mp4' }),
    } as Response)
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
      fireEvent.change(input, { target: { value: 'https://example.com/b.mp4' } })
    })
    expect(setVideo).toHaveBeenCalledTimes(1)
    expect(input.value).toBe('https://example.com/b.mp4')
  })

  it('discards a late unpublished video when a newer image wins', async () => {
    const { setVideo, setImage, discardMedia } = mount()
    let finish!: (key: string) => void
    vi.mocked(saveVideo).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const section = screen.getByText('drop an image here').parentElement!
    const drop = (file: File): void => { fireEvent.drop(section, { dataTransfer: { files: [file] } }) }
    drop(new File(['a'], 'a.mp4', { type: 'video/mp4' }))
    await act(async () => { drop(new File(['b'], 'b.png', { type: 'image/png' })) })
    await act(async () => { finish('late-key') })
    expect(setImage).toHaveBeenCalledTimes(1)
    expect(setVideo).not.toHaveBeenCalled()
    expect(discardMedia).toHaveBeenCalledWith('video', 'late-key')
  })

  it('keeps a preset draft while disabled and represents a 37% scrim exactly', () => {
    const { store } = mount()
    fireEvent.change(screen.getByLabelText('Saved presets'), { target: { value: 'Night' } })
    act(() => { store.actions.patch({ enabled: false }) })
    act(() => { store.actions.patch({ enabled: true, scrim: 0.37 }) })
    expect((screen.getByLabelText('Saved presets') as HTMLInputElement).value).toBe('Night')
    const scrim = document.querySelectorAll<HTMLInputElement>('input[type="range"]')[2]!
    expect(scrim.valueAsNumber).toBe(0.37)
    expect(scrim.validity.stepMismatch).toBe(false)
  })

  it('cancels a pending background on undo and suppresses retry after editing the URL', async () => {
    const { store, undo, setVideo } = mount()
    const input = screen.getByLabelText('Load background from URL')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    let fail!: () => void
    fetchSpy.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new Error('offline')) }))
    fireEvent.change(input, { target: { value: 'https://example.com/old.mp4' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(input, { target: { value: 'https://example.com/new.mp4' } })
    await act(async () => { fail() })
    expect(screen.queryByText('Retry download')).toBeNull()
    act(() => { store.actions.sync(store.getSnapshot().settings, 1, 'theme') })
    fetchSpy.mockImplementationOnce(() => new Promise(() => {}))
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.click(screen.getByText('actions.undo'))
    expect(fetchSpy.mock.calls[1]?.[1]?.signal?.aborted).toBe(true)
    expect(undo).toHaveBeenCalledOnce()
    expect(setVideo).not.toHaveBeenCalled()
  })

  it('keeps the URL and reports a non-persisted background', async () => {
    const { setVideo, store } = mount()
    const input = screen.getByLabelText('Load background from URL') as HTMLInputElement
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true, blob: async () => new Blob(['video'], { type: 'video/mp4' }),
    } as Response)
    setVideo.mockImplementationOnce(() => {
      store.actions.patch({ backgroundVideo: 'video-key-1' })
      return false
    })
    fireEvent.change(input, { target: { value: 'https://example.com/bg.mp4' } })
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(input.value).toBe('https://example.com/bg.mp4')
    expect(screen.getByText('Cannot save background')).toBeDefined()
    fireEvent.click(screen.getByText('Retry download'))
    expect(setVideo).toHaveBeenCalledTimes(2)
    expect(saveVideo).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledOnce()
    expect(input.value).toBe('')
  })

  it('clears stale retry after a newer background selection', async () => {
    const { store } = mount()
    const input = screen.getByLabelText('Load background from URL')
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'))
    fireEvent.change(input, { target: { value: 'https://example.com/bg.mp4' } })
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(screen.getByText('Retry download')).toBeDefined()
    act(() => { store.actions.patch({ backgroundVideo: 'newer' }) })
    expect(screen.queryByText('Retry download')).toBeNull()
  })

  it('aborts loading when another tab selects a different background', async () => {
    const { store } = mount()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise(() => {}))
    const input = screen.getByLabelText('Load background from URL')
    fireEvent.change(input, { target: { value: 'https://example.com/bg.mp4' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    act(() => { store.actions.patch({ backgroundImage: 'newer' }) })
    expect(fetchSpy.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
    expect(screen.queryByText('Cancel download')).toBeNull()
  })

  it('sliders write their settings fields including bidirectional scrim', () => {
    const b = mount()
    const sliders = document.querySelectorAll('input[type="range"]')
    fireEvent.change(sliders[0]!, { target: { value: '0.5' } })
    expect(b.set).toHaveBeenCalledWith('backgroundOpacity', 0.5)
    fireEvent.change(sliders[1]!, { target: { value: '10' } })
    expect(b.set).toHaveBeenCalledWith('backgroundBlur', 10)
    fireEvent.change(sliders[2]!, { target: { value: '-0.4' } })
    expect(b.set).toHaveBeenCalledWith('scrim', -0.4)
    act(() => { b.store.actions.patch({ scrim: -0.4 }) })
    expect(screen.getByText('-40%')).toBeDefined()
    fireEvent.change(sliders[2]!, { target: { value: '0.4' } })
    expect(b.set).toHaveBeenCalledWith('scrim', 0.4)
    act(() => { b.store.actions.patch({ scrim: 0.4 }) })
    expect(screen.getByText('+40%')).toBeDefined()
    fireEvent.change(sliders[4]!, { target: { value: '0.7' } })
    expect(b.set).toHaveBeenCalledWith('sidebarAlpha', 0.7)
    fireEvent.change(sliders[5]!, { target: { value: '0.85' } })
    expect(b.set).toHaveBeenCalledWith('modalAlpha', 0.85)
    fireEvent.change(sliders[6]!, { target: { value: '0.65' } })
    expect(b.set).toHaveBeenCalledWith('popoverAlpha', 0.65)
  })

  it('shows the preview and remove action once an image is set', () => {
    const b = mount()
    act(() => { b.store.actions.patch({ backgroundImage: 'data:image/jpeg;base64,AAAA' }) })
    expect(screen.getByText('Remove image')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Remove image' }))
    expect(b.setImage).toHaveBeenCalledWith(null)
  })

  it('reads a dropped file through the injected setImage', async () => {
    const b = mount()
    const hint = screen.getByText('drop an image here')
    if (hint === undefined) throw new Error('missing drop hint')
    const section = hint.parentElement
    if (section === null) throw new Error('missing background section')
    const file = new File(['x'], 'p.png', { type: 'image/png' })
    Object.defineProperty(file, 'type', { value: 'image/png' })
    fireEvent.drop(section, { dataTransfer: { files: [file] } })
    await act(async () => { await Promise.resolve() })
    expect(b.setImage).toHaveBeenCalledWith({ url: 'img-key-1', imageDark: true })
  })

  it('explains a background video the browser refused to decode', () => {
    const b = mount()
    act(() => { b.store.actions.patch({ backgroundVideo: 'video-key' }) })
    // A stored video normally shows the generic hint...
    expect(screen.getByText('video plays muted in a loop')).toBeDefined()
    // ...which the applier's decode failure replaces.
    act(() => { b.store.actions.setVideoPlaybackError(true) })
    expect(screen.getByText('this browser cannot play that codec')).toBeDefined()
    expect(screen.queryByText('video plays muted in a loop')).toBeNull()
    act(() => { b.store.actions.setVideoPlaybackError(false) })
    expect(screen.getByText('video plays muted in a loop')).toBeDefined()

    // Removing the video hides the codec hint even if the flag lingered
    act(() => {
      b.store.actions.setVideoPlaybackError(true)
      b.store.actions.patch({ backgroundVideo: '' })
    })
    expect(screen.queryByText('this browser cannot play that codec')).toBeNull()
    expect(screen.getByText('drop an image here')).toBeDefined()
  })

  it('reads a dropped video through the injected setVideo', async () => {
    const b = mount()
    const hint = screen.getByText('drop an image here')
    const section = hint.parentElement
    if (section === null) throw new Error('missing background section')
    const file = new File(['x'], 'clip.mp4', { type: 'video/mp4' })
    fireEvent.drop(section, { dataTransfer: { files: [file] } })
    await act(async () => { await Promise.resolve() })
    expect(b.setVideo).toHaveBeenCalledWith('video-key-1')
  })

  it('routes an empty-MIME container like .mkv to the video pipeline', async () => {
    const b = mount()
    const hint = screen.getByText('drop an image here')
    const section = hint.parentElement
    if (section === null) throw new Error('missing background section')
    const file = new File(['x'], 'clip.mkv', { type: '' })
    fireEvent.drop(section, { dataTransfer: { files: [file] } })
    await act(async () => { await Promise.resolve() })
    expect(b.setVideo).toHaveBeenCalledWith('video-key-1')
  })

  it('tells the user when a picked file is not a video at all', async () => {
    mount()
    const input = document.querySelector('input[accept^="video/mp4"]')
    if (!(input instanceof HTMLInputElement)) throw new Error('missing video input')
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' })
    Object.defineProperty(input, 'files', { value: [file] })
    await act(async () => { fireEvent.change(input); await Promise.resolve() })
    expect(screen.getByText('That is not a video file')).toBeDefined()
  })

  it('never renders a blank hint when an error message key is missing', async () => {
    mount()
    const saved = COPY['background.videoError.type']
    delete COPY['background.videoError.type']
    try {
      const input = document.querySelector('input[accept^="video/mp4"]')
      if (!(input instanceof HTMLInputElement)) throw new Error('missing video input')
      const file = new File(['x'], 'notes.txt', { type: 'text/plain' })
      Object.defineProperty(input, 'files', { value: [file] })
      await act(async () => { fireEvent.change(input); await Promise.resolve() })
      // Falls back to the catch-all message instead of rendering nothing.
      expect(screen.getByText('Could not read that video, try another one')).toBeDefined()
    } finally {
      COPY['background.videoError.type'] = saved
    }
  })

  it('shows the video remove action once a video is set', () => {
    const b = mount()
    act(() => { b.store.actions.patch({ backgroundVideo: 'video-key-1' }) })
    expect(screen.getByRole('button', { name: 'Remove video' })).toBeDefined()
    // The upload button flips to its video-specific replace label...
    expect(screen.getByRole('button', { name: 'Replace video' })).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Upload video' })).toBeNull()
    // ...and the image controls stay out of the way (image and video are exclusive).
    expect(screen.queryByRole('button', { name: 'Replace image' })).toBeNull()
  })

  it('reset drives the injected resetAll', () => {
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }))
    expect(b.resetAll).toHaveBeenCalled()
  })

  it('scheme import parses the pasted JSON and applies colors in one batch', () => {
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    const textarea = screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…')
    fireEvent.change(textarea, {
      target: { value: JSON.stringify({ version: 1, colors: { accent: '#112233', background: '#445566' } }) },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(b.applyColors).toHaveBeenCalledWith({ accent: '#112233', background: '#445566' })
  })

  it('scheme import keeps the panel open and flags invalid JSON', () => {
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    const textarea = screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…')
    fireEvent.change(textarea, { target: { value: '{not json' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(b.applyColors).not.toHaveBeenCalled()
    expect(screen.getByText('Invalid snapshot JSON, check and retry')).toBeDefined()
    expect(screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…')).toBeDefined()
  })

  it('background fit toggle switches between Cover and Contain', () => {
    const b = mount()
    const coverBtn = screen.getByRole('radio', { name: 'Cover' })
    const containBtn = screen.getByRole('radio', { name: 'Contain' })
    expect(coverBtn.getAttribute('aria-checked')).toBe('true')
    expect(containBtn.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(containBtn)
    expect(b.set).toHaveBeenCalledWith('backgroundFit', 'contain')
    act(() => { b.store.actions.patch({ backgroundFit: 'contain' }) })
    expect(containBtn.getAttribute('aria-checked')).toBe('true')
    expect(coverBtn.getAttribute('aria-checked')).toBe('false')
  })

  it('3x3 focal point grid updates both X and Y coordinates atomically and falls back to set', () => {
    const b = mount({ withApplyPatch: true })
    const centerCell = screen.getByRole('radio', { name: 'Center' })
    expect(centerCell.getAttribute('aria-checked')).toBe('true')

    const topLeftCell = screen.getByRole('radio', { name: 'Top left' })
    fireEvent.click(topLeftCell)
    expect(b.applyPatch).toHaveBeenCalledWith({ backgroundPositionX: 0, backgroundPositionY: 0 }, false)
    expect(topLeftCell.getAttribute('aria-checked')).toBe('true')

    cleanup()
    const fallback = mount()
    fireEvent.click(screen.getByRole('radio', { name: 'Bottom right' }))
    expect(fallback.set).toHaveBeenCalledWith('backgroundPositionX', 100)
    expect(fallback.set).toHaveBeenCalledWith('backgroundPositionY', 100)
  })

  it('v2 snapshot import applies light, dark, and visual alphas atomically via applyPatch', () => {
    const b = mount({ withApplyPatch: true })
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    const textarea = screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…')
    const snapshot = {
      version: 2,
      colors: { accent: '#112233' },
      light: { accent: '#224466', background: '#f5f7fa' },
      dark: { accent: '#88aaff', background: '#101218' },
      appearance: {
        surfaceAlpha: 0.72,
        sidebarAlpha: 0.78,
        scrim: -0.3,
        backgroundFit: 'contain',
        backgroundPositionX: 0,
        backgroundPositionY: 50,
      },
    }
    fireEvent.change(textarea, { target: { value: JSON.stringify(snapshot) } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

    expect(b.applyPatch).toHaveBeenCalledTimes(1)
    expect(b.applyPatch).toHaveBeenCalledWith(expect.objectContaining({
      surfaceAlpha: 0.72,
      sidebarAlpha: 0.78,
      scrim: -0.3,
      backgroundFit: 'contain',
      backgroundPositionX: 0,
      backgroundPositionY: 50,
      preset: 'custom',
      light: expect.objectContaining({ accent: '#224466', background: '#f5f7fa', preset: 'custom' }),
      dark: expect.objectContaining({ accent: '#88aaff', background: '#101218', preset: 'custom' }),
    }))
  })

  it('local named presets can be saved, protected from IME Enter, applied, and deleted', () => {
    const b = mount({ withApplyPatch: true })
    expect(screen.getByText('No saved presets yet — save your current palette and opacities to switch anytime')).toBeDefined()

    const nameInput = screen.getByPlaceholderText('Preset name (e.g. Night Glass)') as HTMLInputElement
    const saveBtn = screen.getByRole('button', { name: 'Save current' }) as HTMLButtonElement
    expect(saveBtn.disabled).toBe(true)

    act(() => {
      b.store.actions.patch({
        surfaceAlpha: 0.6,
        scrim: -0.25,
        light: { ...b.store.getSnapshot().settings.light, accent: '#223344', preset: 'custom' },
        dark: { ...b.store.getSnapshot().settings.dark, accent: '#556677', preset: 'custom' },
      })
    })

    // IME composition Enter must NOT submit
    fireEvent.change(nameInput, { target: { value: 'Night Glass' } })
    expect(saveBtn.disabled).toBe(false)
    fireEvent.keyDown(nameInput, { key: 'Enter', isComposing: true })
    expect(loadSavedPresets()).toHaveLength(0)

    // Real Enter submits and clears input
    fireEvent.keyDown(nameInput, { key: 'Enter', isComposing: false })
    expect(loadSavedPresets()).toHaveLength(1)
    expect(nameInput.value).toBe('')
    expect(screen.getByRole('button', { name: 'Night Glass' })).toBeDefined()

    // Save the id before deleting so we can verify its LWW tombstone is recorded.
    const savedId = loadSavedPresets()[0]!.id

    // Mutate current settings then click saved preset chip to restore atomically
    act(() => {
      b.store.actions.patch({ surfaceAlpha: 1, scrim: 0 })
    })
    b.applyPatch!.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Night Glass' }))
    expect(b.applyPatch).toHaveBeenCalledTimes(1)
    expect(b.applyPatch).toHaveBeenCalledWith(expect.objectContaining({
      surfaceAlpha: 0.6,
      scrim: -0.25,
      preset: 'custom',
      light: expect.objectContaining({ accent: '#223344', preset: 'custom' }),
      dark: expect.objectContaining({ accent: '#556677', preset: 'custom' }),
    }))

    // Delete the saved preset
    fireEvent.click(screen.getByRole('button', { name: 'Delete preset: Night Glass' }))
    expect(screen.queryByRole('button', { name: 'Night Glass' })).toBeNull()
    expect(loadSavedPresets()).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem(SAVED_PRESETS_KEY) ?? 'null')).toEqual({
      version: 1,
      items: [],
      deleted: { [savedId]: expect.any(Number) },
    })
  })

  it('mode selector tabs switch between light and dark presets and palettes', () => {
    mount()
    // By default in light mode, light presets like Dawn are visible
    expect(screen.getByRole('button', { name: 'preset.dawn' })).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Midnight' })).toBeNull()

    // Switch to dark mode tab
    fireEvent.click(screen.getByRole('tab', { name: /Dark Mode/ }))
    expect(screen.getByRole('button', { name: 'Midnight' })).toBeDefined()
    expect(screen.queryByRole('button', { name: 'preset.dawn' })).toBeNull()
  })

  it('reset-mode button restores the active mode swatches to stock', () => {
    const b = mount()
    // Pick a custom accent in light mode.
    const accent = document.querySelector('input[type="color"]') as HTMLInputElement
    fireEvent.change(accent, { target: { value: '#ff0000' } })
    expect(accent.parentElement?.getAttribute('style')).toBe('background-color: rgb(255, 0, 0);')

    // Reset the current (light) mode.
    fireEvent.click(screen.getByRole('button', { name: 'Reset current mode' }))
    expect(b.resetMode).toHaveBeenCalledWith('light')
    // Swatch falls back to the stock blue once the role is cleared.
    expect(accent.parentElement?.getAttribute('style')).toBe('background-color: rgb(65, 118, 230);')
  })

  it('keeps the previous video when saveVideo rejects during file upload and renders the error', async () => {
    const b = mount()
    act(() => { b.store.actions.patch({ backgroundVideo: 'old-video-key' }) })
    vi.mocked(saveVideo).mockRejectedValueOnce(new Error('QuotaExceededError'))

    const input = document.querySelector('input[accept^="video/mp4"]')
    if (!(input instanceof HTMLInputElement)) throw new Error('missing video input')
    const file = new File(['x'], 'clip.mp4', { type: 'video/mp4' })
    Object.defineProperty(input, 'files', { value: [file] })
    await act(async () => {
      fireEvent.change(input)
      await new Promise(resolve => { setTimeout(resolve, 0) })
    })

    expect(deleteVideo).not.toHaveBeenCalled()
    expect(b.setVideo).not.toHaveBeenCalled()
    expect(screen.getByText('Could not read that video, try another one')).toBeDefined()
  })

  it('keeps the previous video when saveVideo rejects during URL load and renders the error', async () => {
    const b = mount()
    act(() => { b.store.actions.patch({ backgroundVideo: 'old-video-key' }) })
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      blob: async () => new Blob(['video-bytes'], { type: 'video/mp4' }),
    } as unknown as Response)
    vi.mocked(saveVideo).mockRejectedValueOnce(new Error('QuotaExceededError'))

    const urlInput = screen.getByLabelText('Load background from URL')
    fireEvent.change(urlInput, { target: { value: 'https://example.com/bg.mp4' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Load' }))
      await new Promise(resolve => { setTimeout(resolve, 0) })
    })

    expect(deleteVideo).not.toHaveBeenCalled()
    expect(b.setVideo).not.toHaveBeenCalled()
    expect(screen.getByText('Cannot save background')).toBeDefined()
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true, blob: async () => new Blob(['video'], { type: 'video/mp4' }),
    } as Response)
    await act(async () => { fireEvent.click(screen.getByText('Retry download')) })
    expect(b.setVideo).toHaveBeenCalledWith('video-key-1')
    expect(screen.queryByText('Retry download')).toBeNull()
  })

  it('delegates previous video cleanup to setVideo on upload and remove without calling deleteVideo directly', async () => {
    const b = mount()
    act(() => { b.store.actions.patch({ backgroundVideo: 'old-video-key' }) })
    const callOrder: string[] = []
    vi.mocked(saveVideo).mockImplementationOnce(async () => {
      callOrder.push('saveVideo')
      return 'new-video-key'
    })
    b.setVideo.mockImplementationOnce(() => {
      callOrder.push('setVideo')
      return true
    })

    const input = document.querySelector('input[accept^="video/mp4"]')
    if (!(input instanceof HTMLInputElement)) throw new Error('missing video input')
    const file = new File(['x'], 'clip.mp4', { type: 'video/mp4' })
    Object.defineProperty(input, 'files', { value: [file] })
    await act(async () => {
      fireEvent.change(input)
      await new Promise(resolve => { setTimeout(resolve, 0) })
    })

    expect(b.setVideo).toHaveBeenCalledWith('new-video-key')
    expect(deleteVideo).not.toHaveBeenCalled()
    expect(callOrder).toEqual(['saveVideo', 'setVideo'])

    fireEvent.click(screen.getByRole('button', { name: 'Remove video' }))
    expect(b.setVideo).toHaveBeenCalledWith(null)
    expect(deleteVideo).not.toHaveBeenCalled()
  })

  it('clears videoError when loading a valid video URL and clears urlError on local upload', async () => {
    const b = mount()

    // 1. Trigger a local videoError via invalid file type
    const videoInput = document.querySelector('input[accept^="video/mp4"]')
    if (!(videoInput instanceof HTMLInputElement)) throw new Error('missing video input')
    const badFile = new File(['x'], 'notes.txt', { type: 'text/plain' })
    Object.defineProperty(videoInput, 'files', { value: [badFile], configurable: true })
    await act(async () => {
      fireEvent.change(videoInput)
      await new Promise(resolve => { setTimeout(resolve, 0) })
    })
    expect(screen.getByText('That is not a video file')).toBeDefined()

    // 2. Load a valid video from URL: must clear the stale videoError
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      blob: async () => new Blob(['vid'], { type: 'video/mp4' }),
    } as unknown as Response)
    const urlInput = screen.getByPlaceholderText('Paste an image or video URL') as HTMLInputElement
    fireEvent.change(urlInput, { target: { value: 'https://example.com/clip.mp4' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Load' }))
      await new Promise(resolve => { setTimeout(resolve, 0) })
    })
    expect(fetchSpy).toHaveBeenCalledWith('https://example.com/clip.mp4', { mode: 'cors', signal: expect.any(AbortSignal) })
    expect(b.setVideo).toHaveBeenCalledWith('video-key-1')
    expect(screen.queryByText('That is not a video file')).toBeNull()

    // 3. Trigger a urlError (empty blob -> 'network')
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      blob: async () => new Blob([], { type: 'image/png' }),
    } as unknown as Response)
    fireEvent.change(urlInput, { target: { value: 'https://example.com/empty.png' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Load' }))
      await new Promise(resolve => { setTimeout(resolve, 0) })
    })
    expect(screen.getByText('Could not load that URL — check the network or the address')).toBeDefined()

    // 4. Upload a valid local image: must clear the stale urlError
    const imageInput = document.querySelector('input[accept^="image/jpeg"]')
    if (!(imageInput instanceof HTMLInputElement)) throw new Error('missing image input')
    const goodImage = new File(['x'], 'wallpaper.png', { type: 'image/png' })
    Object.defineProperty(imageInput, 'files', { value: [goodImage], configurable: true })
    await act(async () => {
      fireEvent.change(imageInput)
      await new Promise(resolve => { setTimeout(resolve, 0) })
    })
    expect(b.setImage).toHaveBeenCalledWith({ url: 'img-key-1', imageDark: true })
    expect(screen.queryByText('Could not load that URL — check the network or the address')).toBeNull()
  })

  it('imports single-mode snapshots (light-only and dark-only) independently without leaking into the other mode', () => {
    const b = mount({ withApplyPatch: true })
    act(() => {
      b.store.actions.patch({
        light: { ...b.store.getSnapshot().settings.light, border: '#cccccc', preset: 'custom' },
        dark: { ...b.store.getSnapshot().settings.dark, accent: '#998877', border: '#333333', preset: 'custom' },
      })
    })

    // Active mode is dark, yet importing a light-only snapshot (even with legacy `colors`) updates only light.
    fireEvent.click(screen.getByRole('tab', { name: /Dark Mode/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    fireEvent.change(screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…'), {
      target: {
        value: JSON.stringify({
          version: 2,
          colors: { accent: '#ff00ff' },
          light: { accent: '#224466', background: '#f5f7fa' },
        }),
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

    expect(b.applyPatch).toHaveBeenCalledTimes(1)
    const lightOnlyArg = b.applyPatch!.mock.calls[0]![0]
    expect(lightOnlyArg).toEqual({
      light: { accent: '#224466', background: '#f5f7fa', preset: 'custom' },
      preset: 'custom',
    })
    expect(lightOnlyArg).not.toHaveProperty('dark')
    expect(b.store.getSnapshot().settings.light.border).toBe('#cccccc')
    expect(b.store.getSnapshot().settings.dark.accent).toBe('#998877')
    expect(b.store.getSnapshot().settings.dark.border).toBe('#333333')

    // Active mode is light, importing a dark-only snapshot updates only dark.
    b.applyPatch!.mockClear()
    fireEvent.click(screen.getByRole('tab', { name: /Light Mode/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    fireEvent.change(screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…'), {
      target: {
        value: JSON.stringify({
          version: 2,
          dark: { accent: '#88aaff', background: '#101218' },
        }),
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

    expect(b.applyPatch).toHaveBeenCalledTimes(1)
    const darkOnlyArg = b.applyPatch!.mock.calls[0]![0]
    expect(darkOnlyArg).toEqual({
      dark: { accent: '#88aaff', background: '#101218', preset: 'custom' },
      preset: 'custom',
    })
    expect(darkOnlyArg).not.toHaveProperty('light')
    expect(b.store.getSnapshot().settings.light.accent).toBe('#224466')
    expect(b.store.getSnapshot().settings.dark.border).toBe('#333333')

    // Fallback without applyPatch routes single-mode snapshots via applyModeColors.
    cleanup()
    const fallback = mount({ withApplyModeColors: true })
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    fireEvent.change(screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…'), {
      target: { value: JSON.stringify({ version: 2, light: { accent: '#112233' } }) },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(fallback.applyModeColors).toHaveBeenCalledTimes(1)
    expect(fallback.applyModeColors).toHaveBeenCalledWith('light', { accent: '#112233' })
  })

  it('partial dual-mode snapshot import forwards only supplied role fields to applyPatch without spreading stale roles', () => {
    const b = mount({ withApplyPatch: true })
    act(() => {
      b.store.actions.patch({
        light: { ...b.store.getSnapshot().settings.light, accent: '#111111', border: '#cccccc', panel: '#fafafa', preset: 'custom' },
        dark: { ...b.store.getSnapshot().settings.dark, accent: '#222222', border: '#333333', input: '#242424', preset: 'custom' },
      })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    fireEvent.change(screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…'), {
      target: {
        value: JSON.stringify({
          version: 2,
          light: { accent: '#224466' },
          dark: { background: '#101218' },
          appearance: { scrim: -0.25 },
        }),
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

    expect(b.applyPatch).toHaveBeenCalledTimes(1)
    const patchArg = b.applyPatch!.mock.calls[0]![0]
    expect(patchArg).toEqual({
      scrim: -0.25,
      preset: 'custom',
      light: { accent: '#224466', preset: 'custom' },
      dark: { background: '#101218', preset: 'custom' },
    })
    expect(patchArg.light).not.toHaveProperty('border')
    expect(patchArg.light).not.toHaveProperty('panel')
    expect(patchArg.dark).not.toHaveProperty('border')
    expect(patchArg.dark).not.toHaveProperty('input')
    expect(b.store.getSnapshot().settings.light.border).toBe('#cccccc')
    expect(b.store.getSnapshot().settings.dark.border).toBe('#333333')
  })

  it('rejects unsupported snapshot versions in the import UI without calling applyPatch', () => {
    const b = mount({ withApplyPatch: true })
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    const textarea = screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…')
    fireEvent.change(textarea, {
      target: { value: JSON.stringify({ version: 99, light: { accent: '#112233' }, dark: { accent: '#445566' } }) },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

    expect(b.applyPatch).not.toHaveBeenCalled()
    expect(b.applyColors).not.toHaveBeenCalled()
    expect(screen.getByText('Invalid snapshot JSON, check and retry')).toBeDefined()
    expect(screen.getByPlaceholderText('Paste an exported snapshot or color scheme JSON…')).toBeDefined()
  })

  it('updates mounted saved presets and duplicate checks when another tab dispatches a StorageEvent', () => {
    const b = mount({ withApplyPatch: true })
    expect(screen.getByText('No saved presets yet — save your current palette and opacities to switch anytime')).toBeDefined()

    const externalSnapshot = buildSnapshotObject(b.store.getSnapshot().settings)
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify({
      version: 1,
      items: [{ id: 'tab-b-1', name: 'Cross Tab Theme', updatedAt: 123456, snapshot: externalSnapshot }],
    }))
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: SAVED_PRESETS_KEY }))
    })

    expect(screen.getByRole('button', { name: 'Cross Tab Theme' })).toBeDefined()
    expect(screen.queryByText('No saved presets yet — save your current palette and opacities to switch anytime')).toBeNull()

    // Duplicate detection also normalizes to MAX_PRESET_NAME_LENGTH when synced from another tab.
    const longName = 'A'.repeat(MAX_PRESET_NAME_LENGTH)
    const fullItems = Array.from({ length: 20 }, (_, i) => ({
      id: `full-${i}`,
      name: i === 0 ? longName : `Preset ${i}`,
      updatedAt: 200_000 + i,
      snapshot: externalSnapshot,
    }))
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify({
      version: 1,
      items: fullItems,
      deleted: { 'tab-b-1': 200_000 },
    }))
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: SAVED_PRESETS_KEY }))
    })
    const nameInput = screen.getByPlaceholderText('Preset name (e.g. Night Glass)') as HTMLInputElement
    const saveBtn = screen.getByRole('button', { name: 'Save current' }) as HTMLButtonElement
    fireEvent.change(nameInput, { target: { value: `  ${longName.toLowerCase()}  ` } })
    expect(saveBtn.disabled).toBe(false)

    // Another tab deleting all presets (with tombstones) clears the mounted list in real time.
    const deletedAll: Record<string, number> = { 'tab-b-1': 200_000 }
    for (const item of fullItems) {
      deletedAll[item.id] = 300_000
    }
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify({ version: 1, items: [], deleted: deletedAll }))
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: SAVED_PRESETS_KEY }))
    })
    expect(screen.queryByRole('button', { name: longName })).toBeNull()
    expect(screen.getByText('No saved presets yet — save your current palette and opacities to switch anytime')).toBeDefined()
  })

  it('displays a storage alert and refuses to mark unpersisted presets when localStorage.setItem fails', () => {
    mount({ withApplyPatch: true })
    const nameInput = screen.getByPlaceholderText('Preset name (e.g. Night Glass)') as HTMLInputElement
    const saveBtn = screen.getByRole('button', { name: 'Save current' }) as HTMLButtonElement

    // 1. Quota error during save
    fireEvent.change(nameInput, { target: { value: 'Quota Test' } })
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    fireEvent.click(saveBtn)

    expect(screen.getByRole('alert').textContent).toBe('Could not save preset to browser storage (quota or privacy mode restriction)')
    expect(screen.queryByRole('button', { name: 'Quota Test' })).toBeNull()
    expect(nameInput.value).toBe('Quota Test')

    // Editing input clears the storage alert
    fireEvent.change(nameInput, { target: { value: 'Saved OK' } })
    expect(screen.queryByRole('alert')).toBeNull()

    // 2. Save succeeds once quota clears, then quota fails on delete
    setItemSpy.mockRestore()
    fireEvent.click(saveBtn)
    expect(screen.getByRole('button', { name: 'Saved OK' })).toBeDefined()
    expect(nameInput.value).toBe('')

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Delete preset: Saved OK' }))
    expect(screen.getByRole('alert').textContent).toBe('Could not save preset to browser storage (quota or privacy mode restriction)')
    expect(screen.getByRole('button', { name: 'Saved OK' })).toBeDefined()
  })

  it('applyWallpaperPalette reads live settings across await and does not call set(preset, custom) when setModeRole exists', async () => {
    let resolvePrepare!: (value: { blob: Blob; imageDark: boolean; accent: string | null }) => void
    vi.mocked(prepareImage).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePrepare = resolve
        }),
    )

    const b = mount()
    const imageInput = document.querySelector('input[accept^="image/jpeg"]')
    if (!(imageInput instanceof HTMLInputElement)) throw new Error('missing image input')
    const file = new File(['x'], 'daylight.png', { type: 'image/png' })
    Object.defineProperty(imageInput, 'files', { value: [file], configurable: true })

    fireEvent.change(imageInput)

    // Mutate light.panel + dark.preset while prepareImage is still awaiting
    act(() => {
      b.store.actions.patch({
        light: { ...b.store.getSnapshot().settings.light, panel: '#f0f0f0', preset: 'custom' },
        dark: { ...b.store.getSnapshot().settings.dark, preset: 'midnight' },
      })
    })

    await act(async () => {
      resolvePrepare({
        blob: new Blob(['x'], { type: 'image/png' }),
        imageDark: false,
        accent: '#336699',
      })
      await new Promise((resolve) => { setTimeout(resolve, 0) })
    })

    expect(b.setImage).toHaveBeenCalledWith({ url: 'img-key-1', imageDark: false })
    expect(b.setModeRole).toHaveBeenCalledWith('light', 'accent', '#336699')
    expect(b.setModeRole).toHaveBeenCalledWith('light', 'background', expect.any(String))
    // Pre-await panel was '', post-await panel is '#f0f0f0': live settingsRef must prevent overwriting it
    expect(b.setModeRole).not.toHaveBeenCalledWith('light', 'panel', expect.anything())
    // set('preset', 'custom') must NOT fire when setModeRole is present so opposite mode preset stays intact
    expect(b.set).not.toHaveBeenCalledWith('preset', 'custom')
  })

  it('preserves v1 top-level colors fallback even when an empty light/dark section is present', () => {
    const payload = JSON.stringify({ version: 1, colors: { accent: '#123456' }, light: {} })

    // 1. With applyPatch (light active)
    const b1 = mount({ withApplyPatch: true })
    fireEvent.click(screen.getByRole('tab', { name: /Light Mode/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    fireEvent.change(screen.getByLabelText('Import snapshot'), { target: { value: payload } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(b1.applyPatch).toHaveBeenCalledWith(expect.objectContaining({
      light: expect.objectContaining({ accent: '#123456', preset: 'custom' }),
      preset: 'custom',
    }))
    cleanup()

    // 2. Fallback path without applyPatch (light active)
    const b2 = mount({ withApplyPatch: false, withApplyModeColors: true })
    fireEvent.click(screen.getByRole('tab', { name: /Light Mode/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    fireEvent.change(screen.getByLabelText('Import snapshot'), { target: { value: payload } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(b2.applyModeColors).toHaveBeenCalledWith('light', { accent: '#123456' })
    cleanup()

    // 3. v2 single-mode payload must NOT apply top-level colors into empty/omitted mode
    const b3 = mount({ withApplyPatch: true })
    fireEvent.click(screen.getByRole('tab', { name: /Dark Mode/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Import snapshot' }))
    fireEvent.change(screen.getByLabelText('Import snapshot'), {
      target: { value: JSON.stringify({ version: 2, colors: { accent: '#ff00aa' }, light: {} }) },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(b3.applyPatch).toHaveBeenCalledWith(expect.objectContaining({
      light: { preset: 'custom' },
      preset: 'custom',
    }))
    expect((b3.applyPatch!.mock.calls[0] as [AppearanceSettingsPatch])[0].dark).toBeUndefined()
  })

  it('shows full hint instead of storage error when another tab filled saved presets to 20 before save', () => {
    const b = mount({ withApplyPatch: true })
    const nameInput = screen.getByPlaceholderText('Preset name (e.g. Night Glass)') as HTMLInputElement
    const saveBtn = screen.getByRole('button', { name: 'Save current' }) as HTMLButtonElement

    // Another tab fills storage to 20 presets without dispatching StorageEvent yet
    const externalSnapshot = buildSnapshotObject(b.store.getSnapshot().settings)
    const fullItems = Array.from({ length: 20 }, (_, i) => ({
      id: `remote-full-${i}`,
      name: `Remote Preset ${i + 1}`,
      updatedAt: 500_000 + i,
      snapshot: externalSnapshot,
    }))
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify({ version: 1, items: fullItems }))

    fireEvent.change(nameInput, { target: { value: 'Overflow Preset' } })
    fireEvent.click(saveBtn)

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Reached the 20 saved presets limit')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Remote Preset 1' })).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Overflow Preset' })).toBeNull()
    expect(nameInput.value).toBe('Overflow Preset')
  })
})
