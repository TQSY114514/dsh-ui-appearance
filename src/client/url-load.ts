/**
 * Loading background media from a remote URL: fetch the resource, then feed
 * it through the same image/video pipelines as local uploads (preparation,
 * darkness sampling, IndexedDB storage).
 */

import { MAX_INPUT_BYTES, prepareImage, type PreparedImage } from './image.ts'
import { MAX_VIDEO_BYTES } from './video-store.ts'

/** Media kinds the URL input can produce. */
export type UrlMediaKind = 'image' | 'video'

/** Video extensions the URL classifier recognizes. */
const VIDEO_EXT = /\.(mp4|webm|ogv|ogg|mov|mkv|m4v)([?#]|$)/i

/** User-facing failure codes for remote loads. */
export type UrlLoadError = 'network' | 'processing' | 'storage' | 'http' | 'type' | 'size'

/** A remote-load failure carrying a user-facing code. */
export class UrlLoadFailure extends Error {
  /** The user-facing failure code. */
  public readonly code: UrlLoadError
  constructor(code: UrlLoadError) {
    super(code)
    this.code = code
  }
}

/**
 * Guess the media kind from the URL. Extension-based; unknown extensions
 * default to image (a wrong guess surfaces as a type error after fetch).
 * @param url - the remote URL.
 * @returns the guessed kind.
 */
export function classifyUrl(url: string): UrlMediaKind {
  return VIDEO_EXT.test(url) ? 'video' : 'image'
}

interface DownloadOptions {
  signal: AbortSignal
  progress: (bytes: number, total: number) => void
}

/** Bound the decoded stream even if Content-Length is missing or inaccurate. */
export async function fetchBlob(url: string, options?: DownloadOptions): Promise<Blob> {
  const max = classifyUrl(url) === 'video' ? MAX_VIDEO_BYTES : MAX_INPUT_BYTES
  let bytes = 0
  try {
    const response = await fetch(url, { mode: 'cors', signal: options?.signal })
    const encoding = response.headers?.get('content-encoding')
    const length = Number(response.headers?.get('content-length'))
    // A compressed Content-Length counts transfer bytes, not decoded bytes.
    const total = (!encoding || encoding === 'identity') && length > 0 ? length : 0
    if (!response.ok || total > max) {
      void response.body?.cancel().catch(() => {})
      throw new UrlLoadFailure(response.ok ? 'size' : 'http')
    }
    let body = response
    if (response.body) {
      let last = -1
      const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.byteLength
          if (bytes > max) throw new UrlLoadFailure('size')
          const tick = total ? Math.min(99, Math.floor(bytes * 100 / total)) : Math.floor(bytes / 1048576)
          if (tick !== last) options?.progress(bytes, total)
          last = tick
          controller.enqueue(chunk)
        },
      }))
      body = new Response(stream, { headers: response.headers })
    }
    const blob = await body.blob()
    if (blob.size === 0) throw new UrlLoadFailure('network')
    if (blob.size > max) throw new UrlLoadFailure('size')
    return blob
  } catch (error) {
    if (bytes > max) throw new UrlLoadFailure('size')
    if (error instanceof UrlLoadFailure) throw error
    // Browsers deliberately expose CORS and transport failures identically.
    throw new UrlLoadFailure('network')
  }
}

/**
 * Derive a display name from the URL path (the stored record's name).
 * @param url - the remote URL.
 * @returns the file-name part of the path, or 'background'.
 */
export function urlToName(url: string): string {
  try {
    const name = new URL(url).pathname.split('/').pop()
    return name !== undefined && name !== '' ? name : 'background'
  } catch {
    return 'background'
  }
}

/** Fallback MIME per guessed kind when the server omits Content-Type. */
function mimeFor(kind: UrlMediaKind): string {
  return kind === 'video' ? 'video/mp4' : 'image/jpeg'
}

/**
 * Load an image from a URL through the preparation pipeline.
 * @param url - the remote image URL.
 * @returns the prepared result (blob + darkness flag).
 * @throws UrlLoadFailure with a 'type' or 'size' code past the fetch stage.
 */
export async function loadImageFromUrl(url: string, options?: DownloadOptions): Promise<PreparedImage> {
  const kind = classifyUrl(url)
  const blob = await fetchBlob(url, options)
  const type = blob.type === '' ? mimeFor(kind) : blob.type
  if (!type.startsWith('image/')) throw new UrlLoadFailure('type')
  if (blob.size > MAX_INPUT_BYTES) throw new UrlLoadFailure('size')
  try {
    return await prepareImage(new File([blob], urlToName(url), { type }))
  } catch {
    throw new UrlLoadFailure('processing')
  }
}

/**
 * Load a video from a URL into a File ready for the IndexedDB store.
 * @param url - the remote video URL.
 * @returns the video file.
 * @throws UrlLoadFailure with a 'type' or 'size' code past the fetch stage.
 */
export async function loadVideoFromUrl(url: string, options?: DownloadOptions): Promise<File> {
  const kind = classifyUrl(url)
  const blob = await fetchBlob(url, options)
  const type = blob.type === '' ? mimeFor(kind) : blob.type
  if (!type.startsWith('video/')) throw new UrlLoadFailure('type')
  if (blob.size > MAX_VIDEO_BYTES) throw new UrlLoadFailure('size')
  return new File([blob], urlToName(url), { type })
}
