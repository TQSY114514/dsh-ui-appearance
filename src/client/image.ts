/**
 * Browser-side image preparation for the background upload: samples the
 * source brightness and accent color, and resamples only when the longest
 * edge exceeds the decode-safe bound (quality-first WebP). The payload is
 * otherwise stored as the original bytes — no recompression, no quality loss.
 */

import { hexToOklch, oklchToHex, rgbToOklch } from './color.ts'

/** Input file size cap (bytes). Deliberately generous: images persist in
 * IndexedDB, not localStorage, so this is a sanity guard against absurd
 * files (multi-hundred-MB scans), not a real constraint. */
export const MAX_INPUT_BYTES = 200 * 1024 * 1024

/** Longest-edge bound above which an image is resampled. Beyond this, decode
 * and GPU texture costs get pathological; a quality-0.95 WebP keeps it
 * visually indistinguishable. */
export const RESAMPLE_EDGE = 4096

/** Quality used when resampling oversized images. */
const RESAMPLE_QUALITY = 0.95

/** Average-brightness threshold below which an image counts as dark. */
const IMAGE_DARK_THRESHOLD = 0.35

/** Hue buckets for the accent sampler (12 bins of 30°). */
const ACCENT_HUE_BUCKETS = 12

/** Saturation floor for a pixel to count toward the accent (ignores grays). */
const ACCENT_MIN_SATURATION = 0.18

/** Target OKLCH lightness the sampled accent is normalized to. */
const ACCENT_TARGET_OKLCH_L = 0.56

/** Minimum OKLCH chroma for the normalized accent color. */
const ACCENT_MIN_OKLCH_C = 0.11

/** Maximum OKLCH chroma for the normalized accent color. */
const ACCENT_MAX_OKLCH_C = 0.17

/** MIME types accepted by the upload controls. */
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']

/** Result of preparing one image file for storage. */
export interface PreparedImage {
  /** Payload blob to persist in IndexedDB (original bytes when possible). */
  blob: Blob
  /** Whether the source sampled as dark (< 35% average brightness). */
  imageDark: boolean
  /** Dominant accent color sampled from the source, or null when absent. */
  accent: string | null
}

/** One fitted canvas size. */
interface Size {
  /** Scaled width in px. */
  width: number
  /** Scaled height in px. */
  height: number
}

/**
 * Fit a bitmap so its longest edge is at most `maxEdge`, preserving aspect.
 * @param width - source width.
 * @param height - source height.
 * @param maxEdge - longest-edge bound in px.
 * @returns the fitted size.
 */
