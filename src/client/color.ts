/**
 * Pure hex & OKLCH color helpers for the appearance customizer: parsing,
 * formatting, mixing against a mode base, translucent rgba output, and
 * Björn Ottosson OKLab/OKLCH perceptual conversions. No DOM access.
 */

/** An rgb triple with 0..255 channels. */
export interface Rgb {
  /** Red channel, 0..255. */
  r: number
  /** Green channel, 0..255. */
  g: number
  /** Blue channel, 0..255. */
  b: number
}

/** Perceptual OKLCH color coordinates. */
export interface Oklch {
  /** Perceptual lightness, 0..1. */
  l: number
  /** Chroma (colorfulness), >= 0. */
  c: number
  /** Hue angle in degrees, 0..360. */
  h: number
}

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
const RGB_RE = /^rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)/i

/**
 * Validate a user-typed hex color.
 * @param value - candidate `#rgb` or `#rrggbb` string.
 * @returns whether the value is a valid hex color.
 */
export function isHexColor(value: string): boolean {
  return HEX_RE.test(value)
}

/**
 * Parse a hex or rgb()/rgba() color to rgb channels.
 * @param value - `#rgb`, `#rrggbb`, or `rgb(r, g, b)` string.
 * @returns the parsed channels.
 */
export function parseHex(value: string): Rgb {
  const rgbMatch = RGB_RE.exec(value)
  if (rgbMatch) {
    return {
      r: Number(rgbMatch[1]),
      g: Number(rgbMatch[2]),
      b: Number(rgbMatch[3]),
    }
  }
  const hex = value.slice(1)
  if (hex.length === 3) {
    const first = hex.slice(0, 1)
    return {
      r: parseInt(first + first, 16),
      g: parseInt(hex.slice(1, 2) + hex.slice(1, 2), 16),
      b: parseInt(hex.slice(2, 3) + hex.slice(2, 3), 16),
    }
  }
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  }
}

/**
 * Format rgb channels back to a canonical lowercase `#rrggbb` string.
 * @param channels - the rgb channels to format.
 * @returns the hex color string.
 */
export function formatHex(channels: Rgb): string {
  const to = (channel: number): string => channel.toString(16).padStart(2, '0')
  return `#${to(channels.r)}${to(channels.g)}${to(channels.b)}`
}

/**
 * Mix a color toward a base by weight: `weight = 0` returns the color,
 * `weight = 1` returns the base.
 * @param value - source hex color.
 * @param base - target hex color.
 * @param weight - 0..1 fraction of the base in the result.
 * @returns the mixed hex color.
 */
export function mixHex(value: string, base: string, weight: number): string {
  const from = parseHex(value)
  const to = parseHex(base)
  const channel = (a: number, b: number): number => Math.round(a + (b - a) * weight)
  return formatHex({ r: channel(from.r, to.r), g: channel(from.g, to.g), b: channel(from.b, to.b) })
}

/**
 * Render a hex color with an alpha channel as an rgba() string.
 * @param value - `#rgb` or `#rrggbb` string.
 * @param alpha - 0..1 opacity.
 * @returns the rgba() CSS color.
 */
