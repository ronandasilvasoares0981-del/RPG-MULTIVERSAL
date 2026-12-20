import { useState } from 'react'
import { uid } from '../lib'
import { Empty, Section } from '../ui'

export default function ItensTab({ ctx }) {
  const { char, setCol, canEdit, master } = ctx
  const items = char.data?.items || []
  const contracts = char.master_data?.contracts || []
  const [form, setForm] = useState({ name: '', qty: 1, desc: '' })
  const [cform, setCform] = useState({ name: '', description: '' })

  const writeItems = (next) => setCol('data', (cur) => ({ ...cur, items: next }))
  const writeContracts = (next) => setCol('master_data', (cur) => ({ ...cur, contracts: next }))

  return (
    <div className="stack">
      <Section title="Itens">
        {items.length === 0 && <Empty>Mochila vazia.</Empty>}
        {items.map((it) => (
          <div key={it.id} className="skill">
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
                <button className="btn small danger" onClick={() => writeItems(items.filter((x) => x.id !== it.id))}>Tirar</button>
              </div>
            )}
          </div>
        ))}
        {canEdit && (
          <div className="add-form">
            <h4>Novo item</h4>
            <div className="row wrap">
              <input placeholder="Nome" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input type="number" min="1" style={{ width: 90 }} value={form.qty} onChange={(e) => setForm({ ...form, qty: Math.max(1, Number(e.target.value) || 1) })} />
            </div>
            <textarea rows={2} placeholder="Descrição" value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} />
            <button className="btn primary" onClick={() => { if (!form.name.trim()) return; writeItems([...items, { id: uid(), ...form, name: form.name.trim() }]); setForm({ name: '', qty: 1, desc: '' }) }}>Adicionar</button>
          </div>
        )}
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
