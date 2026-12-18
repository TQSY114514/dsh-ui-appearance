// @vitest-environment jsdom
/** Saved user appearance presets: persistence, sanitization, caps, LWW sync, and quota rollback. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type AppearanceSettings } from '../src/appearance-settings.ts'
import { buildSnapshotObject } from '../src/client/color-scheme.ts'
import {
  MAX_PRESET_NAME_LENGTH,
  MAX_SAVED_PRESETS,
  SAVED_PRESETS_KEY,
  type SavedPresetsEnvelope,
  deleteSavedPreset,
  loadSavedPresets,
  mergeSavedPresetEnvelopes,
  reconcileSavedPresets,
  sanitizeSavedPresets,
  saveNamedPreset,
  subscribeSavedPresets,
} from '../src/client/saved-presets.ts'

const full = (partial: Partial<AppearanceSettings> = {}): AppearanceSettings => ({ ...DEFAULT_SETTINGS, ...partial })

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('saved-presets', () => {
  it('saves a named preset trimmed and persists v1 envelope without media, enabled, or empty deleted', () => {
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

    const result = saveNamedPreset('  Ocean Glass  ', settings)
    expect(result.persisted).toBe(true)
    expect(result.items).toHaveLength(1)
    expect(result.items[0].name).toBe('Ocean Glass')
    expect(result.items[0].id.length).toBeGreaterThan(0)
    expect(Number.isFinite(result.items[0].updatedAt)).toBe(true)
    expect(result.items[0].snapshot.version).toBe(2)
    expect(result.items[0].snapshot.colors.accent).toBe('#4176e6')
    expect(result.items[0].snapshot.appearance.surfaceAlpha).toBe(0.72)
    expect(result.items[0].snapshot.appearance.glassBlur).toBe(12)
    expect(result.items[0].snapshot.appearance.scrim).toBe(-0.25)

    const rawSnapshot = result.items[0].snapshot as unknown as Record<string, unknown>
    const rawAppearance = result.items[0].snapshot.appearance as unknown as Record<string, unknown>
    for (const forbidden of ['backgroundImage', 'backgroundVideo', 'imageDark', 'enabled']) {
      expect(forbidden in rawSnapshot).toBe(false)
      expect(forbidden in rawAppearance).toBe(false)
    }

    const persisted = JSON.parse(localStorage.getItem(SAVED_PRESETS_KEY) ?? 'null') as {
      version: number
      items: unknown[]
      deleted?: Record<string, number>
    }
    expect(persisted.version).toBe(1)
    expect(persisted.items).toHaveLength(1)
    expect('deleted' in persisted).toBe(false)
    expect(loadSavedPresets()).toEqual(result.items)
  })

  it('ignores empty or whitespace-only names without modifying stored presets', () => {
    saveNamedPreset('Initial', full({ accent: '#112233' }))
    const before = loadSavedPresets()

    expect(saveNamedPreset('', full({ accent: '#ff0000' }))).toEqual({ items: before, persisted: true })
    expect(saveNamedPreset('   \t\n  ', full({ accent: '#ff0000' }))).toEqual({ items: before, persisted: true })
    expect(loadSavedPresets()).toEqual(before)
  })

  it('truncates preset names longer than MAX_PRESET_NAME_LENGTH (32)', () => {
    const longName = 'A'.repeat(MAX_PRESET_NAME_LENGTH + 12)
    const saved = saveNamedPreset(`  ${longName}  `, full({ surfaceAlpha: 0.6 }))
    expect(saved.persisted).toBe(true)
    expect(saved.items[0].name).toHaveLength(MAX_PRESET_NAME_LENGTH)
    expect(saved.items[0].name).toBe('A'.repeat(MAX_PRESET_NAME_LENGTH))
  })

  it('overwrites existing presets with matching name case-insensitively', () => {
    const first = saveNamedPreset('Midnight Mist', full({ accent: '#111111', glassBlur: 4 }))
    const firstId = first.items[0].id

    const updated = saveNamedPreset('midnight mist', full({ accent: '#222222', glassBlur: 14 }))
    expect(updated.persisted).toBe(true)
    expect(updated.items).toHaveLength(1)
    expect(updated.items[0].id).toBe(firstId)
    expect(updated.items[0].name).toBe('midnight mist')
    expect(updated.items[0].snapshot.colors.accent).toBe('#222222')
    expect(updated.items[0].snapshot.appearance.glassBlur).toBe(14)
  })

  it('deletes a preset by id, records tombstone, and leaves other presets intact', () => {
    saveNamedPreset('One', full({ accent: '#111111' }))
    const afterTwo = saveNamedPreset('Two', full({ accent: '#222222' }))
    const idToDelete = afterTwo.items.find((item) => item.name === 'One')!.id

    const afterDelete = deleteSavedPreset(idToDelete)
    expect(afterDelete.persisted).toBe(true)
    expect(afterDelete.items).toHaveLength(1)
    expect(afterDelete.items[0].name).toBe('Two')
    expect(loadSavedPresets()).toEqual(afterDelete.items)

    const persisted = JSON.parse(localStorage.getItem(SAVED_PRESETS_KEY) ?? 'null') as SavedPresetsEnvelope
    expect(persisted.deleted?.[idToDelete]).toBeTypeOf('number')

    // Deleting an unknown id is a no-op.
    expect(deleteSavedPreset('non-existent')).toEqual({ items: afterDelete.items, persisted: true })
  })

  it('refuses new saves past MAX_SAVED_PRESETS (20) without evicting existing presets, while allowing overwrites', () => {
    for (let i = 1; i <= MAX_SAVED_PRESETS; i += 1) {
      expect(saveNamedPreset(`Preset ${i}`, full({ glassBlur: i % 20 })).persisted).toBe(true)
    }
    const overflow = saveNamedPreset('Preset 21', full({ glassBlur: 11 }))
    expect(overflow.persisted).toBe(false)
    expect(overflow.items).toHaveLength(MAX_SAVED_PRESETS)
    expect(overflow.items.some((item) => item.name === 'Preset 1')).toBe(true)
    expect(overflow.items.some((item) => item.name === 'Preset 21')).toBe(false)

    const loaded = loadSavedPresets()
    expect(loaded).toHaveLength(MAX_SAVED_PRESETS)
    expect(loaded.some((item) => item.name === 'Preset 1')).toBe(true)
    expect(loaded.some((item) => item.name === 'Preset 21')).toBe(false)

    // Overwriting an existing preset name while full still succeeds.
    const overwritten = saveNamedPreset('preset 1', full({ glassBlur: 15 }))
    expect(overwritten.persisted).toBe(true)
    expect(overwritten.items).toHaveLength(MAX_SAVED_PRESETS)
    expect(overwritten.items[0].name).toBe('preset 1')
    expect(overwritten.items[0].snapshot.appearance.glassBlur).toBe(15)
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

  it('drops corrupt entries, sanitizes snapshots, and prevents top-level color leakage into mode maps', () => {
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
    const dualWithTopMirror = {
      version: 2,
      colors: { accent: '#336699', panel: '#123456' },
      light: { accent: '#224466', panel: '' },
      dark: { accent: '', panel: '#0b0e14' },
    }
    const singleLightWithTopMirror = {
      version: 2,
      colors: { accent: '#ff00aa' },
      light: { accent: '#224466' },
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
        { id: 'ok-dual', name: 'Dual', updatedAt: 123457, snapshot: dualWithTopMirror },
        { id: 'ok-light', name: 'Light Only', updatedAt: 123458, snapshot: singleLightWithTopMirror },
      ],
    })

    expect(sanitized).toHaveLength(3)
    expect(sanitized[0].id).toBe('ok-1')
    expect(sanitized[0].name).toBe('Z'.repeat(MAX_PRESET_NAME_LENGTH))
    expect(sanitized[0].snapshot.version).toBe(2)
    expect(sanitized[0].snapshot.colors.accent).toBe('#336699')
    // Legacy v1-like snapshot with neither light nor dark still mirrors colors into both modes
    expect(sanitized[0].snapshot.light.accent).toBe('#336699')
    expect(sanitized[0].snapshot.dark.accent).toBe('#336699')
    expect(sanitized[0].snapshot.appearance.glassBlur).toBe(20)
    expect(sanitized[0].snapshot.appearance.scrim).toBe(-1)
    expect('backgroundImage' in (sanitized[0].snapshot.appearance as unknown as Record<string, unknown>)).toBe(false)
    expect('enabled' in (sanitized[0].snapshot.appearance as unknown as Record<string, unknown>)).toBe(false)

    // Dual-mode snapshot must NOT leak top-level colors into empty or omitted mode roles
    expect(sanitized[1].snapshot.light.accent).toBe('#224466')
    expect(sanitized[1].snapshot.light.panel).toBe('')
    expect(sanitized[1].snapshot.dark.accent).toBe('')
    expect(sanitized[1].snapshot.dark.panel).toBe('#0b0e14')

    expect(sanitized[2].snapshot.light.accent).toBe('#224466')
    expect(sanitized[2].snapshot.dark.accent).toBe('')
  })

  it('rolls back cache and returns persisted: false on storage quota errors or missing localStorage', () => {
    const initial = saveNamedPreset('Existing', full({ accent: '#123456' }))
    expect(initial.persisted).toBe(true)
    expect(initial.items).toHaveLength(1)

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    const afterSave = saveNamedPreset('Quota Test', full({ accent: '#abcdef' }))
    expect(afterSave.persisted).toBe(false)
    expect(afterSave.items).toEqual(initial.items)
    expect(loadSavedPresets()).toEqual(initial.items)

    const afterDelete = deleteSavedPreset(initial.items[0].id)
    expect(afterDelete.persisted).toBe(false)
    expect(afterDelete.items).toEqual(initial.items)
    expect(loadSavedPresets()).toEqual(initial.items)

    // Missing localStorage returns persisted: false cleanly without throwing
    vi.stubGlobal('localStorage', undefined)
    expect(loadSavedPresets()).toEqual([])
    expect(saveNamedPreset('No Storage', full({ accent: '#123456' }))).toEqual({
      items: initial.items,
      persisted: false,
    })
  })

  it('merges envelopes via deterministic LWW-Element-Set and prunes tombstones to 50 newest', () => {
    const snapA = sanitizeSavedPresets([{ id: 'a', name: 'Alpha', updatedAt: 100, snapshot: { colors: { accent: '#111111' } } }])[0].snapshot
    const snapB = sanitizeSavedPresets([{ id: 'b', name: 'Beta', updatedAt: 200, snapshot: { colors: { accent: '#222222' } } }])[0].snapshot

    const envLocal: SavedPresetsEnvelope = {
      version: 1,
      items: [
        { id: 'id-a', name: 'Alpha', updatedAt: 100, snapshot: snapA },
        { id: 'id-shared', name: 'Shared', updatedAt: 150, snapshot: snapA },
        { id: 'id-deleted', name: 'Doomed', updatedAt: 120, snapshot: snapA },
      ],
      deleted: { 'id-other-del': 90 },
    }
    const envRemote: SavedPresetsEnvelope = {
      version: 1,
      items: [
        { id: 'id-b', name: 'Beta', updatedAt: 200, snapshot: snapB },
        { id: 'id-shared-2', name: 'shared', updatedAt: 250, snapshot: snapB },
      ],
      deleted: { 'id-deleted': 120 },
    }

    const mergedLR = mergeSavedPresetEnvelopes(envLocal, envRemote)
    const mergedRL = mergeSavedPresetEnvelopes(envRemote, envLocal)
    expect(mergedLR).toEqual(mergedRL)
    expect(mergedLR.items.map((item) => item.id)).toEqual(['id-shared-2', 'id-b', 'id-a'])
    expect(mergedLR.deleted).toEqual({ 'id-deleted': 120, 'id-other-del': 90 })

    // Newer item resurrection (updatedAt > deletedAt) survives tombstone
    const resurrected = mergeSavedPresetEnvelopes(
      { version: 1, items: [{ id: 'id-res', name: 'Phoenix', updatedAt: 300, snapshot: snapA }] },
      { version: 1, items: [], deleted: { 'id-res': 200 } },
    )
    expect(resurrected.items.map((item) => item.id)).toEqual(['id-res'])

    // Prunes deleted tombstones to 50 newest entries
    const manyDeleted: Record<string, number> = {}
    for (let i = 1; i <= 60; i += 1) {
      manyDeleted[`del-${i}`] = i * 10
    }
    const pruned = mergeSavedPresetEnvelopes({ version: 1, items: [], deleted: manyDeleted }, { version: 1, items: [] })
    expect(Object.keys(pruned.deleted ?? {})).toHaveLength(50)
    expect(pruned.deleted?.['del-60']).toBe(600)
    expect(pruned.deleted?.['del-1']).toBeUndefined()
    expect(pruned.deleted?.['del-10']).toBeUndefined()
    expect(pruned.deleted?.['del-11']).toBe(110)
  })

  it('converges concurrent cross-tab save+save and save+delete (including sub-ms) and reconciles idempotently', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)

    // Ensure clean reset from empty storage
    expect(loadSavedPresets()).toEqual([])

    // 1. Concurrent save+save: Tab A saves Alpha; Tab B clobbers storage with Beta without Alpha
    const tabA = saveNamedPreset('Alpha', full({ accent: '#112233' }))
    expect(tabA.persisted).toBe(true)

    const betaSnap = tabA.items[0].snapshot
    const remoteSaveEnvelope: SavedPresetsEnvelope = {
      version: 1,
      items: [
        { id: 'tab-b-id', name: 'Beta', updatedAt: 1_700_000_000_005, snapshot: betaSnap },
      ],
    }
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify(remoteSaveEnvelope))

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    const reconciled = reconcileSavedPresets()
    expect(reconciled.map((item) => item.name)).toEqual(['Beta', 'Alpha'])
    expect(setItemSpy).toHaveBeenCalledTimes(1)

    // Reconciling again is idempotent (no redundant write)
    setItemSpy.mockClear()
    expect(reconcileSavedPresets().map((item) => item.name)).toEqual(['Beta', 'Alpha'])
    expect(setItemSpy).not.toHaveBeenCalled()

    // 2. Sub-ms save+delete convergence: save Temp and delete it within the exact same Date.now() ms
    const savedTemp = saveNamedPreset('Temp', full({ accent: '#445566' }))
    const tempPreset = savedTemp.items.find((item) => item.name === 'Temp')!
    const deletedTemp = deleteSavedPreset(tempPreset.id)
    expect(deletedTemp.persisted).toBe(true)
    expect(deletedTemp.items.some((item) => item.id === tempPreset.id)).toBe(false)

    // Stale Tab B overwrites storage with Temp at its pre-delete timestamp plus Gamma
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify({
      version: 1,
      items: [
        tempPreset,
        { id: 'tab-b-gamma', name: 'Gamma', updatedAt: 1_700_000_000_010, snapshot: betaSnap },
      ],
    }))

    const convergedAfterDelete = reconcileSavedPresets()
    expect(convergedAfterDelete.some((item) => item.id === tempPreset.id)).toBe(false)
    expect(convergedAfterDelete.map((item) => item.name)).toEqual(['Gamma', 'Beta', 'Alpha'])

    // Same-ms re-save after delete gets strictly newer monotonic timestamp so it survives
    const recreated = saveNamedPreset('Temp', full({ accent: '#778899' }))
    expect(recreated.persisted).toBe(true)
    expect(recreated.items[0].name).toBe('Temp')
    expect(recreated.items[0].updatedAt).toBeGreaterThan(tempPreset.updatedAt)
  })

  it('subscribeSavedPresets syncs cross-tab storage events and cleans up on unsubscribe', () => {
    expect(loadSavedPresets()).toEqual([])
    const onChange = vi.fn()
    const unsubscribe = subscribeSavedPresets(onChange)

    // Unrelated key is ignored
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated-key' }))
    expect(onChange).not.toHaveBeenCalled()

    // Remote write on SAVED_PRESETS_KEY triggers reconcile and invokes onChange
    const seeded = saveNamedPreset('Local', full({ accent: '#111111' })).items[0]
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify({
      version: 1,
      items: [{ id: 'remote-1', name: 'Remote', updatedAt: seeded.updatedAt + 10, snapshot: seeded.snapshot }],
    }))
    window.dispatchEvent(new StorageEvent('storage', { key: SAVED_PRESETS_KEY }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0][0].map((item: { name: string }) => item.name)).toEqual(['Remote', 'Local'])

    // Storage clear (key: null) triggers reconcile and yields []
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange.mock.calls[1][0]).toEqual([])

    // Unsubscribe stops future notifications
    unsubscribe()
    window.dispatchEvent(new StorageEvent('storage', { key: SAVED_PRESETS_KEY }))
    expect(onChange).toHaveBeenCalledTimes(2)

    // Missing window returns a safe no-op unsubscribe
    vi.stubGlobal('window', undefined)
    const noopUnsub = subscribeSavedPresets(onChange)
    expect(() => { noopUnsub() }).not.toThrow()
  })

  it('drops __proto__, constructor, and prototype entries and deleted keys from parsed JSON payloads', () => {
    const validSnap = buildSnapshotObject(full({ accent: '#123456' }))
    const snapJson = JSON.stringify(validSnap)

    const rawPayload =
      `{"version":1,"items":[` +
      `{"id":"__proto__","name":"Proto Preset","updatedAt":1700000000001,"snapshot":${snapJson}},` +
      `{"id":"constructor","name":"Ctor Preset","updatedAt":1700000000002,"snapshot":${snapJson}},` +
      `{"id":"prototype","name":"Prototype Preset","updatedAt":1700000000003,"snapshot":${snapJson}},` +
      `{"id":"safe-1","name":"Keep Me","updatedAt":1700000000004,"snapshot":${snapJson}}` +
      `],"deleted":{"__proto__":9999999999999,"constructor":9999999999999,"prototype":9999999999999,"safe-deleted":1700000000005}}`
    const parsedList = JSON.parse(rawPayload) as unknown

    const sanitized = sanitizeSavedPresets(parsedList)
    expect(sanitized.map((item) => item.id)).toEqual(['safe-1'])

    localStorage.setItem(SAVED_PRESETS_KEY, rawPayload)

    const loaded = loadSavedPresets()
    expect(loaded.map((item) => item.id)).toEqual(['safe-1'])

    const rawStored = localStorage.getItem(SAVED_PRESETS_KEY) ?? ''
    expect(rawStored).not.toContain('"__proto__":"')
    const merged = mergeSavedPresetEnvelopes(
      { version: 1, items: loaded, deleted: { 'safe-deleted': 1700000000005 } },
      JSON.parse(rawPayload) as SavedPresetsEnvelope,
    )
    expect(Object.hasOwn(merged.deleted ?? {}, '__proto__')).toBe(false)
    expect(Object.hasOwn(merged.deleted ?? {}, 'constructor')).toBe(false)
    expect(Object.hasOwn(merged.deleted ?? {}, 'prototype')).toBe(false)
    expect(merged.deleted).toEqual({ 'safe-deleted': 1700000000005 })
  })

  it('does not resurrect a deleted preset on loadSavedPresets after 50+ newer tombstones prune its tombstone', () => {
    const seeded = saveNamedPreset('Old Preset', full({ accent: '#123456' }))
    const oldPreset = seeded.items[0]
    expect(loadSavedPresets().map((item) => item.id)).toEqual([oldPreset.id])

    // Simulate another tab deleting Old Preset and then creating+deleting 50+ more presets,
    // pruning Old Preset's tombstone out of the newest 50 entries in localStorage.
    const newerDeleted: Record<string, number> = {}
    for (let i = 1; i <= 55; i += 1) {
      newerDeleted[`newer-del-${i}`] = oldPreset.updatedAt + 100 + i
    }
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify({
      version: 1,
      items: [],
      deleted: newerDeleted,
    }))

    // Remounting calls loadSavedPresets(): must adopt remote cleanly without resurrecting Old Preset.
    expect(loadSavedPresets()).toEqual([])
    expect(reconcileSavedPresets()).toEqual([])
  })
})

