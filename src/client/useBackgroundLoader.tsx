import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { ACCEPTED_IMAGE_TYPES, MAX_INPUT_BYTES, prepareImage } from './image.ts'
import { getImage, saveImage } from './image-store.ts'
import { ACCEPTED_VIDEO_TYPES, isVideoFile, MAX_VIDEO_BYTES, saveVideo } from './video-store.ts'
import { classifyUrl, loadImageFromUrl, loadVideoFromUrl, urlToName, UrlLoadFailure, type UrlLoadError } from './url-load.ts'
import type { AppearanceKey } from './locales.ts'
import css from './AppearanceCustomizerRow.module.css'
import type { AppearanceSettings } from '../appearance-settings.ts'
import type { AppearanceCustomizerInjected } from './AppearanceCustomizerRow.tsx'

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
    setSrc('')
    void getImage(token).then(blob => {
      if (blob === undefined || stale) return
      objectUrl = URL.createObjectURL(blob)
      setSrc(objectUrl)
    }).catch(() => { /* The stored image may have been evicted. */ })
    return () => {
      stale = true
      if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl)
    }
  }, [token])
  if (src === '') return null
  return <img className={css.thumb} src={src} alt="" />
}

type Source = { kind: 'image' | 'video'; file: File } | { kind: 'url'; url: string }

interface LoadFailure {
  source: Source
  text: string
  image: string
  video: string
  retrySave?: () => boolean
}

