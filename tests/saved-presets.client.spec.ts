// @vitest-environment jsdom
/** Saved user appearance presets: persistence, sanitization, caps, overwrite, and quota safety. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type AppearanceSettings } from '../src/appearance-settings.ts'
import {
  MAX_PRESET_NAME_LENGTH,
  MAX_SAVED_PRESETS,
  SAVED_PRESETS_KEY,
  deleteSavedPreset,
  loadSavedPresets,
  sanitizeSavedPresets,
  saveNamedPreset,
} from '../src/client/saved-presets.ts'

const full = (partial: Partial<AppearanceSettings> = {}): AppearanceSettings => ({ ...DEFAULT_SETTINGS, ...partial })

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('saved-presets', () => {
  it('saves a named preset trimmed and persists v1 envelope without media or enabled', () => {
    const settings = full({
      enabled: false,
      backgroundImage: 'img-1',
      backgroundVideo: 'vid-1',
      imageDark: true,
      accent: '#4176e6',
      surfaceAlpha: 0.72,
      glassBlur: 12,
      scrim: -0.25,
    })

    const saved = saveNamedPreset('  Ocean Glass  ', settings)
    expect(saved).toHaveLength(1)
    expect(saved[0].name).toBe('Ocean Glass')
    expect(saved[0].id.length).toBeGreaterThan(0)
    expect(Number.isFinite(saved[0].updatedAt)).toBe(true)
    expect(saved[0].snapshot.version).toBe(2)
    expect(saved[0].snapshot.colors.accent).toBe('#4176e6')
    expect(saved[0].snapshot.appearance.surfaceAlpha).toBe(0.72)
    expect(saved[0].snapshot.appearance.glassBlur).toBe(12)
    expect(saved[0].snapshot.appearance.scrim).toBe(-0.25)

    const rawSnapshot = saved[0].snapshot as unknown as Record<string, unknown>
    const rawAppearance = saved[0].snapshot.appearance as unknown as Record<string, unknown>
    for (const forbidden of ['backgroundImage', 'backgroundVideo', 'imageDark', 'enabled']) {
      expect(forbidden in rawSnapshot).toBe(false)
      expect(forbidden in rawAppearance).toBe(false)
    }

    const persisted = JSON.parse(localStorage.getItem(SAVED_PRESETS_KEY) ?? 'null') as {
      version: number
      items: unknown[]
    }
    expect(persisted.version).toBe(1)
    expect(persisted.items).toHaveLength(1)
    expect(loadSavedPresets()).toEqual(saved)
  })

  it('ignores empty or whitespace-only names without modifying stored presets', () => {
    saveNamedPreset('Initial', full({ accent: '#112233' }))
    const before = loadSavedPresets()

    expect(saveNamedPreset('', full({ accent: '#ff0000' }))).toEqual(before)
    expect(saveNamedPreset('   \t\n  ', full({ accent: '#ff0000' }))).toEqual(before)
    expect(loadSavedPresets()).toEqual(before)
  })

  it('truncates preset names longer than MAX_PRESET_NAME_LENGTH (32)', () => {
    const longName = 'A'.repeat(MAX_PRESET_NAME_LENGTH + 12)
    const saved = saveNamedPreset(`  ${longName}  `, full({ surfaceAlpha: 0.6 }))
    expect(saved[0].name).toHaveLength(MAX_PRESET_NAME_LENGTH)
    expect(saved[0].name).toBe('A'.repeat(MAX_PRESET_NAME_LENGTH))
  })

  it('overwrites existing presets with matching name case-insensitively', () => {
    const first = saveNamedPreset('Midnight Mist', full({ accent: '#111111', glassBlur: 4 }))
    const firstId = first[0].id

    const updated = saveNamedPreset('midnight mist', full({ accent: '#222222', glassBlur: 14 }))
    expect(updated).toHaveLength(1)
    expect(updated[0].id).toBe(firstId)
    expect(updated[0].name).toBe('midnight mist')
    expect(updated[0].snapshot.colors.accent).toBe('#222222')
    expect(updated[0].snapshot.appearance.glassBlur).toBe(14)
  })

  it('deletes a preset by id and leaves other presets intact', () => {
    saveNamedPreset('One', full({ accent: '#111111' }))
    const afterTwo = saveNamedPreset('Two', full({ accent: '#222222' }))
    const idToDelete = afterTwo.find((item) => item.name === 'One')!.id

    const afterDelete = deleteSavedPreset(idToDelete)
    expect(afterDelete).toHaveLength(1)
    expect(afterDelete[0].name).toBe('Two')
    expect(loadSavedPresets()).toEqual(afterDelete)

    // Deleting an unknown id is a no-op.
    expect(deleteSavedPreset('non-existent')).toEqual(afterDelete)
  })

  it('caps saved presets at MAX_SAVED_PRESETS (20)', () => {
    for (let i = 1; i <= MAX_SAVED_PRESETS + 5; i += 1) {
      saveNamedPreset(`Preset ${i}`, full({ glassBlur: i % 20 }))
    }
    const loaded = loadSavedPresets()
    expect(loaded).toHaveLength(MAX_SAVED_PRESETS)
    expect(loaded[0].name).toBe(`Preset ${MAX_SAVED_PRESETS + 5}`)
    expect(loaded.some((item) => item.name === 'Preset 1')).toBe(false)
  })

  it('tolerates missing or corrupt localStorage safely', () => {
    expect(loadSavedPresets()).toEqual([])

    localStorage.setItem(SAVED_PRESETS_KEY, '{bad json')
    expect(loadSavedPresets()).toEqual([])

    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify({ version: 1, items: 'not-an-array' }))
    expect(loadSavedPresets()).toEqual([])

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })
    expect(loadSavedPresets()).toEqual([])
  })

  it('drops corrupt entries and sanitizes snapshots in sanitizeSavedPresets', () => {
    const longRawName = `  ${'Z'.repeat(40)}  `
    const validSnap = {
      version: 2,
      colors: { accent: '#336699' },
      appearance: {
        glassBlur: 999,
        scrim: -5,
        backgroundImage: 'should-be-stripped',
        enabled: false,
      },
    }

    const sanitized = sanitizeSavedPresets({
      version: 1,
      items: [
        null,
        'bad',
        { id: '', name: 'No ID', updatedAt: 1, snapshot: validSnap },
        { id: '1', name: '   ', updatedAt: 1, snapshot: validSnap },
        { id: '2', name: 'NaN time', updatedAt: Number.NaN, snapshot: validSnap },
        { id: '3', name: 'Bad color', updatedAt: 100, snapshot: { colors: { accent: 'not-hex' } } },
        { id: '4', name: 'Bad appearance', updatedAt: 100, snapshot: { colors: { accent: '#112233' }, appearance: 'bad' } },
        { id: 'ok-1', name: longRawName, updatedAt: 123456, snapshot: validSnap },
      ],
    })

    expect(sanitized).toHaveLength(1)
    expect(sanitized[0].id).toBe('ok-1')
    expect(sanitized[0].name).toBe('Z'.repeat(MAX_PRESET_NAME_LENGTH))
    expect(sanitized[0].snapshot.version).toBe(2)
    expect(sanitized[0].snapshot.colors.accent).toBe('#336699')
    expect(sanitized[0].snapshot.appearance.glassBlur).toBe(20)
    expect(sanitized[0].snapshot.appearance.scrim).toBe(-1)
    expect('backgroundImage' in (sanitized[0].snapshot.appearance as unknown as Record<string, unknown>)).toBe(false)
    expect('enabled' in (sanitized[0].snapshot.appearance as unknown as Record<string, unknown>)).toBe(false)
  })

  it('catches storage quota errors safely on saveNamedPreset and deleteSavedPreset', () => {
    const initial = saveNamedPreset('Existing', full({ accent: '#123456' }))
    expect(initial).toHaveLength(1)

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    const afterSave = saveNamedPreset('Quota Test', full({ accent: '#abcdef' }))
    expect(afterSave.map((item) => item.name)).toEqual(['Quota Test', 'Existing'])

    const afterDelete = deleteSavedPreset(initial[0].id)
    expect(afterDelete).toEqual([])
  })
})
