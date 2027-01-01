import { useEffect, useState } from 'react'
import type { AppearanceSettings } from '../appearance-settings.ts'
import type { AppearanceKey } from './locales.ts'
import css from './AppearanceCustomizerRow.module.css'
import {
  deleteSavedPreset, loadSavedPresets, MAX_PRESET_NAME_LENGTH, MAX_SAVED_PRESETS,
  saveNamedPreset, subscribeSavedPresets, type SavedPreset,
} from './saved-presets.ts'

/** Naming and managing local snapshots is independent of the active mode. */
export function useSavedPresets({ settings, t, applySnapshotPayload }: {
  settings: AppearanceSettings
  t: (key: AppearanceKey) => string
  applySnapshotPayload: (snapshot: SavedPreset['snapshot']) => void
}) {
  const [savedPresets, setSavedPresets] = useState<SavedPreset[]>(() => loadSavedPresets())
  const [presetName, setPresetName] = useState('')
  const [presetError, setPresetError] = useState(false)

  useEffect(() => subscribeSavedPresets(setSavedPresets), [])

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

  return (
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
  )
}