/** A single active request owns all three entry points, including the IDB save. */
export function useBackgroundLoader(
  settings: AppearanceSettings,
  t: (key: AppearanceKey) => string,
  { setImage, setVideo, backgroundMatches, discardMedia, cancelPendingUndo }: Pick<AppearanceCustomizerInjected,
    'setImage' | 'setVideo' | 'backgroundMatches' | 'discardMedia' | 'cancelPendingUndo'>,
  applyWallpaperPalette: (accent: string, dark: boolean) => void,
  videoPlaybackError: boolean,
) {
  const active = useRef<{ controller: AbortController; image: string; video: string } | null>(null)
  const [busy, setBusy] = useState<Source['kind'] | null>(null)
  const [failure, setFailure] = useState<LoadFailure | null>(null)
  const [progress, setProgress] = useState('')
  const [dragging, setDragging] = useState(false)
  const [urlDraft, setUrlDraft] = useState('')
  const draftRevision = useRef(0)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const videoRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => () => { active.current?.controller.abort() }, [])

  const cancel = useCallback((): void => {
    active.current?.controller.abort()
    active.current = null
    setBusy(null)
    setProgress('')
    setFailure(null)
  }, [])

  useEffect(() => {
    const target = active.current ?? failure
    if (!target) return
    const changed = target.image !== settings.backgroundImage || target.video !== settings.backgroundVideo
    if (!settings.enabled || (changed && !backgroundMatches(target.image, target.video))) cancel()
  }, [settings.backgroundImage, settings.backgroundVideo, settings.enabled, backgroundMatches, failure, cancel])

  const load = async (source: Source): Promise<void> => {
    cancel()
    const revision = draftRevision.current
    const request = new AbortController()
    const { backgroundImage: image, backgroundVideo: video } = settings
    active.current = { controller: request, image, video }
    const { signal } = request
    const stale = (): boolean => signal.aborted || !backgroundMatches(image, video)
    const failSave = (image: string, video: string, retrySave: () => boolean): void => {
      if (source.kind !== 'url' || revision === draftRevision.current) {
        setFailure({ source, image, video, retrySave, text: t('background.urlError.storage') })
      }
    }
    const options = {
      signal,
      progress: (bytes: number, total: number) => {
        if (!signal.aborted) setProgress(total > 0
          ? `${Math.min(99, Math.floor(bytes * 100 / total))}%`
          : `${(bytes / 1048576).toFixed(1)} MB`)
      },
    }
    setBusy(source.kind)
    try {
      if (source.kind !== 'url') {
        const isVideo = source.kind === 'video'
        if (isVideo ? !isVideoFile(source.file) : !source.file.type.startsWith('image/')) throw new UrlLoadFailure('type')
        if (source.file.size > (isVideo ? MAX_VIDEO_BYTES : MAX_INPUT_BYTES)) throw new UrlLoadFailure('size')
      }
      cancelPendingUndo()
      if (source.kind === 'url' ? classifyUrl(source.url) === 'video' : source.kind === 'video') {
        const file = source.kind === 'url' ? await loadVideoFromUrl(source.url, options) : source.file
        if (stale()) return
        const key = await saveVideo(file, file.name, signal)
        // This key was never published. Only the runtime collects previously active media.
        if (stale()) {
          discardMedia('video', key)
          return
        }
        if (!setVideo(key)) {
          failSave('', key, () => setVideo(key))
          return
        }
      } else {
        const payload = source.kind === 'url' ? await loadImageFromUrl(source.url, options) : await prepareImage(source.file)
        if (stale()) return
        const key = await saveImage(payload.blob, source.kind === 'url' ? urlToName(source.url) : source.file.name, signal)
        if (stale()) {
          discardMedia('image', key)
          return
        }
        const { imageDark, accent } = payload
        const publish = (): boolean => {
          if (!setImage({ url: key, imageDark })) return false
          if (accent !== null) applyWallpaperPalette(accent, imageDark)
          return true
        }
        if (!publish()) {
          failSave(key, '', publish)
          return
        }
      }
      if (source.kind === 'url' && revision === draftRevision.current) setUrlDraft('')
    } catch (error) {
      if (signal.aborted || (source.kind === 'url' && revision !== draftRevision.current)) return
      const code = error instanceof UrlLoadFailure ? error.code : 'storage'
      const text = source.kind === 'url'
        ? urlErrorText(code, t)
        : localErrorText(source.kind === 'video' ? 'background.videoError' : 'background.readError',
          code === 'size' || code === 'type' ? code : 'read', t)
      setFailure({ source, text, image, video })
    } finally {
      if (!signal.aborted) {
        active.current = null
        setBusy(null)
        setProgress('')
      }
    }
  }
  const retry = (): void => {
    if (!failure || !backgroundMatches(failure.image, failure.video)) {
      cancel()
      return
    }
    if (!failure.retrySave) {
      void load(failure.source)
      return
    }
    // The Blob is already active in memory. Retry only the settings write.
    if (failure.retrySave()) {
      if (failure.source.kind === 'url') setUrlDraft('')
      setFailure(null)
    }
  }
  const loadFromUrl = (): void => {
    const url = urlDraft.trim()
    if (busy !== 'url' && url !== '') void load({ kind: 'url', url })
  }
  const pick = (kind: 'image' | 'video') => (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void load({ kind, file })
  }
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) void load({ kind: isVideoFile(file) ? 'video' : 'image', file })
  }
  const reading = busy === 'image'
  const videoReading = busy === 'video'
  const urlReading = busy === 'url'
  const controls = (
    <>
      <div className={css.uploadRow}>
        <input
          ref={fileRef}
          className={css.fileInput}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES.join(',')}
          onChange={pick('image')}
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
            <button type="button" className={css.ghostButton} onClick={() => { cancel(); setImage(null) }}>
              {t('background.remove')}
            </button>
          </>
        )}
        <input
          ref={videoRef}
          className={css.fileInput}
          type="file"
          accept={ACCEPTED_VIDEO_TYPES.join(',')}
          onChange={pick('video')}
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
          <button type="button" className={css.ghostButton} onClick={() => { cancel(); setVideo(null) }}>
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
          onChange={event => {
            draftRevision.current += 1
            setUrlDraft(event.target.value)
            if (failure?.source.kind === 'url') setFailure(null)
          }}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) loadFromUrl() }}
        />
        <button
          type="button"
          className={css.ghostButton}
          disabled={urlReading || urlDraft.trim() === ''}
          onClick={loadFromUrl}
        >
          {urlReading ? t('background.urlLoading') : t('background.urlLoad')}
        </button>
      </div>
      <div className={css.hint} role="status">
        {failure?.text ?? (settings.backgroundVideo !== ''
          ? t(videoPlaybackError ? 'background.videoUnsupported' : 'background.videoHint')
          : t('background.dropHint'))}
        {busy && (
          <button type="button" className={css.ghostButton} onClick={cancel}>
            {progress} {t('background.cancel')}
          </button>
        )}
        {failure && (
          <button type="button" className={css.ghostButton} onClick={retry}>
            {t('background.retry')}
          </button>
        )}
      </div>
    </>
  )
  return { controls, cancel, dragging, setDragging, onDrop }
}
