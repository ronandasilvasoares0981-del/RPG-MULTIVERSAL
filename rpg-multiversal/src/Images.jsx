import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { resizeImage, uid } from './lib'
import { Modal } from './ui'

/** Reduz e envia uma imagem para o Storage (pasta da ficha). Devolve o link público. */
export async function uploadImage(charId, file, max = 1400, ready = false) {
  const blob = ready ? file : await resizeImage(file, max)
  const path = `${charId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`
  const { error } = await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw error
  return supabase.storage.from('photos').getPublicUrl(path).data.publicUrl
}

/** Imagem ampliada (toque para fechar). */
export function Lightbox({ src, caption, onClose }) {
  return (
    <Modal onClose={onClose} wide>
      <figure className="lightbox">
        <img src={src} alt={caption || 'Imagem'} />
        {caption && <figcaption>{caption}</figcaption>}
      </figure>
    </Modal>
  )
}

const OUT = 600 // largura da foto recortada salva (px)
export const SHAPES = { retrato: { label: 'Retrato (como o cartão)', r: 7 / 10 }, quadrada: { label: 'Quadrada', r: 1 } }

/** Recorte da foto: arraste para posicionar e use o zoom. Devolve um JPG (600 px de largura). */
export function PhotoCropper({ file, shape: shape0 = 'retrato', onDone, onCancel }) {
  const [url] = useState(() => URL.createObjectURL(file))
  const [nat, setNat] = useState(null) // { w, h }
  const [shape, setShape] = useState(SHAPES[shape0] ? shape0 : 'retrato')
  const [z, setZ] = useState(1) // 1 = cobre o quadro
  const [pos, setPos] = useState({ x: 0, y: 0 }) // deslocamento do centro (px do quadro)
  const [busy, setBusy] = useState(false)
  const box = useRef(null)
  const drag = useRef(null)
  const [S, setS] = useState(260)
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  useEffect(() => {
    const fit = () => setS(Math.round(Math.min(260, (box.current?.parentElement?.clientWidth || 260))))
    fit(); window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  const ratio = SHAPES[shape].r
  const W = S, H = Math.round(S / ratio)
  const base = nat ? Math.max(W / nat.w, H / nat.h) : 1
  const k = base * z
  const w = nat ? nat.w * k : W
  const h = nat ? nat.h * k : H
  const clamp = (p) => ({ x: Math.max(-(w - W) / 2, Math.min((w - W) / 2, p.x)), y: Math.max(-(h - H) / 2, Math.min((h - H) / 2, p.y)) })
  const cp = clamp(pos)
  const down = (e) => { e.currentTarget.setPointerCapture?.(e.pointerId); drag.current = { sx: e.clientX, sy: e.clientY, ...cp } }
  const move = (e) => { const d = drag.current; if (d) setPos(clamp({ x: d.x + e.clientX - d.sx, y: d.y + e.clientY - d.sy })) }
  const up = () => { drag.current = null }
  const wheel = (e) => setZ((v) => Math.max(1, Math.min(4, v * (e.deltaY < 0 ? 1.08 : 1 / 1.08))))
  const save = () => {
    if (!nat) return
    setBusy(true)
    const img = new Image()
    img.onload = () => {
      const ow = OUT, oh = Math.round(OUT / ratio)
      const c = document.createElement('canvas'); c.width = ow; c.height = oh
      // canto do quadro em coordenadas da imagem original
      const sx = (w / 2 - W / 2 - cp.x) / k, sy = (h / 2 - H / 2 - cp.y) / k
      const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, ow, oh)
      g.drawImage(img, sx, sy, W / k, H / k, 0, 0, ow, oh)
      c.toBlob((b) => { setBusy(false); if (b) onDone(b, shape) }, 'image/jpeg', 0.88)
    }
    img.src = url
  }
  return (
    <Modal onClose={onCancel}>
      <div className="cropper">
        <h3>Foto do item</h3>
        <div className="crop-shapes" role="group" aria-label="Formato da foto">
          {Object.entries(SHAPES).map(([k2, v]) => (
            <button key={k2} type="button" className={'btn small' + (shape === k2 ? ' primary' : '')} aria-pressed={shape === k2} onClick={() => { setShape(k2); setPos({ x: 0, y: 0 }) }}>{v.label}</button>
          ))}
        </div>
        <p className="muted small">Arraste para posicionar. Use o zoom para aproximar.</p>
        <div className="crop-frame" ref={box} style={{ width: W, height: H }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel}>
          <img src={url} alt="" draggable={false} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={{ width: w, height: h, transform: `translate(${(W - w) / 2 + cp.x}px, ${(H - h) / 2 + cp.y}px)` }} />
        </div>
        <label className="crop-zoom"><span>Zoom</span>
          <input type="range" min="1" max="4" step="0.01" value={z} onChange={(e) => setZ(Number(e.target.value))} aria-label="Zoom da foto" />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCancel}>Cancelar</button>
          <button type="button" className="btn primary" onClick={save} disabled={!nat || busy}>{busy ? 'Recortando…' : 'Usar foto'}</button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * Botão que escolhe imagem(ns) do aparelho e envia.
 * Com `crop`, abre o recorte antes; onUploaded(src, { shape, orig }) — `orig` é a foto inteira (para Ajustar depois).
 * Com `adjust` (link da foto original), não abre o seletor: reabre o recorte nessa foto.
 */
export function ImageButton({ charId, multiple, crop: withCrop, shape, adjust, onUploaded, label = '📷 Adicionar foto', className = 'btn small' }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(0)
  const [err, setErr] = useState('')
  const [crop, setCrop] = useState(null) // { file, orig }
  const sendCrop = async (blob, sh) => {
    const c = crop
    setCrop(null); setErr(''); setBusy(1)
    try {
      // guarda a foto inteira uma vez, para poder reajustar o recorte sem perder as bordas
      const orig = c.orig || await uploadImage(charId, c.file, 1400)
      onUploaded(await uploadImage(charId, blob, OUT, true), { shape: sh, orig })
    } catch (er) { setErr(er.message || 'Falha ao enviar a imagem') } finally { setBusy(0) }
  }
  const openAdjust = async () => {
    setErr(''); setBusy(1)
    try {
      const r = await fetch(adjust, { mode: 'cors' })
      if (!r.ok) throw new Error('Não consegui abrir a foto original')
      const b = await r.blob()
      setCrop({ file: new File([b], 'foto.jpg', { type: b.type || 'image/jpeg' }), orig: adjust })
    } catch (er) { setErr(er.message || 'Não consegui abrir a foto original') } finally { setBusy(0) }
  }
  const pick = async (e) => {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (!files.length) return
    if (withCrop) {
      if (!files[0].type.startsWith('image/')) { setErr(`"${files[0].name}" não é uma imagem`); return }
      setCrop({ file: files[0], orig: null }); return
    }
    setErr('')
    setBusy(files.length)
    for (const f of files) {
      try {
        if (!f.type.startsWith('image/')) throw new Error(`"${f.name}" não é uma imagem`)
        const src = await uploadImage(charId, f)
        onUploaded(src)
      } catch (er) {
        setErr(er.message || 'Falha ao enviar a imagem')
      } finally { setBusy((b) => b - 1) }
    }
  }
  return (
    <span className="img-btn">
      {!adjust && <input ref={ref} type="file" accept="image/*" multiple={multiple} hidden onChange={pick} />}
      <button type="button" className={className} onClick={() => (adjust ? openAdjust() : ref.current?.click())} disabled={busy > 0}>
        {busy > 0 ? `Enviando${busy > 1 ? ` (${busy})` : ''}…` : label}
      </button>
      {err && <small className="notice">{err}</small>}
      {crop && <PhotoCropper file={crop.file} shape={shape} onDone={sendCrop} onCancel={() => setCrop(null)} />}
    </span>
  )
}

/** Galeria de imagens com legenda. `images` = [{ id, src, caption }] */
export function Gallery({ images, canEdit, charId, onChange }) {
  const [open, setOpen] = useState(null)
  const list = images || []
  const upd = (id, patch) => onChange(list.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const move = (i, d) => {
    const n = list.slice()
    const j = i + d
    if (j < 0 || j >= n.length) return
    ;[n[i], n[j]] = [n[j], n[i]]
    onChange(n)
  }
  if (!list.length && !canEdit) return null
  return (
    <div className="gallery-wrap">
      {list.length > 0 && (
        <div className="gallery">
          {list.map((im, i) => (
            <figure key={im.id} className="gallery-item">
              <button type="button" className="gallery-img" onClick={() => setOpen(im)} aria-label={`Ampliar ${im.caption || 'imagem'}`}>
                <img src={im.src} alt={im.caption || 'Imagem da história'} loading="lazy" />
              </button>
              {canEdit ? (
                <>
                  <input className="gallery-caption" value={im.caption || ''} maxLength={140} placeholder="Legenda (opcional)"
                    onChange={(e) => upd(im.id, { caption: e.target.value })} aria-label="Legenda da imagem" />
                  <div className="gallery-tools">
                    <button type="button" className="btn small" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Mover para a esquerda">◀</button>
                    <button type="button" className="btn small" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="Mover para a direita">▶</button>
                    <button type="button" className="btn small danger" onClick={() => { if (confirm('Remover esta imagem?')) onChange(list.filter((x) => x.id !== im.id)) }}>Remover</button>
                  </div>
                </>
              ) : im.caption ? <figcaption>{im.caption}</figcaption> : null}
            </figure>
          ))}
        </div>
      )}
      {canEdit && (
        <ImageButton charId={charId} multiple label="📷 Adicionar imagens"
          onUploaded={(src) => onChange((cur) => [...(cur || []), { id: uid(), src, caption: '' }])} />
      )}
      {open && <Lightbox src={open.src} caption={open.caption} onClose={() => setOpen(null)} />}
    </div>
  )
}