export function fitWithin(width: number, height: number, maxEdge: number): Size {
  const safe = (v: number): number => (Number.isFinite(v) && v > 0 ? Math.round(v) : 1)
  if (!Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(maxEdge) || maxEdge <= 0) {
    return { width: safe(width), height: safe(height) }
  }
  if (width <= 0 || height <= 0) return { width: safe(width), height: safe(height) }
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/**
 * Sample the average brightness of a bitmap on a fixed small grid, so the
 * cost stays constant regardless of file size.
 * @param bmp - the decoded source bitmap.
 * @returns true when the average perceived luminance is below the dark threshold.
 */
export function sampleImageDarkness(bmp: ImageBitmap): boolean {
  const grid = 24
  const canvas = document.createElement('canvas')
  canvas.width = grid
  canvas.height = grid
  const context = canvas.getContext('2d')
  if (context === null) return false
  context.drawImage(bmp, 0, 0, grid, grid)
  let data: Uint8ClampedArray
  try {
    data = context.getImageData(0, 0, grid, grid).data
  } catch (_readbackUnavailable) {
    return false
  }
  let sum = 0
  for (let i = 0; i < data.length; i += 4) {
    // Perceived luminance weights (ITU-R BT.601), 0..1.
    const r = data[i]!
    const g = data[i + 1]!
    const b = data[i + 2]!
    sum += (0.299 * r + 0.587 * g + 0.114 * b) / 255
  }
  return sum / (grid * grid) < IMAGE_DARK_THRESHOLD
}

/**
 * Sample a dominant, readable accent color from a bitmap: bucket pixels by
 * hue (ignoring near-gray and near-black/white), weight each bucket by its
 * saturation, take the strongest bucket's average RGB, then normalize the
 * hue-preserving lightness/saturation so the result works as an accent on
 * light surfaces (dark enough for white text). Pure utility — no DOM.
 * @param bmp - the decoded source bitmap.
 * @returns a `#rrggbb` hex, or null when the image has no usable hue.
 */
export function sampleAccentColor(bmp: ImageBitmap): string | null {
  const grid = 32
  const canvas = document.createElement('canvas')
  canvas.width = grid
  canvas.height = grid
  const context = canvas.getContext('2d')
  if (context === null) return null
  context.drawImage(bmp, 0, 0, grid, grid)
  let data: Uint8ClampedArray
  try {
    data = context.getImageData(0, 0, grid, grid).data
  } catch (_readbackUnavailable) {
    return null
  }
  // Bucket accumulator: hue-bucket → [rSum, gSum, bSum, count, satSum].
  const buckets = new Array<[number, number, number, number, number]>(ACCENT_HUE_BUCKETS)
  for (let i = 0; i < ACCENT_HUE_BUCKETS; i += 1) buckets[i] = [0, 0, 0, 0, 0]
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]! / 255
    const g = data[i + 1]! / 255
    const b = data[i + 2]! / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    // Skip near-black, near-white, and near-gray pixels: they carry no hue.
    if (l < 0.08 || l > 0.92 || max - min < ACCENT_MIN_SATURATION) continue
    let hue = 0
    if (max === min) continue
    const delta = max - min
    if (max === r) hue = ((g - b) / delta + (g < b ? 6 : 0)) / 6
    else if (max === g) hue = ((b - r) / delta + 2) / 6
    else hue = ((r - g) / delta + 4) / 6
    const bucket = Math.min(ACCENT_HUE_BUCKETS - 1, Math.floor(hue * ACCENT_HUE_BUCKETS))
    const acc = buckets[bucket]!
    acc[0] += r
    acc[1] += g
    acc[2] += b
    acc[3] += 1
    acc[4] += delta
  }
  let best: [number, number, number, number, number] | undefined
  let bestScore = -1
  for (const acc of buckets) {
    if (acc[3] === 0) continue
    // Score = count × average saturation: a big colorful region wins.
    const score = acc[3] * (acc[4]! / acc[3])
    if (score > bestScore) {
      bestScore = score
      best = acc
    }
  }
  if (best === undefined) return null
  const [rSum, gSum, bSum, count] = best
  const r = rSum! / count!
  const g = gSum! / count!
  const b = bSum! / count!
  const oklch = rgbToOklch(r * 255, g * 255, b * 255)
  const targetC = Math.min(Math.max(oklch.c, ACCENT_MIN_OKLCH_C), ACCENT_MAX_OKLCH_C)
  return oklchToHex(ACCENT_TARGET_OKLCH_L, targetC, oklch.h)
}

/** One derived palette entry: role → hex. */
export interface DerivedPalette {
  /** Deep background tint carrying the wallpaper hue. */
  background: string
  /** Panel, one lightness step above the background. */
  panel: string
  /** Composer input, one lightness step above the panel. */
  input: string
  /** Muted border derived from the accent. */
  border: string
}

/**
 * Derive a coordinated palette from one accent color for dark or light mode:
 * the background family steps through perceptual OKLCH lightness, so the
 * surfaces share the wallpaper hue with uniform perceived luminance across
 * hues. The text role is deliberately left alone — the user's text color
 * stays in control.
 * @param accentHex - the sampled accent (`#rrggbb`).
 * @param isDark - whether to derive a dark or light mode palette (default true).
 * @returns the derived role colors.
 */