export function withAlpha(value: string, alpha: number): string {
  if (value === 'transparent') return 'transparent'
  const { r, g, b } = parseHex(value)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

const HEX6_RE = /^#[0-9a-fA-F]{6}$/

/**
 * Relative luminance of a 6-digit hex color, 0 (black) .. 1 (white), using
 * sRGB weights. Used to keep foreground text readable over user-picked
 * backgrounds.
 * @param value - `#rrggbb` string.
 * @returns the luminance, or 0 for malformed input.
 */
export function relativeLuminance(value: string): number {
  // Accept the #rgb shorthand too: user input can reach here un-normalized
  // within a session (the persistence sanitizer expands it only on reload),
  // and returning 0 for it misclassifies mid-tones and light grays as dark.
  const hex = /^#[0-9a-fA-F]{3}$/.test(value)
    ? `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`
    : value
  if (!HEX6_RE.test(hex)) return 0
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  const linear = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/**
 * Whether a hex color counts as "dark" for the surface-family flip (relative
 * luminance below 0.18).
 * @param value - `#rrggbb` string.
 * @returns whether the color is dark.
 */
export function isDarkColor(value: string): boolean {
  return relativeLuminance(value) < 0.18
}

/**
 * Compute the WCAG 2.1 contrast ratio between two hex colors, ranging from 1 to 21.
 * @param colorA - first `#rgb` or `#rrggbb` string.
 * @param colorB - second `#rgb` or `#rrggbb` string.
 * @returns contrast ratio (e.g., 4.5 for 4.5:1).
 */
export function contrastRatio(colorA: string, colorB: string): number {
  const lumA = relativeLuminance(colorA)
  const lumB = relativeLuminance(colorB)
  const hi = Math.max(lumA, lumB)
  const lo = Math.min(lumA, lumB)
  return (hi + 0.05) / (lo + 0.05)
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function srgbToLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function linearToSrgb(channel: number): number {
  const c = clamp01(channel)
  return c <= 0.0031308 ? 12.92 * c : 1.055 * (c ** (1 / 2.4)) - 0.055
}

function oklchToLinearRgb(l: number, c: number, cosH: number, sinH: number): [number, number, number] {
  const a = c * cosH
  const b = c * sinH

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.2914855480 * b

  const lmsL = l_ * l_ * l_
  const lmsM = m_ * m_ * m_
  const lmsS = s_ * s_ * s_

  const lr = +4.0767416621 * lmsL - 3.3077115913 * lmsM + 0.2309699292 * lmsS
  const lg = -1.2684380046 * lmsL + 2.6097574011 * lmsM - 0.3413193965 * lmsS
  const lb = -0.0041960863 * lmsL - 0.7034186147 * lmsM + 1.7076147010 * lmsS

  return [lr, lg, lb]
}

function isLinearRgbInGamut(lr: number, lg: number, lb: number): boolean {
  return lr >= 0 && lr <= 1 && lg >= 0 && lg <= 1 && lb >= 0 && lb <= 1
}

/**
 * Convert 0..255 sRGB channels to OKLCH via Björn Ottosson's OKLab transform.
 * @param r - red channel (0..255).
 * @param g - green channel (0..255).
 * @param b - blue channel (0..255).
 * @returns perceptual `{ l, c, h }` coordinates.
 */
export function rgbToOklch(r: number, g: number, b: number): Oklch {
  const lr = srgbToLinear(clamp01(r / 255))
  const lg = srgbToLinear(clamp01(g / 255))
  const lb = srgbToLinear(clamp01(b / 255))

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb

  const l_ = Math.cbrt(l)
  const m_ = Math.cbrt(m)
  const s_ = Math.cbrt(s)

  const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
  const okA = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
  const okB = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_

  const c = Math.hypot(okA, okB)
  const h = c < 1e-7 ? 0 : (((Math.atan2(okB, okA) * 180) / Math.PI) % 360 + 360) % 360

  return { l: clamp01(L), c, h }
}

/**
 * Convert a `#rgb`, `#rrggbb`, or `rgb(...)` color string to OKLCH.
 * @param hex - input color string parsed by `parseHex`.
 * @returns perceptual `{ l, c, h }` coordinates.
 */
export function hexToOklch(hex: string): Oklch {
  const { r, g, b } = parseHex(hex)
  return rgbToOklch(r, g, b)
}

/**
 * Convert OKLCH coordinates to a `#rrggbb` hex string, clamping out-of-gamut
 * chroma at constant lightness and hue via binary search in `[0, c]`.
 * @param l - perceptual lightness (clamped to `0..1`).
 * @param c - chroma (`>= 0`).
 * @param h - hue angle in degrees.
 * @returns canonical lowercase `#rrggbb` string.
 */
export function oklchToHex(l: number, c: number, h: number): string {
  const clampedL = Number.isFinite(l) ? clamp01(l) : 0
  const clampedC = Number.isFinite(c) ? Math.max(0, c) : 0
  const normH = Number.isFinite(h) ? ((h % 360) + 360) % 360 : 0
  const rad = (normH * Math.PI) / 180
  const cosH = Math.cos(rad)
  const sinH = Math.sin(rad)

  let [lr, lg, lb] = oklchToLinearRgb(clampedL, clampedC, cosH, sinH)
  if (!isLinearRgbInGamut(lr, lg, lb) && clampedC > 0) {
    let lo = 0
    let hi = clampedC
    for (let i = 0; i < 20; i += 1) {
      const mid = (lo + hi) / 2
      const [tr, tg, tb] = oklchToLinearRgb(clampedL, mid, cosH, sinH)
      if (isLinearRgbInGamut(tr, tg, tb)) {
        lo = mid
      } else {
        hi = mid
      }
    }
    ;[lr, lg, lb] = oklchToLinearRgb(clampedL, lo, cosH, sinH)
  }

  const toChannel = (linear: number): number => Math.min(255, Math.max(0, Math.round(linearToSrgb(linear) * 255)))
  return formatHex({
    r: toChannel(lr),
    g: toChannel(lg),
    b: toChannel(lb),
  })
}
