import { useLayoutEffect, useRef, useState } from 'react'

/** Bênção / Maldição / Elementos: quadro de texto que recolhe quando é longo. */
export default function LoreNote({ kind = 'neutral', icon, title, text, lines = 3 }) {
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => {
      if (open) return
      setLong(el.scrollHeight > el.clientHeight + 2)
    }
    check()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [text, open])
  if (!text) return null
  return (
    <div className={`lore-note ${kind}`}>
      <div className="lore-title"><span aria-hidden="true">{icon}</span> {title}</div>
      <p ref={ref} className={'lore-text' + (open ? '' : ' clamp')} style={open ? undefined : { WebkitLineClamp: lines }}>{text}</p>
      {(long || open) && (
        <button type="button" className="linkish lore-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Mostrar menos' : 'Ler tudo'}
        </button>
      )}
    </div>
  )
}
