import PhotoBox from '../PhotoBox'
import { BARS, effectiveBars, modLabel } from '../bars'
import { BarMeter } from '../BarUI'
import { iconKey } from '../fxcatalog'
import { attrExpr } from '../dice'
import { ATTRS } from '../lib'
import { Fx } from '../ui'

export default function GeralTab({ ctx }) {
  const { char, setCol, canEdit, master, effects, goto, doRoll } = ctx
  const d = char.data || {}
  const m = char.master_data || {}
  const attrs = d.attrs || {}
  const adj = d.photoAdjust || []
  const ebars = effectiveBars(char.bars || {}, effects)

  const setPhoto = (i) => ({ src, adj: a }) => {
    if (i === 0) setCol('photo_url', src || null)
    setCol('data', (cur) => {
      const photoAdjust = [...(cur.photoAdjust || [{}, {}])]
      photoAdjust[i] = a
      return { ...cur, photoAdjust, ...(i === 1 ? { photo2: src } : {}) }
    })
  }

  const counters = [
    ['magias', 'Magias', 'm-skills', (char.skills?.magias || []).length, 'skills:magias'],
    ['passivas', 'Passivas', 'm-talentos', (char.skills?.passivas || []).length, 'skills:passivas'],
    ['estilos', 'Estilos', 'm-mutacoes', (char.skills?.estilos || []).length, 'skills:estilos'],
    ['itens', 'Itens', 'm-inventario', (d.items || []).length, 'itens'],
    ['contratos', 'Contratos', 'm-anotacoes', (m.contracts || []).length, 'itens'],
    ['evolucoes', 'Evoluções', 'm-equipamentos', (m.evolutions || []).reduce((a, e) => a + (Number(e.qty) || 1), 0), 'itens']
  ]

  return (
    <div className="stack">
      <div className="hero panel">
        <div className="hero-photos">
          <PhotoBox src={char.photo_url} adj={adj[0]} canEdit={canEdit} charId={char.id} label="Foto 1" onChange={setPhoto(0)} />
          <PhotoBox src={d.photo2} adj={adj[1]} canEdit={canEdit} charId={char.id} label="Foto 2" onChange={setPhoto(1)} />
        </div>
        <div className="hero-info">
          <span className="badge">Nv {m.level ?? 1} · Classe {m.class_level ?? 1}</span>
          <h2>{d.name || 'Sem nome'}</h2>
          <p className="muted">{[d.race, d.class, d.place].filter(Boolean).join(' · ') || 'Preencha a aba Ficha'}</p>
          {(m.elements || m.blessing || m.curse) && (
            <p className="small">
              {m.elements && <span className="chip">✦ {m.elements}</span>}
              {m.blessing && <span className="chip buff">Benção: {m.blessing}</span>}
              {m.curse && <span className="chip debuff">Maldição: {m.curse}</span>}
            </p>
          )}
          <div className="fxchips">
            {effects.map((e) => (
              <span key={e.id} className={`chip fxchip ${e.kind}`} title={e.description || ''}>
                <Fx icon={e.icon || iconKey(e.name)} kind={e.kind} size={22} />
                <span>{e.name}{modLabel(e) ? ` · ${modLabel(e)}` : ''}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="counters">
        {counters.filter(([k, , , n]) => k !== 'evolucoes' || n > 0).map(([k, label, ico, n, to]) => (
          <button type="button" key={k} className="counter" onClick={() => goto(to)}>
            <img src={`/ui/${ico}.webp`} alt="" width="56" height="56" /><strong>{n}</strong><span>{label}</span>
          </button>
        ))}
      </div>

      <div className="grid two">
        <div className="panel stack tight">
          <h3>Sistema {!master && <small className="muted">(barras em %)</small>}</h3>
          {BARS.map((b) => <BarMeter key={b.key} def={b} bar={ebars[b.key]} compact pctOnly={!master} effects={effects} />)}
        </div>
        <div className="panel stack tight">
          <h3>Atributos <small className="muted">(toque para rolar 1d20)</small></h3>
          <div className="attr-compact">
            {ATTRS.map((a) => (
              <button type="button" key={a.key} className="attr-pill" disabled={!canEdit} onClick={() => doRoll(attrExpr(a.key), a.label)} title={`Rolar 1d20 + ${a.label}`}>
                <img className="attr-ico" src={`/attrs/${a.group}.webp`} alt="" width="34" height="34" />
                <span>{a.label}</span><strong>{attrs[a.key] ?? 0}</strong><em>🎲</em>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
