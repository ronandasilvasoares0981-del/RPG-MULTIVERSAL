import { useState } from 'react'
import { supabase } from '../supabase'
import { RANKS, uid } from '../lib'
import { Empty, Modal, Section } from '../ui'

// as três categorias da tela "Escolha seu caminho" (a ordem é a das cartas)
const PATHS = [
  ['magias', 'Magia', '/skills/magia.webp'],
  ['estilos', 'Estilo de luta', '/skills/estilos.webp'],
  ['passivas', 'Passivas', '/skills/passivas.webp']
]
const PATH_NAME = { magias: 'Magias', estilos: 'Estilos de luta', passivas: 'Passivas' }

const blank = { name: '', description: '', cost: '', damage: '', range: '', rank: 'F' }

export const RankBadge = ({ rank }) => <span className={`rank rank-${(rank || 'F').toLowerCase()}`} title={`Rank ${rank || 'F'}`}>{rank || 'F'}</span>

function SkillForm({ kind, value, onChange, master }) {
  const set = (k, v) => onChange({ ...value, [k]: v })
  return (
    <div className="stack tight">
      <input placeholder="Nome" value={value.name} onChange={(e) => set('name', e.target.value)} />
      <textarea rows={3} placeholder="Descrição" value={value.description} onChange={(e) => set('description', e.target.value)} />
      <div className="row wrap">
        {kind !== 'passivas' && <input placeholder="Custo de Magicula" value={value.cost} onChange={(e) => set('cost', e.target.value)} />}
        {kind !== 'passivas' && <input placeholder="Dano" value={value.damage} onChange={(e) => set('damage', e.target.value)} />}
        {kind === 'magias' && <input placeholder="Alcance" value={value.range} onChange={(e) => set('range', e.target.value)} />}
        {master && (
          <label className="inline">Rank
            <select value={value.rank || 'F'} onChange={(e) => set('rank', e.target.value)} style={{ width: 70 }}>
              {RANKS.map((r) => <option key={r}>{r}</option>)}
            </select>
          </label>
        )}
      </div>
    </div>
  )
}

