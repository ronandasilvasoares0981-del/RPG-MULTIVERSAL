import { useState } from 'react'
import { RANKS, fmtQty, isElement, uid } from '../lib'
import { Empty, QtyInput, Section } from '../ui'
import { ImageButton, Lightbox } from '../Images'
import { Modal } from '../ui'

const ITEM_KINDS = [['arma', 'Arma'], ['armadura', 'Armadura'], ['acessorio', 'Acessório']]
const elName = (n) => String(n || '').replace(/^\s*elementos?\s*/i, '').trim()

export default function ItensTab({ ctx }) {
  const { char, setCol, canEdit, master } = ctx
  const items = char.data?.items || []
  const contracts = char.master_data?.contracts || []
  const [form, setForm] = useState({ name: '', qty: 1, desc: '', img: '' })
  const [zoom, setZoom] = useState(null)
  const [view, setView] = useState(() => { try { return localStorage.getItem('rpgm:items-view') || 'lista' } catch { return 'lista' } })
  const pickView = (v) => { setView(v); try { localStorage.setItem('rpgm:items-view', v) } catch { /* ignora */ } }
  const [detail, setDetail] = useState(null) // id do item aberto na grade
  const [editId, setEditId] = useState(null) // item com nome/descrição em edição (só o mestre)
  // elemento do item (só o mestre): o banco calcula o bônus e escreve na descrição (passiva Força dos Elementos)
  const elements = (char.master_data?.subclasses || []).filter((s) => isElement(s.name)).map((s) => elName(s.name)).filter(Boolean)
  const hasPower = (char.skills?.passivas || []).some((s) => s?.name === 'Força dos Elementos')
  const itemElement = (it) => master && hasPower && (elements.length > 0 || it.el) && (
    <div className="row wrap">
      <select value={it.el?.n || ''} style={{ width: 'auto' }} aria-label="Elemento do item"
        onChange={(e) => patchItem(it.id, { el: e.target.value ? { e: e.target.value, n: e.target.value, k: it.el?.k || 'acessorio' } : undefined })}>
        <option value="">Sem elemento</option>
        {[...new Set([...(it.el?.n ? [it.el.n] : []), ...elements])].map((n) => <option key={n}>{n}</option>)}
      </select>
      {it.el && (
        <select value={it.el.k} style={{ width: 'auto' }} aria-label="Tipo do item" onChange={(e) => patchItem(it.id, { el: { ...it.el, k: e.target.value } })}>
          {ITEM_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      )}
    </div>
  )
  // nome e descrição: campos editáveis para o mestre (salvam enquanto digita)
  const itemText = (it, big) => editId === it.id ? (
    <div className="item-edit stack tight">
      <input value={it.name || ''} onChange={(e) => patchItem(it.id, { name: e.target.value })} placeholder="Nome do item" aria-label="Nome do item" />
      <textarea rows={big ? 6 : 4} value={it.desc || ''} onChange={(e) => patchItem(it.id, { desc: e.target.value })} placeholder="Descrição" aria-label="Descrição do item" />
      {itemElement(it)}
      <div className="row"><button type="button" className="btn small primary" onClick={() => setEditId(null)}>Pronto</button><small className="muted">salva automaticamente</small></div>
    </div>
  ) : null
  const [cform, setCform] = useState({ name: '', description: '' })
  const evolutions = char.master_data?.evolutions || []
  const [eform, setEform] = useState({ name: 'Pergaminho de Evolução', from: 'F', to: 'E', qty: 1 })
  const writeEvos = (next) => setCol('master_data', (cur) => ({ ...cur, evolutions: next }))

  const writeItems = (next) => setCol('data', (cur) => ({ ...cur, items: next }))
  // muda um item a partir do estado mais novo (o envio da foto pode terminar depois de outras edições)
  const patchItem = (id, patch) => setCol('data', (cur) => ({ ...cur, items: (cur.items || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
  const writeContracts = (next) => setCol('master_data', (cur) => ({ ...cur, contracts: next }))

  // função (não componente): assim o recorte aberto não some quando a ficha salva e redesenha
  const itemControls = (it, onRemoved) => (
    <div className="col item-controls">
      <div className="row qty-row">
        <button className="btn small" onClick={() => patchItem(it.id, { qty: Math.max(0, (it.qty || 0) - 1) })} aria-label={`Diminuir ${it.name}`}>-</button>
        {/* o mestre digita a quantidade direto */}
        {master && <QtyInput value={it.qty || 0} onCommit={(n) => patchItem(it.id, { qty: n })}aria-label={`Quantidade de ${it.name}`} title="Digite a quantidade e aperte Enter" />}
        <button className="btn small" onClick={() => patchItem(it.id, { qty: (it.qty || 0) + 1 })} aria-label={`Aumentar ${it.name}`}>+</button>
      </div>
      <ImageButton charId={char.id} crop shape={it.img_shape} label={it.img ? '📷 Trocar' : '📷 Foto'} onUploaded={(src, m) => patchItem(it.id, { img: src, img_shape: m.shape, img_orig: m.orig })} />
      {it.img && <button className="btn small" onClick={() => patchItem(it.id, { img: '', img_orig: '', img_shape: '' })}>Tirar foto</button>}
      {master && editId !== it.id && <button className="btn small" onClick={() => setEditId(it.id)}>✎ Editar</button>}
      <button className="btn small danger" onClick={() => { writeItems(items.filter((x) => x.id !== it.id)); onRemoved?.() }}>Tirar</button>
    </div>
  )

  return (
    <div className="stack">
      <Section title="Itens">
        {items.length > 0 && (
          <div className="view-toggle" role="group" aria-label="Modo de exibição dos itens">
            <button type="button" className={'btn small' + (view === 'lista' ? ' primary' : '')} aria-pressed={view === 'lista'} onClick={() => pickView('lista')}>☰ Lista</button>
            <button type="button" className={'btn small' + (view === 'grade' ? ' primary' : '')} aria-pressed={view === 'grade'} onClick={() => pickView('grade')}>▦ Grade</button>
          </div>
        )}
        {items.length === 0 && <Empty>Mochila vazia.</Empty>}
        {view === 'grade' && items.length > 0 && (
          <div className="item-grid">
            {items.map((it) => (
              <button key={it.id} type="button" className="item-tile" onClick={() => setDetail(it.id)} aria-label={`${it.name}, quantidade ${fmtQty(it.qty)}`}>
                <span className={'item-tile-img shape-' + (it.img_shape || 'quadrada')}>{it.img ? <img src={it.img} alt="" loading="lazy" /> : <span aria-hidden="true">🎒</span>}</span>
                <span className="item-tile-qty">x{fmtQty(it.qty)}</span>
                <span className="item-tile-name">{it.name}</span>
              </button>
            ))}
          </div>
        )}
        {detail && (() => {
          const it = items.find((x) => x.id === detail)
          if (!it) return null
          return (
            <Modal onClose={() => setDetail(null)}>
              <div className="item-detail">
                {it.img ? <img className={'item-detail-img shape-' + (it.img_shape || 'quadrada')} src={it.img} alt={it.name} /> : <div className="item-detail-img empty" aria-hidden="true">🎒</div>}
                <div className="stack tight">
                  {itemText(it, true) || (
                    <>
                      <h3>{it.name} <span className="badge">x{fmtQty(it.qty)}</span></h3>
                      {it.desc ? <p className="small pre">{it.desc}</p> : <p className="muted small">Sem descrição.</p>}
                    </>
                  )}
                  {canEdit && itemControls(it, () => setDetail(null))}
                </div>
              </div>
            </Modal>
          )
        })()}
        {view === 'lista' && items.map((it) => (
          <div key={it.id} className={'skill item-row' + (it.img ? ' has-img' : '')}>
            {it.img && (
              <div className="item-photo-col">
                <button type="button" className={'item-thumb shape-' + (it.img_shape || 'quadrada')} onClick={() => setZoom(it)} aria-label={`Ampliar foto de ${it.name}`}>
                  <img src={it.img} alt={it.name} loading="lazy" />
                </button>
                {canEdit && <ImageButton charId={char.id} adjust={it.img_orig || it.img} shape={it.img_shape || 'quadrada'} label="✂ Ajustar" className="btn small adjust-btn" onUploaded={(src, m) => patchItem(it.id, { img: src, img_shape: m.shape, img_orig: m.orig })} />}
              </div>
            )}
            <div className="grow">
              {itemText(it) || (
                <>
                  <b>{it.name}</b> <span className="badge">x{fmtQty(it.qty)}</span>
                  {it.desc && <p className="small pre">{it.desc}</p>}
                </>
              )}
            </div>
            {canEdit && itemControls(it)}
          </div>
        ))}
        {zoom && <Lightbox src={zoom.img} caption={zoom.name} onClose={() => setZoom(null)} />}
        {canEdit && (
          <div className="add-form">
            <h4>Novo item</h4>
            <div className="row wrap">
              <input placeholder="Nome" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <QtyInput live min={1} value={form.qty} onCommit={(n) => setForm((f) => ({ ...f, qty: n }))} aria-label="Quantidade do novo item" />
            </div>
            <textarea rows={2} placeholder="Descrição" value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} />
            <div className="row wrap">
              {form.img && <img className={'item-thumb-preview shape-' + (form.img_shape || 'quadrada')} src={form.img} alt="Foto do novo item" />}
              <ImageButton charId={char.id} crop shape={form.img_shape} label={form.img ? '📷 Trocar foto' : '📷 Foto do item (opcional)'} onUploaded={(src, m) => setForm((f) => ({ ...f, img: src, img_shape: m.shape, img_orig: m.orig }))} />
              {form.img && <button className="btn small" onClick={() => setForm((f) => ({ ...f, img: '', img_orig: '', img_shape: '' }))}>Tirar foto</button>}
            </div>
            <button className="btn primary" onClick={() => { if (!form.name.trim()) return; writeItems([...items, { id: uid(), ...form, name: form.name.trim() }]); setForm({ name: '', qty: 1, desc: '', img: '' }) }}>Adicionar</button>
          </div>
        )}
      </Section>

      <Section title="Itens de evolução 🔒">
        <p className="muted small">Gaste um item numa skill do mesmo rank (aba Skills → Evoluir) para subir o rank dela.</p>
        {evolutions.length === 0 && <Empty>Nenhum item de evolução.</Empty>}
        {evolutions.map((e) => (
          <div key={e.id} className="skill item-row">
            <div className="grow">
              {master && editId === e.id ? (
                <div className="item-edit stack tight">
                  <input value={e.name || ''} onChange={(ev) => writeEvos(evolutions.map((x) => (x.id === e.id ? { ...x, name: ev.target.value } : x)))} placeholder="Nome" aria-label="Nome do item de evolução" />
                  <textarea rows={4} value={e.description || ''} onChange={(ev) => writeEvos(evolutions.map((x) => (x.id === e.id ? { ...x, description: ev.target.value } : x)))} placeholder="Descrição" aria-label="Descrição do item de evolução" />
                  <div className="row"><button type="button" className="btn small primary" onClick={() => setEditId(null)}>Pronto</button><small className="muted">salva automaticamente</small></div>
                </div>
              ) : (
                <>
                  <b>{e.name}</b> <span className="badge">×{fmtQty(e.qty ?? 1)}</span>
                  <div className="small">Rank {e.from} → {e.to}</div>
                  {e.description && <p className="small pre">{e.description}</p>}
                </>
              )}
            </div>
            {master && (
              <div className="col item-controls">
                <div className="row qty-row">
                  <button className="btn small" onClick={() => writeEvos(evolutions.map((x) => (x.id === e.id ? { ...x, qty: Math.max(0, (x.qty ?? 1) - 1) } : x)).filter((x) => x.qty > 0))}>-</button>
                  <QtyInput value={e.qty ?? 1} aria-label={`Quantidade de ${e.name}`} title="Digite a quantidade e aperte Enter (0 remove)"
                    onCommit={(n) => writeEvos(evolutions.map((x) => (x.id === e.id ? { ...x, qty: n } : x)).filter((x) => x.qty > 0))} />
                  <button className="btn small" onClick={() => writeEvos(evolutions.map((x) => (x.id === e.id ? { ...x, qty: (x.qty ?? 1) + 1 } : x)))}>+</button>
                </div>
                {editId !== e.id && <button className="btn small" onClick={() => setEditId(e.id)}>✎ Editar</button>}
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
              <label className="inline">Qtd <QtyInput live min={1} value={eform.qty} onCommit={(n) => setEform((f) => ({ ...f, qty: n }))} /></label>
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
