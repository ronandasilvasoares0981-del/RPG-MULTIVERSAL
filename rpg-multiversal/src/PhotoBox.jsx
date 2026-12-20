import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { drawCover, loadImage, resizeImage } from './lib'
import { Modal } from './ui'

const W = 350
const H = 500 // moldura 7:10

export function AdjustedPhoto({ src, adj, label = 'Foto' }) {
  const ref = useRef(null)
  const [bad, setBad] = useState(false)
  useEffect(() => {
    let off = false
    const cv = ref.current
    if (!cv) return
    const ctx = cv.getContext('2d')
    cv.width = W
    cv.height = H
    ctx.clearRect(0, 0, W, H)
    setBad(false)
    if (!src) return
    loadImage(src).then((img) => { if (!off) drawCover(ctx, img, 0, 0, W, H, adj) }).catch(() => { if (!off) setBad(true) })
    return () => { off = true }
  }, [src, adj?.x, adj?.y, adj?.z])
  return (
    <div className="photo" role="img" aria-label={label}>
      <canvas ref={ref} />
      {!src || bad ? <span className="photo-empty">{bad ? 'Não deu para carregar a foto' : 'Sem foto'}</span> : null}
    </div>
  )
}

function Cropper({ src, adj, onSave, onClose }) {
  const [a, setA] = useState({ x: adj?.x || 0, y: adj?.y || 0, z: adj?.z || 1 })
  const [dim, setDim] = useState(null)
  const drag = useRef(null)
  const box = useRef(null)
  useEffect(() => { loadImage(src).then((i) => setDim({ w: i.width, h: i.height })).catch(() => {}) }, [src])

  const maxShift = () => {
    const el = box.current
    if (!dim || !el) return { x: 0, y: 0 }
    const dw = el.clientWidth
    const dh = el.clientHeight
    const s = Math.max(dw / dim.w, dh / dim.h) * a.z
    return { x: Math.max(0, (dim.w * s - dw) / 2), y: Math.max(0, (dim.h * s - dh) / 2) }
  }
  const clamp = (v) => Math.max(-1, Math.min(1, v))
  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, a } }
  const move = (e) => {
    const d = drag.current
    if (!d) return
    const m = maxShift()
    setA({ ...d.a, x: m.x ? clamp(d.a.x + (e.clientX - d.x) / m.x) : 0, y: m.y ? clamp(d.a.y + (e.clientY - d.y) / m.y) : 0 })
  }
  const up = () => { drag.current = null }

  return (
    <Modal onClose={onClose}>
      <h3>Ajustar foto</h3>
      <p className="muted small">Arraste para mover e use o controle para dar zoom.</p>
      <div ref={box} className="crop-box" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ touchAction: 'none' }}>
        <AdjustedPhoto src={src} adj={a} />
      </div>
      <label className="field"><span>Zoom</span>
        <input type="range" min="1" max="4" step="0.01" value={a.z} onChange={(e) => setA((p) => ({ ...p, z: +e.target.value }))} />
      </label>
      <div className="row">
        <button className="btn" onClick={() => setA({ x: 0, y: 0, z: 1 })}>Centralizar</button>
        <button className="btn primary" onClick={() => onSave(a)}>Salvar</button>
      </div>
    </Modal>
  )
}

export default function PhotoBox({ src, adj, canEdit, charId, onChange, label }) {
  const fileRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [crop, setCrop] = useState(false)
  const [err, setErr] = useState('')

  async function pick(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setBusy(true)
    setErr('')
    try {
      const blob = await resizeImage(f, 1100)
      const path = `${charId}/${Date.now()}.jpg`
      const { error } = await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' })
      if (error) throw error
      onChange({ src: supabase.storage.from('photos').getPublicUrl(path).data.publicUrl, adj: { x: 0, y: 0, z: 1 } })
    } catch (er) {
      setErr(er.message || 'Falha ao enviar a foto')
    } finally { setBusy(false) }
  }

  return (
    <div className="photobox">
      <AdjustedPhoto src={src} adj={adj} label={label} />
      {canEdit && (
        <div className="photo-actions">
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={pick} />
          <button className="btn small" onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? 'Enviando…' : src ? 'Trocar' : 'Enviar foto'}</button>
          {src && <button className="btn small" onClick={() => setCrop(true)}>Ajustar</button>}
          {src && <button className="btn small" onClick={() => onChange({ src: '', adj: { x: 0, y: 0, z: 1 } })} aria-label="Remover foto">✕</button>}
        </div>
      )}
      {err && <small className="notice">{err}</small>}
      <small className="muted">Ideal: 700 × 1000 px (7:10)</small>
      {crop && <Cropper src={src} adj={adj} onClose={() => setCrop(false)} onSave={(a) => { onChange({ src, adj: a }); setCrop(false) }} />}
    </div>
  )
}