function SkillList({ ctx, kind }) {
  const { char, setCol, canEdit, master, reload } = ctx
  const items = char.skills?.[kind] || []
  const evos = (char.master_data?.evolutions || []).filter((e) => (Number(e.qty) || 1) > 0)
  const [form, setForm] = useState(blank)
  const [editing, setEditing] = useState(null)
  const [evoFor, setEvoFor] = useState(null)
  const [err, setErr] = useState('')

  // player adiciona tudo (nasce no rank F). Estilos de luta: o player também edita e remove os seus.
  // Magias/passivas já colocadas: só o mestre edita/remove. O rank é sempre do mestre (ou de uma evolução).
  const canAdd = canEdit
  const canManage = master || (canEdit && kind === 'estilos')

  const write = (next) => setCol('skills', (cur) => ({ ...cur, [kind]: next }))
  const add = () => {
    if (!form.name.trim()) return
    write([...items, { id: uid(), ...form, name: form.name.trim(), rank: master ? form.rank : 'F' }])
    setForm(blank)
  }

  const evolve = async (skill, ev) => {
    setErr('')
    const { error } = await supabase.rpc('use_evolution', { p_char: char.id, p_item: ev.id, p_kind: kind, p_skill: skill.id })
    if (error) return setErr(error.message)
    setEvoFor(null)
    await reload()
  }

  return (
    <div className="stack">
      {err && <p className="notice">{err}</p>}
      {items.length === 0 && <Empty>Nada aqui ainda.</Empty>}
      {items.map((s) => {
        const usable = evos.filter((e) => (e.from || 'F') === (s.rank || 'F'))
        return (
          <div key={s.id} className="skill">
            {editing === s.id ? (
              <>
                <div className="grow"><SkillForm kind={kind} master={master} value={s} onChange={(v) => write(items.map((x) => (x.id === s.id ? v : x)))} /></div>
                <button className="btn small" onClick={() => setEditing(null)}>Pronto</button>
              </>
            ) : (
              <>
                <RankBadge rank={s.rank} />
                <div className="grow">
                  <b>{s.name}</b>{s.source === 'carta' && <span className="badge">carta</span>}
                  <div className="chips">
                    {s.cost && <span>⚡ {s.cost}</span>}
                    {s.damage && <span>⚔ {s.damage}</span>}
                    {s.range && <span>🎯 {s.range}</span>}
                  </div>
                  {s.description && <p className="small pre">{s.description}</p>}
                </div>
                <div className="col">
                  {canEdit && usable.length > 0 && <button className="btn small primary" onClick={() => setEvoFor(s)}>Evoluir</button>}
                  {canManage && (
                    <>
                      <button className="btn small" onClick={() => setEditing(s.id)}>Editar</button>
                      <button className="btn small danger" onClick={() => confirm('Remover ' + s.name + '?') && write(items.filter((x) => x.id !== s.id))}>Remover</button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )
      })}
      {!master && items.length > 0 && kind !== 'estilos' && <p className="muted small">Depois de colocada, só o mestre pode editar ou remover. Para subir de rank, use um item de evolução.</p>}
      {kind === 'estilos' && !master && <p className="muted small">Você pode adicionar, editar e remover seus estilos de luta. Estilo novo começa no rank F; só o mestre (ou um item de evolução) muda o rank.</p>}
      {canAdd && (
        <div className="add-form">
          <h4>Adicionar</h4>
          <SkillForm kind={kind} master={master} value={form} onChange={setForm} />
          <button className="btn primary" onClick={add}>Adicionar</button>
        </div>
      )}

      {evoFor && (
        <Modal onClose={() => setEvoFor(null)}>
          <h3>Evoluir {evoFor.name}</h3>
          <p className="muted small">Rank atual: <RankBadge rank={evoFor.rank} />. O item é consumido e não dá para desfazer.</p>
          {evos.filter((e) => (e.from || 'F') === (evoFor.rank || 'F')).map((e) => (
            <div key={e.id} className="skill">
              <div className="grow"><b>{e.name}</b> <span className="badge">×{e.qty ?? 1}</span><div className="small">Rank {e.from} → {e.to}</div></div>
              <button className="btn small primary" onClick={() => evolve(evoFor, e)}>Usar</button>
            </div>
          ))}
        </Modal>
      )}
    </div>
  )
}

function PathPicker({ ctx }) {
  const { char, draws = [], setSkillSub, goto } = ctx
  const pending = draws.filter((d) => d.status === 'liberado').length
  return (
    <div className="caminho">
      <h3 className="caminho-title"><span>Escolha seu caminho</span></h3>
      <div className="caminho-cards">
        {PATHS.map(([k, label, img]) => {
          const n = (char.skills?.[k] || []).length
          return (
            <button type="button" key={k} className="caminho-card" onClick={() => setSkillSub(k)} aria-label={`${label}: ${n} ${n === 1 ? 'skill' : 'skills'}`}>
              <img src={img} alt="" draggable="false" />
              {n > 0 && <span className="caminho-count">{n}</span>}
            </button>
          )
        })}
      </div>
      <button type="button" className="btn caminho-cartas" onClick={() => goto('loja:cartas')}>
        Cartas e loja{pending > 0 && <span className="badge">{pending} liberado{pending === 1 ? '' : 's'}</span>}
      </button>
    </div>
  )
}

export default function SkillsTab({ ctx }) {
  const sub = PATH_NAME[ctx.skillSub] ? ctx.skillSub : null
  if (!sub) return <Section title="Skills"><PathPicker ctx={ctx} /></Section>
  return (
    <Section title="Skills">
      <div className="path-head">
        <button type="button" className="btn small" onClick={() => ctx.setSkillSub(null)}>← Escolher outro caminho</button>
        <h3>{PATH_NAME[sub]}</h3>
      </div>
      <SkillList key={sub} ctx={ctx} kind={sub} />
    </Section>
  )
}
