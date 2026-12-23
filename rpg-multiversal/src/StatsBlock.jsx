import { ATTR_GROUPS } from './lib'
import { attrBonus } from './bars'

/** Substatus (Físico, Mental, Foco) com bônus de buff. Usado no combate (mestre) e nos NPCs da party. */
export default function StatsBlock({ c, effects, hideTop = false }) {
  const attrs = c.data?.attrs || {}
  const bonus = attrBonus(effects)
  const totals = c.data?.totals || {}
  const m = c.master_data || {}
  const fx = effects.filter((e) => e.name)
  return (
    <div className="cstats">
      {!hideTop && <div className="cstats-top">
        {m.level != null && <span className="chip">Nv {m.level}</span>}
        {m.class_level ? <span className="chip">Classe {m.class_level}</span> : null}
        {m.guild_rank ? <span className="chip">Guilda {m.guild_rank}</span> : null}
        {fx.map((e, i) => <span key={e.id || i} className={`chip fx-chip ${e.kind === 'debuff' ? 'down' : 'up'}`} title={e.description || ''}>{e.kind === 'debuff' ? '▼' : '▲'} {e.name}</span>)}
      </div>}
      <div className="cstats-groups">
        {ATTR_GROUPS.map((g) => {
          return (
            <div key={g.icon} className="cgroup">
              <div className="cgroup-head">
                <img className="attr-ico" src={`/attrs/${g.icon}.webp`} alt="" width="18" height="18" />
                <b>{g.title}</b>
                <span className="cgroup-total" title="Total do grupo (o mesmo campo “Total” da ficha)">Total <b>{(Number(totals[g.icon]) || 0).toLocaleString('pt-BR')}</b></span>
              </div>
              {g.fields.map(([k, l]) => {
                const base = Number(attrs[k]) || 0
                const b = bonus[k] || 0
                return (
                  <div key={k} className="cattr">
                    <span>{l}</span>
                    <strong>{(base + b).toLocaleString('pt-BR')}</strong>
                    {b ? <small className={b > 0 ? 'up' : 'down'}>{base.toLocaleString('pt-BR')}{b > 0 ? ' +' : ' '}{b.toLocaleString('pt-BR')}</small> : null}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

