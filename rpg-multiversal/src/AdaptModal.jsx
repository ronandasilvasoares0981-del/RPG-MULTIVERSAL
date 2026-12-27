import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { charName } from './lib'
import { Modal } from './ui'
import { DIFFS, applyPlan, fighterOf, fighterOfLevel, guessDamage, plan } from './monsters'

const KEY = 'monstro-adaptar'
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} } }
const fmt = (n) => Number(n).toLocaleString('pt-BR')

/** Ajusta um monstro ou NPC ao grupo que vai lutar (ou a um level escolhido). */
export default function AdaptModal({ monster, onClose, onDone }) {
  const [c, setC] = useState(null)
  const [players, setPlayers] = useState([])
  const [st, setSt] = useState(() => ({ on: {}, dano: {}, level: 10, diff: 'normal', qty: 1, ...read() }))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (patch) => setSt((s) => { const n = { ...s, ...patch }; try { localStorage.setItem(KEY, JSON.stringify(n)) } catch { /* vale só agora */ } return n })

  useEffect(() => {
    let alive = true
    Promise.all([
      supabase.from('characters').select('id,data,master_data,bars,skills,version').eq('id', monster.id).maybeSingle(),
      supabase.from('characters').select('id,data,master_data,bars,skills').eq('is_npc', false).order('created_at')
    ]).then(([m, p]) => {
      if (!alive) return
      if (m.error || p.error || !m.data) return setErr((m.error || p.error)?.message || 'Ficha não encontrada')
      setC(m.data)
      setPlayers(p.data || [])
    })
    return () => { alive = false }
  }, [monster.id])

  const chosen = players.filter((p) => st.on[p.id])
  const level = Math.max(1, Math.min(100, Math.floor(Number(st.level)) || 1))
  const fighters = chosen.length ? chosen.map((p) => fighterOf(p, st.dano[p.id])) : [fighterOfLevel(level)]
  const p = c && plan(c, fighters, { diff: st.diff, qty: st.qty })
  const skills = c ? [...(c.skills?.magias || []), ...(c.skills?.estilos || []), ...(c.skills?.passivas || [])] : []

  const save = async () => {
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('characters').update(applyPlan(c, p)).eq('id', c.id).eq('version', c.version).select('id').maybeSingle()
    setBusy(false)
    if (error) return setErr(error.message)
    if (!data) return setErr('A ficha mudou enquanto esta janela estava aberta. Feche e abra de novo.')
    onDone()
  }

  return (
    <Modal onClose={onClose} hideClose>
      <h3>Adaptar {charName(monster)}</h3>
      {err && <p className="notice">{err}</p>}
      {!c ? !err && <p className="muted">Carregando…</p> : (
        <div className="stack">
          <div>
            <b>Quem vai lutar?</b>
            <p className="muted small" style={{ margin: '4px 0' }}>Sem ninguém marcado, vale o level escolhido abaixo.</p>
            {players.map((x) => (
              <div key={x.id} className="row wrap adapt-row">
                <label className="inline grow"><input type="checkbox" checked={!!st.on[x.id]} onChange={(e) => set({ on: { ...st.on, [x.id]: e.target.checked } })} style={{ width: 'auto' }} /> {charName(x)} <small className="muted">Nv {x.master_data?.level ?? 1}</small></label>
                {st.on[x.id] && (
                  <label className="inline small">Dano por turno
                    <input type="number" min="1" inputMode="numeric" placeholder={String(guessDamage(x))} value={st.dano[x.id] ?? ''} onChange={(e) => set({ dano: { ...st.dano, [x.id]: e.target.value } })} style={{ width: 110 }} aria-label={`Dano por turno de ${charName(x)}`} />
                  </label>
                )}
              </div>
            ))}
          </div>
          <div className="row wrap">
            {!chosen.length && <label className="inline">Level dos players <input type="number" min="1" max="100" value={st.level} onChange={(e) => set({ level: e.target.value })} style={{ width: 80 }} /></label>}
            <label className="inline">Quantidade <input type="number" min="1" max="50" value={st.qty} onChange={(e) => set({ qty: e.target.value })} style={{ width: 80 }} /></label>
            <div className="row seg" role="group" aria-label="Dificuldade">
              {DIFFS.map(([k, l]) => <button key={k} type="button" className={'btn small' + (st.diff === k ? ' primary' : '')} aria-pressed={st.diff === k} onClick={() => set({ diff: k })}>{l}</button>)}
            </div>
          </div>
          <div className="adapt-preview">
            <b>Vai ficar assim</b>
            <p style={{ margin: '4px 0' }}>Nível {p.level} · {p.qty > 1 ? `${p.qty} × ${fmt(p.each)} = ${fmt(p.total)}` : fmt(p.each)} de Vida</p>
            {skills.filter((s) => p.hits[s.id]).map((s) => {
              const h = p.hits[s.id]
              return <p key={s.id} className="small muted" style={{ margin: '2px 0' }}><b>{s.name}</b>: {h.by.length > 1 ? h.by.map((x) => `${x.name} ${fmt(x.avg)}`).join(' · ') : `${h.main.roll} • média ${fmt(h.main.avg)}`}</p>
            })}
          </div>
          <div className="row end wrap">
            <button type="button" className="btn" onClick={onClose}>Cancelar</button>
            <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Ajustando…' : 'Adaptar'}</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
