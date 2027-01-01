import { useEffect, useRef, useState } from 'react'
import { isHexColor } from './color.ts'
import css from './AppearanceCustomizerRow.module.css'

/** Freeze host transitions while a control is being dragged so rapid token
 * updates render at full frame rate (see the applier stylesheet rule). */
const beginDragFreeze = (): void => { document.body.setAttribute('data-dsw-sliding', '') }
const endDragFreeze = (): void => { document.body.removeAttribute('data-dsw-sliding') }

/** One color field row: native swatch + hex text input. */
export function ColorField(props: {
  label: string
  value: string
  stock: string
  onChange: (hex: string) => void
}) {
  const { label, value, stock, onChange } = props
  const effectiveValue = value === '' ? stock : value
  const [draft, setDraft] = useState(effectiveValue)
  useEffect(() => { setDraft(effectiveValue) }, [effectiveValue])
  const commit = (): void => {
    const hex = draft.trim().toLowerCase()
    if (hex === effectiveValue.toLowerCase()) return
    if (hex === '' || hex === stock.toLowerCase()) {
      onChange('')
      setDraft(stock)
      return
    }
    if (isHexColor(hex)) {
      onChange(hex)
    } else {
      setDraft(effectiveValue)
    }
  }
  return (
    <label className={css.colorField}>
      <span className={css.colorLabel}>{label}</span>
      <span className={css.colorSwatch} style={{ backgroundColor: effectiveValue }}>
        <input
          type="color"
          className={css.colorSwatchInput}
          aria-label={`${label} (color picker)`}
          value={effectiveValue}
          onPointerDown={beginDragFreeze}
          onPointerCancel={endDragFreeze}
          onBlur={endDragFreeze}
          onChange={event => { onChange(event.target.value) }}
        />
      </span>
      <input
        type="text"
        className={css.colorHex}
        aria-label={`${label} (hex)`}
        placeholder={stock}
        value={draft}
        spellCheck={false}
        onChange={event => { setDraft(event.target.value) }}
        onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') commit() }}
      />
    </label>
  )
}

function focusEditor(input: HTMLInputElement | null): void {
  input?.focus()
  input?.select()
}

/** One labeled slider with a formatted value readout. */
export function Slider(props: {
  label: string
  value: number
  defaultValue: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  onChange: (value: number) => void
}) {
  const { label, value, min, max, step, format, onChange } = props
  const [draft, setDraft] = useState<string | null>(null)
  const restoreFocus = useRef(false)
  const scale = step === 1 ? 1 : 100
  const unit = scale === 1 ? 'px' : '%'
  const update = (raw: string): void => {
    setDraft(raw)
    if (!/^[+-]?\d+$/.test(raw)) return
    const next = Math.min(max, Math.max(min, Number(raw) / scale)) || 0
    if (next !== value) onChange(next)
  }
  return (
    <div className={css.sliderRow}>
      <span className={css.sliderLabel}>{label}</span>
      <input
        type="range"
        onDoubleClick={() => { onChange(props.defaultValue) }}
        className={css.slider}
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={beginDragFreeze}
        onPointerUp={endDragFreeze}
        onPointerCancel={endDragFreeze}
        onChange={event => { onChange(Number(event.target.value)) }}
      />
      {draft === null ? (
        <button type="button" className={css.sliderValue} aria-label={`${label} ${format(value)}`}
          ref={button => {
            if (button && restoreFocus.current) {
              restoreFocus.current = false
              button.focus()
            }
          }}
          onClick={() => { setDraft(String(Math.round(value * scale))) }}
        >{format(value)}</button>
      ) : (
        <input className={css.sliderValue} aria-label={`${label} (${unit})`}
          inputMode={min < 0 ? 'text' : 'numeric'} value={draft}
          ref={focusEditor}
          onChange={event => { update(event.target.value) }}
          onBlur={() => { setDraft(null) }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              restoreFocus.current = true
              setDraft(null)
            }
          }}
        />
      )}
    </div>
  )
}