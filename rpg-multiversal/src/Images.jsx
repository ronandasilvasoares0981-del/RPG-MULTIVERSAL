import { useRef, useState } from 'react'
import { supabase } from './supabase'
import { resizeImage, uid } from './lib'
import { Modal } from './ui'

/** Reduz e envia uma imagem para o Storage (pasta da ficha). Devolve o link público. */
export async function uploadImage(charId, file, max = 1400) {
  const blob = await resizeImage(file, max)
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

/** Botão que escolhe imagem(ns) do aparelho e envia. */
export function ImageButton({ charId, multiple, onUploaded, label = '📷 Adicionar foto', className = 'btn small' }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(0)
  const [err, setErr] = useState('')
  const pick = async (e) => {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (!files.length) return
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
      <input ref={ref} type="file" accept="image/*" multiple={multiple} hidden onChange={pick} />
      <button type="button" className={className} onClick={() => ref.current?.click()} disabled={busy > 0}>
        {busy > 0 ? `Enviando${busy > 1 ? ` (${busy})` : ''}…` : label}
      </button>
      {err && <small className="notice">{err}</small>}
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
