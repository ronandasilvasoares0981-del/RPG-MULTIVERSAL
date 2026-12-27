import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { Empty, Section } from './ui'
import { PayloadFields } from './CardEditor'
import { CoinInput } from './CoinBar'
import { priceText } from './coins'
import { cleanPayload, skillKindLabel } from './tarot'

const blank = () => ({ name: '', description: '', image: '', kind: 'item', category: '', price: 0, currency: 'normal', stock: '', max_per_player: '', payload: { qty: 1 }, active: true, sort: 0 })
const optInt = (v, min) => (v === '' || v == null ? null : Math.max(min, Math.floor(Number(v)) || 0))

/** Painel do mestre: cadastra o que a loja vende (itens e habilidades). */
export default function MasterShop() {
  const [list, setList] = useState([])
  const [sold, setSold] = useState({})
  const [edit, setEdit] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const [i, p] = await Promise.all([
      supabase.from('shop_items').select('*').order('sort').order('created_at'),
      supabase.from('shop_purchases').select('item_id,qty')
    ])
    setList(i.data || [])
    const m = {}
    for (const x of p.data || []) m[x.item_id] = (m[x.item_id] || 0) + x.qty
    setSold(m)
  }, [])
  useEffect(() => { load() }, [load])

  const save = async () => {
    setBusy(true)
    setErr('')
    const e = edit
    const row = {
      name: e.name.trim() || 'Item sem nome',
      description: e.description || '',
      image: e.image || '',
      kind: e.kind,
      category: e.category || '',
      price: Math.max(0, Math.floor(Number(e.price)) || 0),
      currency: e.currency === 'virada' ? 'virada' : 'normal',
      stock: optInt(e.stock, 0),
      max_per_player: optInt(e.max_per_player, 1),
      payload: cleanPayload(e.kind, e.payload),
      active: !!e.active,
      sort: Math.floor(Number(e.sort)) || 0
    }
    const { error } = e.id ? await supabase.from('shop_items').update(row).eq('id', e.id) : await supabase.from('shop_items').insert(row)
    setBusy(false)
    if (error) return setErr(error.message)
    setEdit(null)
    load()
  }
  const remove = async (it) => {
    if (!confirm(`Excluir "${it.name}"? O histórico de compras dele também some. Para só tirar da loja, desative.`)) return
    const { error } = await supabase.from('shop_items').delete().eq('id', it.id)
    if (error) setErr(error.message)
    load()
  }
  const toggle = async (it) => {
    await supabase.from('shop_items').update({ active: !it.active }).eq('id', it.id)
    load()
  }

  if (edit) {
    const set = (patch) => setEdit({ ...edit, ...patch })
    const setKind = (kind) => set({ kind, payload: kind === 'habilidade' ? { skill: 'magias', rank: 'F' } : { qty: 1 } })
    return (
      <Section title={edit.id ? 'Editar item da loja' : 'Novo item da loja'}>
        <div className="stack">
          {err && <p className="notice">{err}</p>}
          <div className="row wrap">
            <input placeholder="Nome" value={edit.name} onChange={(e) => set({ name: e.target.value })} />
            <select value={edit.kind} onChange={(e) => setKind(e.target.value)} aria-label="Tipo">
              <option value="item">Item</option>
              <option value="habilidade">Habilidade (skill)</option>
            </select>
            <input placeholder="Categoria (opcional)" value={edit.category} onChange={(e) => set({ category: e.target.value })} />
          </div>
          <textarea rows={4} placeholder="Descrição" value={edit.description} onChange={(e) => set({ description: e.target.value })} />
          <input placeholder="URL da imagem (opcional)" value={edit.image} onChange={(e) => set({ image: e.target.value })} />
          <div className="row wrap">
            <label className="inline">Moeda <select value={edit.currency || 'normal'} onChange={(e) => set({ currency: e.target.value, price: 0 })}><option value="normal">Normal</option><option value="virada">Moeda da Virada</option></select></label>
            <label className="inline">Preço {edit.currency === 'virada'
              ? <input type="number" min="0" style={{ width: 100 }} value={edit.price} onChange={(e) => set({ price: e.target.value })} aria-label="Preço em Moedas da Virada" />
              : <CoinInput value={edit.price} onChange={(v) => set({ price: v })} label="Preço" />}</label>
            <label className="inline">Estoque <input type="number" min="0" style={{ width: 90 }} placeholder="∞" value={edit.stock ?? ''} onChange={(e) => set({ stock: e.target.value })} /></label>
            <label className="inline">Máx. por player <input type="number" min="1" style={{ width: 90 }} placeholder="∞" value={edit.max_per_player ?? ''} onChange={(e) => set({ max_per_player: e.target.value })} /></label>
            <label className="inline">Ordem <input type="number" style={{ width: 70 }} value={edit.sort} onChange={(e) => set({ sort: e.target.value })} /></label>
            <label className="inline"><input type="checkbox" checked={edit.active} onChange={(e) => set({ active: e.target.checked })} style={{ width: 'auto' }} /> à venda</label>
          </div>
          <p className="muted small">Estoque e limite vazios = ilimitado. {edit.kind === 'item' ? 'A quantidade abaixo é quanto o player recebe por compra.' : 'A skill entra na ficha do player com o rank definido aqui (ele não escolhe).'}</p>
          <PayloadFields kind={edit.kind} payload={edit.payload} onChange={(payload) => set({ payload })} />
          <div className="row end wrap">
            <button type="button" className="btn" onClick={() => { setEdit(null); setErr('') }}>Cancelar</button>
            <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </div>
      </Section>
    )
  }

  return (
    <Section title="Loja" right={<button type="button" className="btn primary small" onClick={() => setEdit(blank())}>+ Novo item</button>}>
      {err && <p className="notice">{err}</p>}
      {list.length === 0 ? <Empty>Nenhum item cadastrado. Crie o primeiro para os players comprarem com moedas.</Empty> : (
        <ul className="master-list">
          {list.map((it) => (
            <li key={it.id} className="skill">
              <div className="grow">
                <b>{it.name}</b> {!it.active && <span className="badge warn">fora da loja</span>}
                <small className="muted"> {it.kind === 'habilidade' ? `${skillKindLabel(it.payload?.skill)} · Rank ${it.payload?.rank || 'F'}` : 'Item'} · {priceText(it.price, it.currency)}
                  {' · '}vendidos {sold[it.id] || 0}{it.stock != null ? `/${it.stock}` : ''}{it.max_per_player != null ? ` · máx ${it.max_per_player}/player` : ''}</small>
              </div>
              <div className="row wrap">
                <button type="button" className="btn small" onClick={() => setEdit({ ...it, stock: it.stock ?? '', max_per_player: it.max_per_player ?? '' })}>Editar</button>
                <button type="button" className="btn small" onClick={() => toggle(it)}>{it.active ? 'Tirar da loja' : 'Pôr à venda'}</button>
                <button type="button" className="btn small danger" onClick={() => remove(it)}>Excluir</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
