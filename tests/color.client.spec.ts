/** Pure hex color helpers. */
import { describe, expect, it } from 'vitest'
import {
  contrastRatio, formatHex, hexToOklch, isHexColor, mixHex, oklchToHex, parseHex, relativeLuminance, rgbToOklch,
  withAlpha,
} from '../src/client/color.ts'

describe('isHexColor', () => {
  it('accepts 3- and 6-digit hex with or without leading hash formality', () => {
    expect(isHexColor('#abc')).toBe(true)
    expect(isHexColor('#aabbcc')).toBe(true)
    expect(isHexColor('#ABC')).toBe(true)
    expect(isHexColor('#ABCDEF')).toBe(true)
  })

  it('rejects malformed values', () => {
    expect(isHexColor('')).toBe(false)
    expect(isHexColor('#ab')).toBe(false)
    expect(isHexColor('#1234')).toBe(false)
    expect(isHexColor('#ggg')).toBe(false)
    expect(isHexColor('aabbcc')).toBe(false)
  })
})

describe('parseHex', () => {
  it('expands 3-digit hex to full channels', () => {
    expect(parseHex('#abc')).toEqual({ r: 170, g: 187, b: 204 })
    expect(parseHex('#000')).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('parses 6-digit hex', () => {
    expect(parseHex('#102030')).toEqual({ r: 16, g: 32, b: 48 })
  })

  it('parses rgb() and rgba() strings without NaN', () => {
    expect(parseHex('rgb(67, 69, 74)')).toEqual({ r: 67, g: 69, b: 74 })
    expect(parseHex('rgba(53, 54, 56, 0.8)')).toEqual({ r: 53, g: 54, b: 56 })
  })
})

describe('formatHex', () => {
  it('round-trips parsed channels into lowercase 6-digit hex', () => {
    expect(formatHex({ r: 16, g: 32, b: 48 })).toBe('#102030')
    expect(formatHex(parseHex('#Ff0A11'))).toBe('#ff0a11')
  })
})

describe('mixHex', () => {
  it('returns the source at weight 0 and the base at weight 1', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000')
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff')
  })

  it('mixes halfway between black and white', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080')
  })

  it('mixes channels independently', () => {
    expect(mixHex('#ff0000', '#0000ff', 0.5)).toBe('#800080')
  })
})

describe('withAlpha', () => {
  it('renders an rgba() string from a hex color', () => {
    expect(withAlpha('#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)')
    expect(withAlpha('#00f', 1)).toBe('rgba(0, 0, 255, 1)')
  })

  it('short-circuits transparent without calculating NaN', () => {
    expect(withAlpha('transparent', 0.5)).toBe('transparent')
  })
})

describe('contrastRatio', () => {
  it('calculates WCAG contrast between black and white as 21', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1)
  })

  it('calculates contrast between identical colors as 1', () => {
    expect(contrastRatio('#123456', '#123456')).toBeCloseTo(1, 4)
  })

  it('handles shorthand hex correctly', () => {
    expect(contrastRatio('#000', '#fff')).toBeCloseTo(21, 1)
  })
})

describe('OKLCH conversions', () => {
  it('round-trips white, black, gray, and primary sRGB colors accurately', () => {
    const samples = ['#ffffff', '#000000', '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00']
    for (const hex of samples) {
      const { l, c, h } = hexToOklch(hex)
      expect(l).toBeGreaterThanOrEqual(0)
      expect(l).toBeLessThanOrEqual(1)
      expect(c).toBeGreaterThanOrEqual(0)
      expect(h).toBeGreaterThanOrEqual(0)
      expect(h).toBeLessThan(360)
      expect(oklchToHex(l, c, h)).toBe(hex)
    }

    const white = rgbToOklch(255, 255, 255)
    expect(white.l).toBeCloseTo(1, 5)
    expect(white.c).toBeCloseTo(0, 5)

    const black = rgbToOklch(0, 0, 0)
    expect(black.l).toBeCloseTo(0, 5)
    expect(black.c).toBeCloseTo(0, 5)

    const gray = rgbToOklch(128, 128, 128)
    expect(gray.c).toBeCloseTo(0, 5)
  })

  it('clamps out-of-gamut chroma and out-of-range inputs without NaN or invalid hex', () => {
    const cases: Array<[number, number, number]> = [
      [0.7, 0.5, 140],
      [0.5, 10, 30],
      [1.5, 0.4, 240],
      [-0.2, 0.2, 0],
      [0.5, -0.3, 180],
      [Number.NaN, 0.2, 120],
    ]
    for (const [l, c, h] of cases) {
      const hex = oklchToHex(l, c, h)
      expect(hex).toMatch(/^#[0-9a-f]{6}$/)
    }
    expect(oklchToHex(1.5, 0.4, 240)).toBe('#ffffff')
    expect(oklchToHex(-0.2, 0.2, 0)).toBe('#000000')
  })

  it('preserves hue during out-of-gamut chroma reduction and wraps hue angles', () => {
    for (const targetHue of [25, 90, 145, 220, 310]) {
      const clampedHex = oklchToHex(0.65, 0.35, targetHue)
      const roundTripped = hexToOklch(clampedHex)
      const diff = Math.abs(roundTripped.h - targetHue)
      const angularDiff = Math.min(diff, 360 - diff)
      expect(angularDiff).toBeLessThan(1.5)
    }
    expect(oklchToHex(0.65, 0.12, -30)).toBe(oklchToHex(0.65, 0.12, 330))
    expect(oklchToHex(0.65, 0.12, 390)).toBe(oklchToHex(0.65, 0.12, 30))
  })

  it('uses consistent IEC 61966-2-1 sRGB linear segment at #0a0a0a and guards non-finite rgbToOklch channels', () => {
    const lum = relativeLuminance('#0a0a0a')
    const oklch = hexToOklch('#0a0a0a')
    expect(lum).toBeCloseTo((10 / 255) / 12.92, 10)
    expect(lum).toBeCloseTo(oklch.l ** 3, 6)

    const nonFinite = rgbToOklch(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY)
    expect(nonFinite).toEqual({ l: 0, c: 0, h: 0 })
    const partialNonFinite = rgbToOklch(Number.NaN, 255, 0)
    expect(Number.isFinite(partialNonFinite.l)).toBe(true)
    expect(Number.isFinite(partialNonFinite.c)).toBe(true)
    expect(Number.isFinite(partialNonFinite.h)).toBe(true)
    expect(partialNonFinite).toEqual(rgbToOklch(0, 255, 0))
  })
})
