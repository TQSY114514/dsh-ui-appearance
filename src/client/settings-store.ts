/**
 * Appearance row slot store: a mirror of the settings scope section plus
 * optimistic patches from the row's own write path. The apply-world change
 * listener is the authoritative writer; the injected `set` patches first so
 * sliders and pickers feel instant, then the scope round-trip reconciles.
 */
import { defineStore } from '@deepseek-ai/dsh-client-store'
import type { EngineStoreHandle } from '@deepseek-ai/dsh-client-runtime/client'
import type { AppearanceSettings } from '../appearance-settings.ts'
import { DEFAULT_SETTINGS } from '../appearance-settings.ts'

/** Location of the action whose snapshot can actually be restored. */
export type UndoLocation = 'theme' | 'snapshot' | 'reset'

/** Store state mirrored from the settings scope. */
export interface AppearanceRowState {
  /** Current settings; the store always holds a complete section. */
  settings: AppearanceSettings
  /** Host document revision; -1 until the first scope snapshot lands. */
  revision: number
  undoAt: UndoLocation | null
  /** The background video failed to decode/play in the applier (codec or
   * autoplay); surfaced so the row can explain why nothing shows. */
  videoPlaybackError: boolean
}

/** Declared action shape giving the exported factory a stable return type. */
type AppearanceRowActions = {
  sync: (draft: AppearanceRowState, settings: AppearanceSettings, revision: number, undoAt?: UndoLocation | null) => void
  patch: (draft: AppearanceRowState, partial: Partial<AppearanceSettings>) => void
  setVideoPlaybackError: (draft: AppearanceRowState, failed: boolean) => void
}

/**
 * Declares the Appearance customizer row state and write surface.
 * @returns the store handle.
 */
export function createAppearanceRowStore(): EngineStoreHandle<AppearanceRowState, AppearanceRowActions> {
  return defineStore({
    init: (): AppearanceRowState => ({ settings: { ...DEFAULT_SETTINGS }, revision: -1, undoAt: null, videoPlaybackError: false }),
    actions: {
      sync: (d, settings, revision, undoAt = null) => {
        if (revision <= d.revision) return
        d.settings = { ...settings }
        d.revision = revision
        d.undoAt = undoAt
      },
      patch: (d, partial) => {
        d.settings = { ...d.settings, ...partial }
      },
      setVideoPlaybackError: (d, failed) => {
        d.videoPlaybackError = failed
      },
    },
  })
}
