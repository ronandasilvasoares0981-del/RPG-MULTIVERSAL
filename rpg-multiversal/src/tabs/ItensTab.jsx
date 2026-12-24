import { useState } from 'react'
import { RANKS, uid } from '../lib'
import { Empty, Section } from '../ui'
import { ImageButton, Lightbox } from '../Images'

export default function ItensTab({ ctx }) {
  const { char, setCol, canEdit, master } = ctx
  const items = char.data?.items || []
  const contracts = char.master_data?.contracts || []
  const [form, setForm] = useState({ name: '', qty: 1, desc: '', img: '' })
  const [zoom, setZoom] = useState(null)
  const [cform, setCform] = useState({ name: '', description: '' })
  const evolutions = char.master_data?.evolutions || []
  const [eform, setEform] = useState({ name: 'Pergaminho de Evolução', from: 'F', to: 'E', qty: 1 })
  const writeEvos = (next) => setCol('master_data', (cur) => ({ ...cur, evolutions: next }))

  const writeItems = (next) => setCol('data', (cur) => ({ ...cur, items: next }))
  // muda um item a partir do estado mais novo (o envio da foto pode terminar depois de outras edições)
  const patchItem = (id, patch) => setCol('data', (cur) => ({ ...cur, items: (cur.items || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
  const writeContracts = (next) => setCol('master_data', (cur) => ({ ...cur, contracts: next }))

  return (
    <div className="stack">
      <Section title="Itens">
        {items.length === 0 && <Empty>Mochila vazia.</Empty>}
        {items.map((it) => (
          <div key={it.id} className="skill">
            {it.img && (
              <button type="button" className="item-thumb" onClick={() => setZoom(it)} aria-label={`Ampliar foto de ${it.name}`}>
                <img src={it.img} alt={it.name} loading="lazy" />
              </button>
            )}
            <div className="grow">
              <b>{it.name}</b> <span className="badge">x{it.qty}</span>
              {it.desc && <p className="small pre">{it.desc}</p>}
            </div>
            {canEdit && (
              <div className="col">
                <div className="row">
                  <button className="btn small" onClick={() => writeItems(items.map((x) => (x.id === it.id ? { ...x, qty: Math.max(0, x.qty - 1) } : x)))}>-</button>
                  <button className="btn small" onClick={() => writeItems(items.map((x) => (x.id === it.id ? { ...x, qty: x.qty + 1 } : x)))}>+</button>
                </div>
                <ImageButton charId={char.id} label={it.img ? '📷 Trocar' : '📷 Foto'} onUploaded={(src) => patchItem(it.id, { img: src })} />
                {it.img && <button className="btn small" onClick={() => patchItem(it.id, { img: '' })}>Tirar foto</button>}
                <button className="btn small danger" onClick={() => writeItems(items.filter((x) => x.id !== it.id))}>Tirar</button>
              </div>
            )}
          </div>
        ))}
        {zoom && <Lightbox src={zoom.img} caption={zoom.name} onClose={() => setZoom(null)} />}
        {canEdit && (
          <div className="add-form">
            <h4>Novo item</h4>
            <div className="row wrap">
              <input placeholder="Nome" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input type="number" min="1" style={{ width: 90 }} value={form.qty} onChange={(e) => setForm({ ...form, qty: Math.max(1, Number(e.target.value) || 1) })} />
            </div>
            <textarea rows={2} placeholder="Descrição" value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} />
            <div className="row wrap">
              {form.img && <img className="item-thumb-preview" src={form.img} alt="Foto do novo item" />}
              <ImageButton charId={char.id} label={form.img ? '📷 Trocar foto' : '📷 Foto do item (opcional)'} onUploaded={(src) => setForm((f) => ({ ...f, img: src }))} />
              {form.img && <button className="btn small" onClick={() => setForm((f) => ({ ...f, img: '' }))}>Tirar foto</button>}
            </div>
            <button className="btn primary" onClick={() => { if (!form.name.trim()) return; writeItems([...items, { id: uid(), ...form, name: form.name.trim() }]); setForm({ name: '', qty: 1, desc: '', img: '' }) }}>Adicionar</button>
          </div>
        )}
      </Section>

      <Section title="Itens de evolução 🔒">
        <p className="muted small">Gaste um item numa skill do mesmo rank (aba Skills → Evoluir) para subir o rank dela.</p>
        {evolutions.length === 0 && <Empty>Nenhum item de evolução.</Empty>}
        {evolutions.map((e) => (
          <div key={e.id} className="skill">
            <div className="grow">
              <b>{e.name}</b> <span className="badge">×{e.qty ?? 1}</span>
              <div className="small">Rank {e.from} → {e.to}</div>
              {e.description && <p className="small pre">{e.description}</p>}
            </div>
            {master && (
              <div className="col">
                <div className="row">
                  <button className="btn small" onClick={() => writeEvos(evolutions.map((x) => (x.id === e.id ? { ...x, qty: Math.max(0, (x.qty ?? 1) - 1) } : x)).filter((x) => x.qty > 0))}>-</button>
                  <button className="btn small" onClick={() => writeEvos(evolutions.map((x) => (x.id === e.id ? { ...x, qty: (x.qty ?? 1) + 1 } : x)))}>+</button>
                </div>
                <button className="btn small danger" onClick={() => writeEvos(evolutions.filter((x) => x.id !== e.id))}>Tirar</button>
              </div>
            )}
          </div>
        ))}
        {master ? (
          <div className="add-form">
            <h4>Novo item de evolução</h4>
            <input placeholder="Nome" value={eform.name} onChange={(e) => setEform({ ...eform, name: e.target.value })} />
            <div className="row wrap">
              <label className="inline">De <select value={eform.from} onChange={(e) => setEform({ ...eform, from: e.target.value })} style={{ width: 112 }}>{RANKS.map((r) => <option key={r}>{r}</option>)}</select></label>
              <label className="inline">Para <select value={eform.to} onChange={(e) => setEform({ ...eform, to: e.target.value })} style={{ width: 112 }}>{RANKS.map((r) => <option key={r}>{r}</option>)}</select></label>
              <label className="inline">Qtd <input type="number" min="1" style={{ width: 112 }} value={eform.qty} onChange={(e) => setEform({ ...eform, qty: Math.max(1, Number(e.target.value) || 1) })} /></label>
            </div>
            <button className="btn primary" onClick={() => { if (!eform.name.trim()) return; writeEvos([...evolutions, { id: uid(), ...eform, name: eform.name.trim(), description: '' }]) }}>Adicionar</button>
          </div>
        ) : <p className="muted small">Só o mestre entrega itens de evolução (ou eles saem das cartas).</p>}
      </Section>

      <Section title="Contratos 🔒">
        {contracts.length === 0 && <Empty>Nenhum contrato firmado.</Empty>}
        {contracts.map((c) => (
          <div key={c.id} className="skill">
            <div className="grow">
              <b>{c.name}</b>
              {c.description && <p className="small pre">{c.description}</p>}
            </div>
            {master && <button className="btn small danger" onClick={() => writeContracts(contracts.filter((x) => x.id !== c.id))}>Remover</button>}
          </div>
        ))}
        {master ? (
          <div className="add-form">
            <h4>Novo contrato</h4>
            <input placeholder="Nome / parte contratada" value={cform.name} onChange={(e) => setCform({ ...cform, name: e.target.value })} />
            <textarea rows={2} placeholder="Termos" value={cform.description} onChange={(e) => setCform({ ...cform, description: e.target.value })} />
            <button className="btn primary" onClick={() => { if (!cform.name.trim()) return; writeContracts([...contracts, { id: uid(), ...cform, name: cform.name.trim() }]); setCform({ name: '', description: '' }) }}>Adicionar</button>
          </div>
        ) : <p className="muted small">Só o mestre adiciona ou altera contratos.</p>}
      </Section>
    </div>
  )
}