export function derivePalette(accentHex: string, isDark: boolean = true): DerivedPalette {
  const { c, h } = hexToOklch(accentHex)
  const hasChroma = c >= 0.005
  if (isDark) {
    const surfC = hasChroma ? Math.min(c * 0.2, 0.032) : 0
    const borderC = hasChroma ? Math.min(c * 0.16, 0.024) : 0
    return {
      background: oklchToHex(0.19, surfC, h),
      panel: oklchToHex(0.24, surfC, h),
      input: oklchToHex(0.29, surfC, h),
      border: oklchToHex(0.4, borderC, h),
    }
  }
  const surfC = hasChroma ? Math.min(c * 0.12, 0.018) : 0
  const borderC = hasChroma ? Math.min(c * 0.14, 0.022) : 0
  return {
    background: oklchToHex(0.985, surfC, h),
    panel: oklchToHex(0.955, surfC, h),
    input: '#ffffff',
    border: oklchToHex(0.895, borderC, h),
  }
}

/**
 * Prepare an image blob for the background: enforce the sanity size cap,
 * sample darkness/accent, and resample only when the longest edge exceeds
 * `RESAMPLE_EDGE` (quality-first encode, alpha preserved for PNG). Undecodable
 * formats (and animated GIFs within the edge bound) pass through as-is.
 * @param source - the image payload to prepare.
 * @returns the prepared payload with its sampled metadata.
 */
export async function prepareImage(source: Blob): Promise<PreparedImage> {
  if (!source.type.startsWith('image/')) throw new Error(`unsupported file type "${source.type}"`)
  if (source.size > MAX_INPUT_BYTES) {
    throw new Error(`image exceeds the ${MAX_INPUT_BYTES / 1024 / 1024}MB input limit`)
  }
  const bitmap = await tryDecode(source)
  if (bitmap === undefined) {
    // Undecodable here (or animated formats decode to a single frame — but
    // since we keep the original bytes, animation survives below the bound).
    return { blob: source, imageDark: false, accent: null }
  }
  try {
    const imageDark = sampleImageDarkness(bitmap)
    const accent = sampleAccentColor(bitmap)
    if (Math.max(bitmap.width, bitmap.height) <= RESAMPLE_EDGE) {
      return { blob: source, imageDark, accent }
    }
    const blob = await resampleWithinEdge(bitmap, source.type === 'image/png')
    return { blob, imageDark, accent }
  } finally {
    bitmap.close()
  }
}

/** Decode the blob to a bitmap, or undefined when the format is unsupported. */
async function tryDecode(source: Blob): Promise<ImageBitmap | undefined> {
  try {
    return await createImageBitmap(source)
  } catch (_unsupportedImageFormat) {
    return undefined
  }
}

/**
 * Resample an oversized bitmap down to the `RESAMPLE_EDGE` bound. Encodes
 * WebP at near-lossless quality; browsers without WebP encoding fall back to
 * PNG (lossless, larger). Animated sources lose animation here — accepted,
 * since only >4096px files take this path.
 * @param bitmap - decoded oversized source.
 * @param keepAlpha - whether to preserve a transparent channel (PNG).
 * @returns the resampled blob.
 */
async function resampleWithinEdge(bitmap: ImageBitmap, keepAlpha: boolean): Promise<Blob> {
  const size = fitWithin(bitmap.width, bitmap.height, RESAMPLE_EDGE)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (ctx === null) throw new Error('canvas unavailable for resampling')
  ctx.drawImage(bitmap, 0, 0, size.width, size.height)
  return canvasToBlob(canvas, keepAlpha, RESAMPLE_QUALITY)
}

/**
 * Encode a canvas to a blob: PNG keeps alpha; everything else prefers WebP
 * at the given quality and falls back through PNG when WebP is unsupported.
 * @param canvas - the drawn canvas.
 * @param keepAlpha - whether transparency must survive.
 * @param quality - encoder quality for lossy formats.
 * @returns the encoded blob, rejecting when encoding fails entirely.
 */
function canvasToBlob(canvas: HTMLCanvasElement, keepAlpha: boolean, quality: number): Promise<Blob> {
  const type = keepAlpha ? 'image/png' : 'image/webp'
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob !== null && blob.type === type) { resolve(blob); return }
        // WebP unsupported (blob null or silently re-typed): PNG fallback.
        canvas.toBlob(
          (fallback) => {
            if (fallback === null) reject(new Error('image encoding failed'))
            else resolve(fallback)
          },
          'image/png',
        )
      },
      type,
      quality,
    )
  })
}
