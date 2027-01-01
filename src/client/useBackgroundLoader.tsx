import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { ACCEPTED_IMAGE_TYPES, MAX_INPUT_BYTES, prepareImage } from './image.ts'
import { deleteImage, getImage, saveImage } from './image-store.ts'
import { ACCEPTED_VIDEO_TYPES, deleteVideo, isVideoFile, MAX_VIDEO_BYTES, saveVideo } from './video-store.ts'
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

/** A single active request owns all three entry points, including the IDB save. */
export function useBackgroundLoader(
  settings: AppearanceSettings,
  t: (key: AppearanceKey) => string,
  { setImage, setVideo }: Pick<AppearanceCustomizerInjected, 'setImage' | 'setVideo'>,
  applyWallpaperPalette: (accent: string, dark: boolean) => void,
  videoPlaybackError: boolean,
) {
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState<Source['kind'] | null>(null)
  const [failure, setFailure] = useState<{ source: Source; text: string } | null>(null)
  const [progress, setProgress] = useState('')
  const [dragging, setDragging] = useState(false)
  const [urlDraft, setUrlDraft] = useState('')
  const fileRef = useRef<HTMLInputElement | null>(null)
  const videoRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => () => { active.current?.abort() }, [])

  const cancel = (): void => {
    active.current?.abort()
    active.current = null
    setBusy(null)
    setProgress('')
    setFailure(null)
  }

  const load = async (source: Source): Promise<void> => {
    cancel()
    const request = new AbortController()
    active.current = request
    const { signal } = request
    const options = {
      signal,
      progress: (bytes: number, total: number) => {
        if (!signal.aborted) setProgress(total > 0
          ? `${Math.min(100, Math.floor(bytes * 100 / total))}%`
          : `${(bytes / 1048576).toFixed(1)} MB`)
      },
    }
    setBusy(source.kind)
    try {
      if (source.kind !== 'url') {
        const video = source.kind === 'video'
        if (video ? !isVideoFile(source.file) : !source.file.type.startsWith('image/')) throw new UrlLoadFailure('type')
        if (source.file.size > (video ? MAX_VIDEO_BYTES : MAX_INPUT_BYTES)) throw new UrlLoadFailure('size')
      }
      if (source.kind === 'url' ? classifyUrl(source.url) === 'video' : source.kind === 'video') {
        const file = source.kind === 'url' ? await loadVideoFromUrl(source.url, options) : source.file
        if (signal.aborted) return
        const key = await saveVideo(file, file.name)
        // This key was never published. Only the runtime collects previously active media.
        if (signal.aborted) { await deleteVideo(key); return }
        setVideo(key)
      } else {
        const payload = source.kind === 'url' ? await loadImageFromUrl(source.url, options) : await prepareImage(source.file)
        if (signal.aborted) return
        const key = await saveImage(payload.blob, source.kind === 'url' ? urlToName(source.url) : source.file.name)
        if (signal.aborted) { await deleteImage(key); return }
        setImage({ url: key, imageDark: payload.imageDark })
        if (payload.accent !== null) applyWallpaperPalette(payload.accent, payload.imageDark)
      }
      if (source.kind === 'url') setUrlDraft(draft => draft.trim() === source.url ? '' : draft)
    } catch (error) {
      if (signal.aborted) return
      const code = error instanceof UrlLoadFailure ? error.code : 'storage'
      const text = source.kind === 'url'
        ? urlErrorText(code, t)
        : localErrorText(source.kind === 'video' ? 'background.videoError' : 'background.readError',
          code === 'size' || code === 'type' ? code : 'read', t)
      setFailure({ source, text })
    } finally {
      if (!signal.aborted) {
        active.current = null
        setBusy(null)
        setProgress('')
      }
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
          onChange={event => { setUrlDraft(event.target.value); if (failure?.source.kind === 'url') setFailure(null) }}
          onKeyDown={event => { if (event.key === 'Enter') loadFromUrl() }}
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
          <button type="button" className={css.ghostButton} onClick={() => { void load(failure.source) }}>
            {t('background.retry')}
          </button>
        )}
      </div>
    </>
  )
  return { controls, cancel, dragging, setDragging, onDrop }
}
