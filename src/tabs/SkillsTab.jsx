import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { uid } from '../lib'
import { Empty, Modal, Section } from '../ui'

const SUBS = [
  ['cartas', 'Cartas'],
  ['magias', 'Magias'],
  ['passivas', 'Passivas'],
  ['estilos', 'Estilos de luta']
]

const blank = { name: '', description: '', cost: '', damage: '', range: '' }

function SkillForm({ kind, value, onChange }) {
  const set = (k, v) => onChange({ ...value, [k]: v })
  return (
    <div className="stack tight">
      <input placeholder="Nome" value={value.name} onChange={(e) => set('name', e.target.value)} />
      <textarea rows={3} placeholder="Descrição" value={value.description} onChange={(e) => set('description', e.target.value)} />
      <div className="row wrap">
        {kind !== 'passivas' && <input placeholder="Custo de Stamina" value={value.cost} onChange={(e) => set('cost', e.target.value)} />}
        {kind !== 'passivas' && <input placeholder="Dano" value={value.damage} onChange={(e) => set('damage', e.target.value)} />}
        {kind === 'magias' && <input placeholder="Alcance" value={value.range} onChange={(e) => set('range', e.target.value)} />}
      </div>
    </div>
  )
}

function SkillList({ ctx, kind }) {
  const { char, setCol, canEdit, master } = ctx
  const items = char.skills?.[kind] || []
  const [form, setForm] = useState(blank)
  const [editing, setEditing] = useState(null)

  // player adiciona magias/passivas; estilos de luta e qualquer edição/remoção são do mestre
  const canAdd = canEdit && (master || kind !== 'estilos')

  const write = (next) => setCol('skills', (cur) => ({ ...cur, [kind]: next }))
  const add = () => {
    if (!form.name.trim()) return
    write([...items, { id: uid(), ...form, name: form.name.trim() }])
    setForm(blank)
  }

  return (
    <div className="stack">
      {items.length === 0 && <Empty>Nada aqui ainda.</Empty>}
      {items.map((s) => (
        <div key={s.id} className="skill">
          {editing === s.id ? (
            <>
              <SkillForm kind={kind} value={s} onChange={(v) => write(items.map((x) => (x.id === s.id ? v : x)))} />
              <button className="btn small" onClick={() => setEditing(null)}>Pronto</button>
            </>
          ) : (
            <>
              <div className="grow">
                <b>{s.name}</b>{s.source === 'carta' && <span className="badge">carta</span>}
                <div className="chips">
                  {s.cost && <span>⚡ {s.cost}</span>}
                  {s.damage && <span>⚔ {s.damage}</span>}
                  {s.range && <span>🎯 {s.range}</span>}
                </div>
                {s.description && <p className="small pre">{s.description}</p>}
              </div>
              {master && (
                <div className="col">
                  <button className="btn small" onClick={() => setEditing(s.id)}>Editar</button>
                  <button className="btn small danger" onClick={() => confirm('Remover ' + s.name + '?') && write(items.filter((x) => x.id !== s.id))}>Remover</button>
                </div>
              )}
            </>
          )}
        </div>
      ))}
      {!master && items.length > 0 && kind !== 'estilos' && <p className="muted small">Depois de colocada, só o mestre pode editar ou remover.</p>}
      {kind === 'estilos' && !master && <p className="muted small">Estilos de luta são definidos pelo mestre.</p>}
      {canAdd && (
        <div className="add-form">
          <h4>Adicionar</h4>
          <SkillForm kind={kind} value={form} onChange={setForm} />
          <button className="btn primary" onClick={add}>Adicionar</button>
        </div>
      )}
    </div>
  )
}

function Cartas({ ctx }) {
  const { char, canEdit, master, draws, reloadLists, reload } = ctx
  const [cards, setCards] = useState([])
  const [pick, setPick] = useState('')
  const [reveal, setReveal] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!master) return
    supabase.from('cards').select('id,name').order('position').then(({ data }) => {
      setCards(data || [])
      if (data?.[0]) setPick(data[0].id)
    })
  }, [master])

  const release = async () => {
    if (!pick) return
    const { error } = await supabase.from('card_draws').insert({ character_id: char.id, card_id: pick })
    if (error) return setErr(error.message)
    setErr('')
    reloadLists()
  }

  const draw = async (d) => {
    setErr('')
    const { data, error } = await supabase.rpc('draw_card', { p_draw: d.id })
    if (error) return setErr(error.message)
    setReveal({ card: d.cards?.name, result: data })
    await reload()
  }

  const open = draws.filter((d) => d.status === 'liberado')
  const done = draws.filter((d) => d.status === 'sorteado')

  return (
    <div className="stack">
      {err && <p className="notice">{err}</p>}
      <h4>Sorteios liberados</h4>
      {open.length === 0 && <Empty>Nenhum sorteio liberado. O mestre libera quando for a hora.</Empty>}
      <div className="grid cards-grid">
        {open.map((d) => (
          <div key={d.id} className="tarot">
            <div className="tarot-name">{d.cards?.name || 'Carta'}</div>
            <div className="tarot-art">✦</div>
            {canEdit ? <button className="btn primary" onClick={() => draw(d)}>Sortear</button> : <span className="muted small">aguardando</span>}
          </div>
        ))}
      </div>

      {master && (
        <div className="add-form">
          <h4>Liberar um sorteio para esta ficha</h4>
          {cards.length === 0 ? <Empty>Crie cartas no Painel do Mestre.</Empty> : (
            <div className="row wrap">
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button className="btn primary" onClick={release}>Liberar sorteio</button>
            </div>
          )}
        </div>
      )}

      <h4>Histórico</h4>
      {done.length === 0 && <Empty>Nenhuma carta sorteada.</Empty>}
      {done.map((d) => (
        <div key={d.id} className="skill">
          <div className="grow">
            <b>{d.cards?.name || 'Carta'}</b>
            <div className="small">{d.result?.type && d.result.type !== 'nada' ? <span className="badge">{d.result.type}</span> : null} {d.result?.name || d.result?.label}</div>
            {d.result?.description && <div className="muted small">{d.result.description}</div>}
          </div>
        </div>
      ))}

      {reveal && (
        <Modal onClose={() => setReveal(null)}>
          <div className="reveal">
            <div className="muted">{reveal.card}</div>
            <h2>{reveal.result?.name || reveal.result?.label || 'Nada aconteceu'}</h2>
            {reveal.result?.type && reveal.result.type !== 'nada' && <span className="badge">{reveal.result.type}</span>}
            {reveal.result?.description && <p>{reveal.result.description}</p>}
          </div>
        </Modal>
      )}
    </div>
  )
}

export default function SkillsTab({ ctx }) {
  const [sub, setSub] = useState('magias')
  return (
    <Section title="Skills">
      <div className="tabs sub">
        {SUBS.map(([k, l]) => <button key={k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}>{l}</button>)}
      </div>
      {sub === 'cartas' ? <Cartas ctx={ctx} /> : <SkillList key={sub} ctx={ctx} kind={sub} />}
    </Section>
  )
}
