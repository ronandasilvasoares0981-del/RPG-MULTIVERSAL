import { useState } from 'react'
import { supabase } from '../supabase'
import { BARS, effectiveBars, effectMods, modLabel } from '../bars'
import { EFFECT_CATALOG, iconKey } from '../fxcatalog'
import { BarControl, BarMeter } from '../BarUI'
import ModsEditor from '../ModsEditor'
import { Empty, Fx, Section } from '../ui'

const blank = { kind: 'debuff', icon: '', name: '', description: '', duration: '', mods: [] }

export default function SistemaTab({ ctx }) {
  const { char, setCol, master, effects, reloadLists } = ctx
  const bars = char.bars || {}
  const ebars = effectiveBars(bars, effects)
  const [fx, setFx] = useState(blank)
  const [err, setErr] = useState('')

  const setBar = (k) => (bar) => setCol('bars', (cur) => ({ ...cur, [k]: bar }))

  const add = async (e) => {
    e.preventDefault()
    if (!fx.name.trim()) return setErr('Dê um nome ao estado.')
    const mods = effectMods({ mods: fx.mods })
    const { error } = await supabase.from('effects').insert({
      character_id: char.id,
      kind: fx.kind,
      icon: fx.icon || iconKey(fx.name),
      name: fx.name.trim(),
      description: fx.description,
      duration: fx.duration,
      mods
    })
    if (error) return setErr(error.message)
    setFx({ ...blank, kind: fx.kind })
    setErr('')
    reloadLists()
  }
  const remove = async (id) => {
    await supabase.from('effects').delete().eq('id', id)
    reloadLists()
  }

  return (
    <div className="stack">
      {master ? (
        <div className="grid two">
          {BARS.map((b) => (
            <div key={b.key} className="stack tight">
              <BarControl def={b} bar={bars[b.key] || { cur: 0, max: 100 }} effects={effects} onChange={setBar(b.key)} />
              {ebars[b.key].max !== (bars[b.key]?.max ?? 0) && (
                <small className="muted">Máximo real com efeitos: <strong>{ebars[b.key].max}</strong> (base {bars[b.key]?.max})</small>
              )}
            </div>
          ))}
        </div>
      ) : (
        <Section title="Status (em %)">
          <div className="grid two">
            {BARS.map((b) => <BarMeter key={b.key} def={b} bar={ebars[b.key]} pctOnly effects={effects} />)}
          </div>
        </Section>
      )}

      <Section title="Estado atual">
        {effects.length === 0 && <Empty>Nenhum efeito ativo.</Empty>}
        <div className="fxchips">
          {effects.map((e) => (
            <span key={e.id} className={`chip fxchip ${e.kind}`}>
              <Fx icon={e.icon || iconKey(e.name)} kind={e.kind} size={24} />
              <span title={e.description || ''}>
                {e.kind === 'buff' ? 'BUFF' : 'DEBUFF'} · {e.name}
                {modLabel(e) ? ` · ${modLabel(e)}` : ''}
                {e.duration ? ` · ${e.duration}` : ''}
              </span>
              {master && <button type="button" onClick={() => remove(e.id)} aria-label={`Remover ${e.name}`}>✕</button>}
            </span>
          ))}
        </div>
        {effects.some((e) => e.description) && (
          <ul className="plain-list">
            {effects.filter((e) => e.description).map((e) => (
              <li key={e.id}><strong>{e.name}:</strong> <span className="muted">{e.description}</span></li>
            ))}
          </ul>
        )}

        {master && (
          <form className="add-form" onSubmit={add}>
            <h4>Adicionar estado</h4>
            <details className="fx-picker">
              <summary>Escolher por ícone ({EFFECT_CATALOG.length})</summary>
              <div className="fx-grid">
                {EFFECT_CATALOG.map(([id, name, type]) => {
                  const v = `${type}/${id}`
                  return (
                    <button key={id} type="button" className={`fx-pick ${type}${fx.icon === v ? ' on' : ''}`} title={`${name} (${type === 'buff' ? 'BUFF' : 'DEBUFF'})`}
                      onClick={() => setFx({ ...fx, icon: v, name, kind: type })}>
                      <img src={`/fx/${v}.webp`} width="40" height="40" alt={name} draggable="false" />
                    </button>
                  )
                })}
              </div>
            </details>
            <div className="grid two">
              <label className="field"><span>Tipo</span>
                <select value={fx.kind} onChange={(e) => setFx({ ...fx, kind: e.target.value })}>
                  <option value="debuff">DEBUFF (ruim)</option>
                  <option value="buff">BUFF (bom)</option>
                </select>
              </label>
              <label className="field"><span>Nome</span>
                <input list="fx-presets" value={fx.name} onChange={(e) => setFx({ ...fx, name: e.target.value, icon: '' })} placeholder="Fraqueza, Veneno…" />
              </label>
              <label className="field"><span>Duração (opcional)</span>
                <input value={fx.duration} onChange={(e) => setFx({ ...fx, duration: e.target.value })} placeholder="3 turnos" />
              </label>
              <label className="field"><span>Descrição (opcional)</span>
                <input value={fx.description} onChange={(e) => setFx({ ...fx, description: e.target.value })} />
              </label>
            </div>
            <datalist id="fx-presets">{EFFECT_CATALOG.map(([id, name]) => <option key={id} value={name} />)}</datalist>
            <label className="field"><span>Barras afetadas (opcional) — muda o máximo; use − para diminuir</span></label>
            <ModsEditor value={fx.mods} onChange={(mods) => setFx({ ...fx, mods })} />
            <p className="muted small">Dica: o nome do estado muda a imagem das barras (Veneno, Queimadura, Terror, Sono…). Desespero, Terror ou Pavor escondem a % das barras do player.</p>
            {err && <p className="notice">{err}</p>}
            <button className="btn primary" type="submit">Adicionar estado</button>
          </form>
        )}
      </Section>
    </div>
  )
}
