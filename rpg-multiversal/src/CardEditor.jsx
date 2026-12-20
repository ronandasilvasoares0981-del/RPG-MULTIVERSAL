import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { RANKS } from './lib'
import ModsEditor from './ModsEditor'
import { Empty, IconPicker, Section } from './ui'
import { PART_KINDS, REWARD_KINDS, RARITIES, SKILL_KINDS, cleanPayload, defaultWeight, rarityInfo, rewardSummary, roman } from './tarot'

const rankSel = (v, on) => (
  <select value={v} onChange={(e) => on(e.target.value)} style={{ width: 70 }}>{RANKS.map((r) => <option key={r}>{r}</option>)}</select>
)

export function PayloadFields({ kind, payload, onChange }) {
  const pl = payload || {}
  const set = (k, v) => onChange({ ...pl, [k]: v })
  if (kind === 'item') {
    return <label className="inline">Quantidade <input type="number" min="1" style={{ width: 80 }} value={pl.qty ?? 1} onChange={(e) => set('qty', e.target.value)} /></label>
  }
  if (kind === 'moedas') {
    return <label className="inline">Moedas <input type="number" min="1" style={{ width: 90 }} value={pl.coins ?? 1} onChange={(e) => set('coins', e.target.value)} /></label>
  }
  if (kind === 'buff') {
    const t = pl.type === 'debuff' ? 'debuff' : 'buff'
    return (
      <div className="stack tight">
        <div className="row wrap">
          <select value={t} onChange={(e) => onChange({ ...pl, type: e.target.value, icon: '' })} style={{ width: 120 }}>
            <option value="buff">BUFF (bom)</option>
            <option value="debuff">DEBUFF (ruim)</option>
          </select>
          <input placeholder="Duração (ex.: 3 turnos)" value={pl.duration || ''} onChange={(e) => set('duration', e.target.value)} />
        </div>
        <IconPicker kind={t} value={pl.icon || ''} onChange={(v) => set('icon', v)} />
        <span className="muted small">Barras afetadas (muda o máximo; use − para diminuir). Estados de carta não acumulam: raridade maior substitui.</span>
        <ModsEditor value={pl.mods || []} onChange={(m) => set('mods', m)} allowAttrs={false} />
      </div>
    )
  }
  if (kind === 'habilidade') {
    return (
      <div className="row wrap">
        <select value={pl.skill || 'magias'} onChange={(e) => set('skill', e.target.value)} style={{ width: 150 }}>
          {SKILL_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <label className="inline">Rank {rankSel(pl.rank || 'F', (v) => set('rank', v))}</label>
        {pl.skill !== 'passivas' && <input placeholder="Custo de Stamina" value={pl.cost || ''} onChange={(e) => set('cost', e.target.value)} />}
        {pl.skill !== 'passivas' && <input placeholder="Dano" value={pl.damage || ''} onChange={(e) => set('damage', e.target.value)} />}
        {(pl.skill || 'magias') === 'magias' && <input placeholder="Alcance" value={pl.range || ''} onChange={(e) => set('range', e.target.value)} />}
      </div>
    )
  }
  if (kind === 'evolucao') {
    return (
      <div className="row wrap">
        <label className="inline">De {rankSel(pl.from || 'F', (v) => set('from', v))}</label>
        <label className="inline">Para {rankSel(pl.to || 'E', (v) => set('to', v))}</label>
        <span className="muted small">O player gasta o item numa skill do rank “De”.</span>
      </div>
    )
  }
  return null
}

function ComboParts({ parts, onChange }) {
  const setPart = (i, patch) => onChange(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  return (
    <div className="stack tight">
      {parts.map((p, i) => (
        <div key={i} className="outcome part-box">
          <div className="row wrap">
            <select value={p.kind} onChange={(e) => setPart(i, { kind: e.target.value, payload: {} })} style={{ width: 200 }}>
              {PART_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
            <input placeholder="Nome" value={p.name || ''} onChange={(e) => setPart(i, { name: e.target.value })} />
            <button className="btn small danger" onClick={() => onChange(parts.filter((_, j) => j !== i))}>✕</button>
          </div>
          <input placeholder="Descrição" value={p.description || ''} onChange={(e) => setPart(i, { description: e.target.value })} />
          <PayloadFields kind={p.kind} payload={p.payload} onChange={(pl) => setPart(i, { payload: pl })} />
        </div>
      ))}
      {parts.length < 12 && <button className="btn small" onClick={() => onChange([...parts, { kind: 'item', name: '', description: '', payload: {} }])}>+ Parte</button>}
    </div>
  )
}

function RewardRow({ r, chance, onChange, onRemove }) {
  const set = (patch) => onChange({ ...r, ...patch })
  const rar = rarityInfo(r.rarity)
  return (
    <div className={`outcome rar-${r.kind === 'nada' ? 'nada' : rar.id}`}>
      <div className="row wrap">
        <select value={r.kind} onChange={(e) => set({ kind: e.target.value, payload: {} })} style={{ width: 210 }}>
          {REWARD_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
        <select value={r.rarity} onChange={(e) => set({ rarity: e.target.value, weight: defaultWeight(e.target.value) })} style={{ width: 120 }}>
          {RARITIES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
        <label className="inline">peso <input type="number" min="0" step="any" style={{ width: 80 }} value={r.weight} onChange={(e) => set({ weight: Math.max(0, Number(e.target.value) || 0) })} /></label>
        <span className="muted small">≈ {chance.toFixed(2).replace('.', ',')}%</span>
        <button className="btn small danger" onClick={onRemove}>✕</button>
      </div>
      <input placeholder={r.kind === 'nada' ? 'Texto (ex.: Nada acontece)' : 'Nome da recompensa'} value={r.name} onChange={(e) => set({ name: e.target.value })} />
      {r.kind !== 'nada' && <textarea rows={2} placeholder="Descrição" value={r.description || ''} onChange={(e) => set({ description: e.target.value })} />}
      {r.kind === 'combo'
        ? <ComboParts parts={r.payload?.parts || []} onChange={(parts) => set({ payload: { ...r.payload, parts } })} />
        : <PayloadFields kind={r.kind} payload={r.payload} onChange={(payload) => set({ payload })} />}
    </div>
  )
}

const newCard = (pos) => ({ name: '', description: '', image: '', position: pos, active: true, price: null, pity_lendario: 100, pity_mitico: 0, pity_visivel: true })
const newReward = () => ({ kind: 'nada', rarity: 'comum', weight: 60, name: 'Nada acontece', description: '', payload: {} })

export default function CardEditor() {
  const [cards, setCards] = useState([])
  const [counts, setCounts] = useState({})
  const [edit, setEdit] = useState(null) // { card, rewards, oldIds }
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const [c, r] = await Promise.all([
      supabase.from('cards').select('*').order('position'),
      supabase.from('card_rewards').select('id,card_id,kind,rarity')
    ])
    setCards(c.data || [])
    const m = {}
    for (const x of r.data || []) { (m[x.card_id] ||= []).push(x) }
    setCounts(m)
  }, [])
  useEffect(() => { load() }, [load])

  const open = async (c) => {
    if (!c) return setEdit({ card: newCard(cards.length + 1), rewards: [newReward()], oldIds: [] })
    const { data } = await supabase.from('card_rewards').select('*').eq('card_id', c.id).order('created_at').order('id')
    setEdit({ card: c, rewards: (data || []).map((x) => ({ ...x })), oldIds: (data || []).map((x) => x.id) })
  }

  const save = async () => {
    const { card, rewards, oldIds } = edit
    setBusy(true); setErr('')
    try {
      const row = {
        name: card.name.trim() || 'Carta sem nome',
        description: card.description || '',
        image: card.image || '',
        position: Math.max(1, Number(card.position) || 1),
        active: !!card.active,
        price: card.price === '' || card.price == null ? null : Math.max(0, Math.floor(Number(card.price)) || 0),
        pity_lendario: Math.max(0, Math.floor(Number(card.pity_lendario) || 0)),
        pity_mitico: Math.max(0, Math.floor(Number(card.pity_mitico) || 0)),
        pity_visivel: !!card.pity_visivel
      }
      let id = card.id
      if (id) {
        const { error } = await supabase.from('cards').update(row).eq('id', id)
        if (error) throw error
      } else {
        const { data, error } = await supabase.from('cards').insert(row).select('id').single()
        if (error) throw error
        id = data.id
      }
      const rows = rewards.map((r) => ({
        card_id: id, kind: r.kind, rarity: r.rarity, weight: Math.max(0, Number(r.weight) || 0),
        name: (r.name || '').trim() || (r.kind === 'nada' ? 'Nada acontece' : 'Recompensa'),
        description: r.description || '', payload: cleanPayload(r.kind, r.payload)
      }))
      if (rows.length) {
        const { error } = await supabase.from('card_rewards').insert(rows)
        if (error) throw error
      }
      if (oldIds.length) {
        const { error } = await supabase.from('card_rewards').delete().in('id', oldIds)
        if (error) throw error
      }
      setEdit(null)
      load()
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  const del = async (c) => {
    if (!confirm('Apagar a carta ' + c.name + '? Os sorteios dela também somem.')) return
    await supabase.from('cards').delete().eq('id', c.id)
    load()
  }

  if (edit) {
    const { card, rewards } = edit
    const total = rewards.reduce((a, r) => a + (Number(r.weight) > 0 ? Number(r.weight) : 0), 0)
    const setCard = (patch) => setEdit({ ...edit, card: { ...card, ...patch } })
    return (
      <Section title={card.id ? 'Editar carta' : 'Nova carta'}>
        <div className="stack">
          <div className="row wrap">
            <label className="inline">Nº <input type="number" min="1" style={{ width: 70 }} value={card.position} onChange={(e) => setCard({ position: e.target.value })} /> <span className="muted">({roman(card.position)})</span></label>
            <input placeholder="Nome da carta" value={card.name} onChange={(e) => setCard({ name: e.target.value })} />
            <label className="inline"><input type="checkbox" checked={card.active} onChange={(e) => setCard({ active: e.target.checked })} style={{ width: 'auto' }} /> ativa</label>
          </div>
          <label className="inline">Preço por giro <input type="number" min="0" style={{ width: 100 }} placeholder="vazio" value={card.price ?? ''} onChange={(e) => setCard({ price: e.target.value })} /> moedas
            <span className="muted small"> (vazio = só o mestre libera · 0 = grátis)</span></label>
          <textarea rows={2} placeholder="Descrição" value={card.description || ''} onChange={(e) => setCard({ description: e.target.value })} />
          <input placeholder="URL da arte da carta (opcional)" value={card.image || ''} onChange={(e) => setCard({ image: e.target.value })} />

          <div className="add-form">
            <h4>Garantia (pity)</h4>
            <div className="row wrap">
              <label className="inline">Lendário a cada <input type="number" min="0" style={{ width: 80 }} value={card.pity_lendario} onChange={(e) => setCard({ pity_lendario: e.target.value })} /> giros</label>
              <label className="inline">Mítico a cada <input type="number" min="0" style={{ width: 80 }} value={card.pity_mitico} onChange={(e) => setCard({ pity_mitico: e.target.value })} /> giros</label>
              <label className="inline"><input type="checkbox" checked={card.pity_visivel} onChange={(e) => setCard({ pity_visivel: e.target.checked })} style={{ width: 'auto' }} /> player vê o contador</label>
            </div>
            <span className="muted small">0 = sem garantia. A garantia só vale se a carta tiver recompensas dessa raridade.</span>
          </div>

          <h4>Recompensas possíveis</h4>
          {rewards.map((r, i) => (
            <RewardRow key={i} r={r} chance={total > 0 ? ((Number(r.weight) > 0 ? Number(r.weight) : 0) / total) * 100 : 0}
              onChange={(n) => setEdit({ ...edit, rewards: rewards.map((x, j) => (j === i ? n : x)) })}
              onRemove={() => setEdit({ ...edit, rewards: rewards.filter((_, j) => j !== i) })} />
          ))}
          <button className="btn" onClick={() => setEdit({ ...edit, rewards: [...rewards, { ...newReward(), kind: 'item', rarity: 'comum', name: '', weight: 60 }] })}>+ Recompensa</button>
          <p className="muted small">Quanto maior o peso, mais provável. O player só vê a chance por raridade (Secreto e Divino aparecem como ???), nunca as recompensas.</p>
          {err && <p className="notice">{err}</p>}
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Salvando…' : 'Salvar carta'}</button>
            <button className="btn" onClick={() => { setEdit(null); setErr('') }}>Cancelar</button>
          </div>
        </div>
      </Section>
    )
  }

  return (
    <Section title="Cartas" right={<button className="btn primary" onClick={() => open(null)}>+ Nova carta</button>}>
      {cards.length === 0 && <Empty>Nenhuma carta criada.</Empty>}
      {cards.map((c) => {
        const rs = counts[c.id] || []
        return (
          <div key={c.id} className="skill">
            <span className="rank">{roman(c.position)}</span>
            <div className="grow">
              <b>{c.name}</b>{!c.active && <span className="badge warn">inativa</span>}
              <div className="muted small">
                {rs.length} recompensa(s) · {[...new Set(rs.map((x) => rewardSummary(x)))].join(', ') || 'vazia'}
                {c.price != null ? ` · ${c.price} moeda${c.price === 1 ? '' : 's'}/giro` : ' · só liberada pelo mestre'}{c.pity_lendario > 0 ? ` · garantia Lendário ${c.pity_lendario}` : ''}{c.pity_mitico > 0 ? ` · Mítico ${c.pity_mitico}` : ''}
              </div>
            </div>
            <div className="col">
              <button className="btn small" onClick={() => open(c)}>Editar</button>
              <button className="btn small danger" onClick={() => del(c)}>Apagar</button>
            </div>
          </div>
        )
      })}
      <p className="muted small">Para dar um sorteio a um player, abra a ficha dele → Skills → Cartas → Liberar (escolha de 1 a 10 giros).</p>
    </Section>
  )
}
