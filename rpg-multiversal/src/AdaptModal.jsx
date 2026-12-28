import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { charName } from './lib'
import { Modal } from './ui'
import { DIFFS, applyPlan, fighterOf, fighterOfLevel, plan, readPower } from './monsters'
import { ATTACKS, applyBoss, bossPlan, hitOf, isAdaptedBoss, isBossAdaptive, originalOf, restoreBoss } from './bosses'

const KEY = 'monstro-adaptar-2'
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} } }
const fmt = (n) => Number(n).toLocaleString('pt-BR')

/** Ajusta um monstro, NPC ou boss ao grupo que vai lutar (ou a um level escolhido). */
export default function AdaptModal({ monster, onClose, onDone }) {
  const [c, setC] = useState(null)
  const [players, setPlayers] = useState([])
  const [st, setSt] = useState(() => ({ on: {}, dano: {}, vida: {}, pico: {}, ataques: '', level: 10, diff: 'normal', qty: 1, many: 4, ...read() }))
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

  const boss = !!c && isBossAdaptive(c)
  const power = useMemo(() => Object.fromEntries(players.map((x) => [x.id, readPower(x)])), [players])
  const chosen = players.filter((p) => st.on[p.id])
  const level = Math.max(1, Math.min(100, Math.floor(Number(st.level)) || 1))
  const many = Math.max(1, Math.min(8, Math.floor(Number(st.many)) || 1))
  const p = useMemo(() => {
    if (!c) return null
    if (boss) {
      const team = chosen.length ? chosen.map((x) => fighterOf(x, st.dano[x.id], st.vida[x.id], st.pico[x.id])) : Array.from({ length: many }, () => fighterOfLevel(level))
      return bossPlan(c, team, { diff: st.diff, attacks: st.ataques, who: chosen.length ? '' : `${many} ${many > 1 ? 'players' : 'player'} de nível ${level}` })
    }
    return plan(c, chosen.length ? chosen.map((x) => fighterOf(x, st.dano[x.id], st.vida[x.id], st.pico[x.id])) : [fighterOfLevel(level)], { diff: st.diff, qty: st.qty })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, players, st])
  const src = c && boss ? originalOf(c) : c
  const skills = c ? [...(src.skills?.magias || []), ...(src.skills?.estilos || []), ...(boss ? [] : src.skills?.passivas || [])] : []
  const hitFor = (s) => (boss ? hitOf(p, s) : p.hits[s.id])

  const write = async (row) => {
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('characters').update(row).eq('id', c.id).eq('version', c.version).select('id').maybeSingle()
    setBusy(false)
    if (error) return setErr(error.message)
    if (!data) return setErr('A ficha mudou enquanto esta janela estava aberta. Feche e abra de novo.')
    onDone()
  }
  const save = () => write(boss ? applyBoss(c, p) : applyPlan(c, p))
  const restore = () => { if (confirm('Voltar este boss aos números originais, com a Vida cheia?')) write(restoreBoss(c)) }

  return (
    <Modal onClose={onClose} hideClose>
      <h3>Adaptar {charName(monster)}</h3>
      {err && <p className="notice">{err}</p>}
      {!c ? !err && <p className="muted">Carregando…</p> : (
        <div className="stack">
          <div>
            <b>Quem vai lutar?</b>
            <p className="muted small" style={{ margin: '4px 0' }}>A conta usa dano, custo, Magículas, passivas, defesas e status da ficha. Digite um número para trocar. Sem ninguém marcado, vale o level escolhido abaixo.</p>
            {players.map((x) => (
              <div key={x.id} className="row wrap adapt-row">
                <label className="inline grow" style={st.on[x.id] ? { flexBasis: '100%' } : undefined}><input type="checkbox" checked={!!st.on[x.id]} onChange={(e) => set({ on: { ...st.on, [x.id]: e.target.checked } })} style={{ width: 'auto' }} /> {charName(x)} <small className="muted">Nv {x.master_data?.level ?? 1}</small></label>
                {st.on[x.id] && [['dano', 'Dano por turno'], ...(boss ? [['pico', 'Maior ataque']] : []), ['vida', 'Aguenta']].map(([k, label]) => (
                  <label key={k} className="inline small">{label}
                    <input type="number" min="1" inputMode="numeric" placeholder={String(power[x.id][k])} value={st[k][x.id] ?? ''} onChange={(e) => set({ [k]: { ...st[k], [x.id]: e.target.value } })} style={{ width: 110 }} aria-label={`${label} de ${charName(x)}`} />
                  </label>
                ))}
                {st.on[x.id] && (
                  <small className="muted" style={{ flexBasis: '100%' }}>
                    Dano lido de: {power[x.id].why.join(' + ')} · {fmt(power[x.id].mag)} Magículas{power[x.id].back > 0 && `, +${fmt(power[x.id].back)} por turno`} · até {power[x.id].casts} {power[x.id].casts > 1 ? 'magias' : 'magia'} por turno
                    {power[x.id].odd > 0 && <b> · A Barreira de {fmt(power[x.id].odd)} ficou fora da conta, por ser alta demais. Se for de verdade, digite quanto aguenta.</b>}
                  </small>
                )}
              </div>
            ))}
          </div>
          <div className="row wrap">
            {!chosen.length && <label className="inline">Level dos players <input type="number" min="1" max="100" value={st.level} onChange={(e) => set({ level: e.target.value })} style={{ width: 80 }} /></label>}
            {boss && !chosen.length && <label className="inline">Quantos players <input type="number" min="1" max="8" value={st.many} onChange={(e) => set({ many: e.target.value })} style={{ width: 70 }} /></label>}
            {!boss && <label className="inline">Quantidade <input type="number" min="1" max="50" value={st.qty} onChange={(e) => set({ qty: e.target.value })} style={{ width: 80 }} /></label>}
            {boss && <label className="inline">Ataques para cair <input type="number" min="1" max="100" placeholder={String(ATTACKS[st.diff])} value={st.ataques} onChange={(e) => set({ ataques: e.target.value })} style={{ width: 80 }} /></label>}
            <div className="row seg" role="group" aria-label="Dificuldade">
              {DIFFS.map(([k, l]) => <button key={k} type="button" className={'btn small' + (st.diff === k ? ' primary' : '')} aria-pressed={st.diff === k} onClick={() => set({ diff: k })}>{l}</button>)}
            </div>
          </div>
          <div className="adapt-preview">
            <b>Vai ficar assim</b>
            {boss
              ? <p style={{ margin: '4px 0' }}>Nível {p.level} · {fmt(p.total)} de Vida ({p.phases} × {fmt(p.phase)}){p.chance != null && <> · chance de vitória: cerca de {Math.round(p.chance * 20) * 5}%</>}</p>
              : <p style={{ margin: '4px 0' }}>Nível {p.level} · {p.qty > 1 ? `${p.qty} × ${fmt(p.each)} = ${fmt(p.total)}` : fmt(p.each)} de Vida</p>}
            {boss && !p.hearts && <p className="small" style={{ margin: '2px 0' }}>Aguenta uns {Math.max(1, Math.round(p.total / p.pico))} ataques de {fmt(p.pico)} ({p.top}). Recompensa sugerida: <b>{fmt(p.xp)} de XP</b> para cada player.</p>}
            {boss && p.hearts && <p className="small muted" style={{ margin: '2px 0' }}>Este boss tira Corações, então só a Vida dele muda. Marque só quem causa dano.</p>}
            {skills.filter(hitFor).map((s) => {
              const h = hitFor(s)
              return <p key={s.id} className="small muted" style={{ margin: '2px 0' }}><b>{s.name}</b>: {h.by.some((x) => x.roll !== h.by[0].roll) ? h.by.map((x) => `${x.name} ${fmt(x.avg)}`).join(' · ') : `${h.main.roll} • média ${fmt(h.main.avg)}`}</p>
            })}
          </div>
          {boss && <p className="muted small" style={{ margin: 0 }}>A chance é uma estimativa. Sorte, combos e pontos fracos mudam a luta.</p>}
          <div className="row end wrap">
            {boss && isAdaptedBoss(c) && <button type="button" className="btn" disabled={busy} onClick={restore}>Voltar ao original</button>}
            <button type="button" className="btn" onClick={onClose}>Cancelar</button>
            <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Ajustando…' : 'Adaptar'}</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
