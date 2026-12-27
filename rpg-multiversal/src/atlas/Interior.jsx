import { useEffect, useRef, useState } from 'react'
import Viewport from './Viewport'
import Compass from './Compass'

/** Mapa interno (Floresta de Jura, El Dorado, Morada dos Espíritos...): ilustração com pontos clicáveis. */
export default function Interior({ it, onClose, onGo, master, guests = [], onGuest, shown = true, onShow }) {
  const [sel, setSel] = useState(0)
  const [ready, setReady] = useState(false)
  const vp = useRef(null)
  const box = useRef(null)
  const s = it.spots[sel]
  useEffect(() => { setSel(0); setReady(false) }, [it.id])
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', k)
    document.body.classList.add('atlas-lock')
    box.current?.focus()
    return () => { removeEventListener('keydown', k); document.body.classList.remove('atlas-lock') }
  }, [onClose])
  const choose = (i, focus = true) => { setSel(i); if (focus && vp.current) vp.current.focus(it.spots[i].x, it.spots[i].y, 2) }
  return (
    <div className="interior" role="dialog" aria-modal="true" aria-label={it.name} ref={box} tabIndex={-1}>
      <div className="interior-head">
        <h3>{it.name}</h3>
        <select value={sel} onChange={(e) => choose(+e.target.value)} aria-label="Escolher ponto">
          {it.spots.map((p, i) => <option key={i} value={i}>{p.name}</option>)}
        </select>
        <button type="button" className="btn small" onClick={onClose} aria-label="Fechar">✕</button>
      </div>
      <div className="interior-body">
        <div className="atlas-map" style={{ '--ratio': it.ratio || 2 }}>
          <Viewport key={it.id} ref={vp} ratio={it.ratio || 2} className="atlas-vp">
            <img src={it.image} alt={it.name} draggable="false" className="atlas-img" onLoad={() => setReady(true)} />
            {ready && it.spots.map((p, i) => (
              <button key={i} type="button" className={`pin int-pin${i === sel ? ' on' : ''}${p.seat ? ' seat' : ''}`} style={{ left: `${p.x}%`, top: `${p.y}%` }} onClick={() => choose(i, false)} aria-label={p.name} aria-pressed={i === sel}>
                <i className="pin-dot" />
                <span className="pin-label"><b>{p.seat ? `${p.label}${guests[i] ? ` · ${guests[i]}` : ''}` : p.label || p.name}</b></span>
              </button>
            ))}
          </Viewport>
          <Compass />
          <div className="atlas-tools" role="group" aria-label="Controles do mapa interno">
            <button type="button" className="btn small" onClick={() => vp.current?.zoomBy(1.5)} aria-label="Aproximar">＋</button>
            <button type="button" className="btn small" onClick={() => vp.current?.zoomBy(1 / 1.5)} aria-label="Afastar">－</button>
            <button type="button" className="btn small" onClick={() => vp.current?.reset()} aria-label="Ver tudo">⤢</button>
          </div>
        </div>
        <div className="atlas-info">
          {master && it.secret && (
            <div className="row wrap" style={{ marginBottom: 10 }}>
              <button type="button" className={'btn small' + (shown ? '' : ' primary')} onClick={() => onShow(!shown)}>{shown ? '🌫 Esconder dos players' : '👁 Mostrar para os players'}</button>
              {!shown && <small className="muted">Só você vê este mapa.</small>}
            </div>
          )}
          <h4 style={{ marginTop: 0 }}>{s?.name}</h4>
          {s?.desc ? <p>{s.desc}</p> : <p className="muted">{s?.seat ? 'Lugar à mesa do conselho de Walpurgis.' : ''}</p>}
          {s?.seat && (master
            ? <label className="field"><span>Quem senta aqui</span><input key={sel} defaultValue={guests[sel] || ''} maxLength={32} placeholder="Livre" onBlur={(e) => e.target.value.trim() !== (guests[sel] || '') && onGuest(sel, e.target.value.trim())} /></label>
            : <p><b>{guests[sel] || 'Livre'}</b></p>)}
          {it.spots.some((p) => p.seat) && <p className="muted small">{guests.filter(Boolean).length} de 12 lugares ocupados</p>}
          <div className="row wrap">
            {it.spots.map((p, i) => <button key={i} type="button" className={'btn small' + (i === sel ? ' primary' : '')} onClick={() => choose(i)}>{p.seat ? `${p.label} · ${guests[i] || 'Livre'}` : p.name}</button>)}
          </div>
          {onGo && <button type="button" className="btn small" style={{ marginTop: 10 }} onClick={onGo}>Ver no mapa do mundo</button>}
        </div>
      </div>
    </div>
  )
}
