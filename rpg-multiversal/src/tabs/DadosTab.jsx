import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { rollDice } from '../lib'
import { Empty, Section } from '../ui'

export default function DadosTab({ ctx }) {
  const { char, profile, canEdit, online } = ctx
  const [count, setCount] = useState(1)
  const [sides, setSides] = useState(20)
  const [mod, setMod] = useState(0)
  const [label, setLabel] = useState('')
  const [last, setLast] = useState(null)
  const [rolls, setRolls] = useState([])

  const load = useCallback(async () => {
    if (!online) return
    const { data } = await supabase.from('rolls').select('*').eq('character_id', char.id).order('created_at', { ascending: false }).limit(30)
    setRolls(data || [])
  }, [char.id, online])

  useEffect(() => {
    load()
    if (!online) return
    const ch = supabase
      .channel('rolls-' + char.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rolls', filter: 'character_id=eq.' + char.id }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, char.id, online])

  const doRoll = async () => {
    const r = rollDice(count, sides, mod)
    setLast(r)
    await supabase.from('rolls').insert({
      character_id: char.id,
      user_id: profile.id,
      label,
      expr: `${count}d${sides}${mod === 0 ? '' : mod > 0 ? '+' + mod : mod}`,
      total: r.total,
      detail: { dice: r.dice, mod }
    })
    load()
  }

  return (
    <div className="stack">
      <Section title="Rolar dados">
        {!canEdit && <p className="muted">Só o dono da ficha e o mestre rolam por ela.</p>}
        <div className="row wrap">
          <input type="number" min="1" max="20" style={{ width: 70 }} value={count} onChange={(e) => setCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
          <select value={sides} onChange={(e) => setSides(Number(e.target.value))}>
            {[4, 6, 8, 10, 12, 20, 100].map((s) => <option key={s} value={s}>d{s}</option>)}
          </select>
          <label className="inline">mod
            <input type="number" style={{ width: 70 }} value={mod} onChange={(e) => setMod(Number(e.target.value) || 0)} />
          </label>
          <input placeholder="Para quê? (opcional)" value={label} onChange={(e) => setLabel(e.target.value)} />
          <button className="btn primary" disabled={!canEdit} onClick={doRoll}>Rolar</button>
        </div>
        {last && (
          <div className="dice-result">
            <div className="big-number">{last.total}</div>
            <div className="muted">[{last.dice.join(', ')}]{mod ? ` ${mod > 0 ? '+' : ''}${mod}` : ''}</div>
          </div>
        )}
      </Section>
      <Section title="Histórico desta ficha">
        {rolls.length === 0 && <Empty>Nenhuma rolagem ainda.</Empty>}
        {rolls.map((r) => (
          <div key={r.id} className="roll">
            <b>{r.total}</b> <span className="muted">{r.expr}</span> <span className="small">[{(r.detail?.dice || []).join(', ')}]</span>
            {r.label && <em> — {r.label}</em>}
            <span className="muted small right">{new Date(r.created_at).toLocaleString('pt-BR')}</span>
          </div>
        ))}
      </Section>
    </div>
  )
}
