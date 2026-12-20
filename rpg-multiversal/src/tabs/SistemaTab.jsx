import { useState } from 'react'
import { supabase } from '../supabase'
import { BAR_DEFS, barImg, pct } from '../lib'
import { Empty, Fx, IconPicker, Meter, Section } from '../ui'

function BarEditor({ label, color, bar, img, onChange }) {
  const b = bar || { cur: 0, max: 100 }
  const set = (patch) => onChange({ ...b, ...patch })
  const clamp = (n) => Math.max(0, Math.min(b.max, n))
  return (
    <div className="bar-editor">
      <Meter label={label} value={pct(b)} color={color} text={`${b.cur}/${b.max} (${pct(b)}%)`} />
      <div className="row wrap">
        {[-10, -1, 1, 10].map((n) => (
          <button key={n} className="btn small" onClick={() => set({ cur: clamp(b.cur + n) })}>{n > 0 ? '+' + n : n}</button>
        ))}
        <label className="inline">atual
          <input type="number" value={b.cur} onChange={(e) => set({ cur: clamp(Number(e.target.value) || 0) })} />
        </label>
        <label className="inline">máx
          <input type="number" value={b.max} onChange={(e) => set({ max: Math.max(1, Number(e.target.value) || 1) })} />
        </label>
      </div>
    </div>
  )
}

export default function SistemaTab({ ctx }) {
  const { char, setCol, master, effects, reloadLists } = ctx
  const bars = char.bars || {}
  const [form, setForm] = useState({ kind: 'buff', icon: '', name: '', description: '' })
  const [err, setErr] = useState('')

  const add = async () => {
    if (!form.name.trim()) return
    const { error } = await supabase.from('effects').insert({ character_id: char.id, ...form, name: form.name.trim() })
    if (error) return setErr(error.message)
    setForm({ kind: 'buff', icon: '', name: '', description: '' })
    setErr('')
    reloadLists()
  }
  const remove = async (id) => {
    await supabase.from('effects').delete().eq('id', id)
    reloadLists()
  }

  return (
    <div className="stack">
      <Section title="Estado atual">
        {master ? (
          BAR_DEFS.map(([k, l, c]) => (
            <BarEditor key={k} label={l} color={c} bar={bars[k]} img={barImg(k, pct(bars[k]))} onChange={(nb) => setCol('bars', (cur) => ({ ...cur, [k]: nb }))} />
          ))
        ) : (
          <>
            {BAR_DEFS.map(([k, l, c]) => <Meter key={k} label={l} color={c} value={pct(bars[k])} img={barImg(k, pct(bars[k]))} />)}
            <p className="muted small">Você vê só a porcentagem. O mestre controla os valores reais.</p>
          </>
        )}
      </Section>

      <Section title="Efeitos (buffs e debuffs)">
        {effects.length === 0 && <Empty>Nenhum efeito ativo.</Empty>}
        <div className="stack tight">
          {effects.map((e) => (
            <div key={e.id} className={'effect ' + e.kind}>
              <div className="grow">
                <Fx icon={e.icon} kind={e.kind} />
                <b>{e.name}</b> <span className={'badge ' + (e.kind === 'buff' ? 'ok' : 'warn')}>{e.kind}</span>
                {e.description && <div className="muted small">{e.description}</div>}
              </div>
              {master && <button className="btn small danger" onClick={() => remove(e.id)}>Remover</button>}
            </div>
          ))}
        </div>
        {master && (
          <div className="add-form">
            <h4>Adicionar efeito</h4>
            <div className="row wrap">
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value, icon: '' })}>
                <option value="buff">Buff</option>
                <option value="debuff">Debuff</option>
              </select>
              <input placeholder="Nome (ex.: Veneno, Fraqueza)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <IconPicker kind={form.kind} value={form.icon} onChange={(icon) => setForm({ ...form, icon })} />
            <textarea rows={2} placeholder="Descrição" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            {err && <p className="notice">{err}</p>}
            <button className="btn primary" onClick={add}>Adicionar</button>
          </div>
        )}
      </Section>
    </div>
  )
}
