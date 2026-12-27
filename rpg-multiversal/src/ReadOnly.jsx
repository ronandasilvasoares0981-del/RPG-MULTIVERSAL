import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { ATTR_GROUPS, TYPED_KINDS, fmtQty, rankClass, skillType, skillTypeName, softSlash } from './lib'
import LoreNote from './LoreNote'
import { BARS, attrBonus, modLabel } from './bars'
import { BarMeter } from './BarUI'
import { Fx } from './ui'

export default function ReadOnly({ token }) {
  const [c, setC] = useState(undefined)

  useEffect(() => {
    supabase.rpc('get_character_by_token', { t: token }).then(({ data }) => setC(data || null))
  }, [token])

  if (c === undefined) return <div className="center-screen">Carregando…</div>
  if (c === null) return <div className="center-screen">Link inválido ou ficha removida.</div>

  const d = c.data || {}
  const m = c.master_data || {}
  const skills = c.skills || {}

  return (
    <div className="app">
      <header className="top"><span className="brand">⚔ RPG Multiversal</span><span className="badge warn">somente leitura</span></header>
      <main className="stack">
        <div className="panel sheet-head">
          <div className="avatar big" style={c.photo_url ? { backgroundImage: `url(${c.photo_url})` } : null}>{!c.photo_url && '🛡'}</div>
          <div>
            <h2 style={{ margin: 0 }}>{d.name || 'Sem nome'}</h2>
            <div className="muted">{softSlash([d.race, d.class].filter(Boolean).join(' · '))} · Nv {m.level ?? 1} (classe {m.class_level ?? 1})</div>
            <div className="muted small">Player: {d.player_name || '—'} · {d.place || 'local desconhecido'} · {d.age ? d.age + ' anos' : ''}</div>
          </div>
        </div>

        <section className="panel">
          {BARS.filter((b) => !b.optional || c.bars_pct?.[b.key] > 0).map((b) => <BarMeter key={b.key} def={b} bar={{ cur: c.bars_pct?.[b.key] ?? 0, max: 100 }} pctOnly veil effects={c.effects || []} />)}
        </section>

        {(m.blessing || m.curse || m.elements) && (
          <section className="panel">
            <div className="lore-notes">
              <LoreNote kind="buff" icon="✝" title="Bênção" text={m.blessing} />
              <LoreNote kind="debuff" icon="☠" title="Maldição" text={m.curse} />
              <LoreNote icon="✦" title="Elementos" text={m.elements} />
            </div>
          </section>
        )}

        {c.data?.totals && Object.values(c.data.totals).some((v) => Number(v)) && (
          <section className="panel row wrap">
            {ATTR_GROUPS.map((g) => (
              <span key={g.icon} className="chip"><img className="attr-ico" src={`/attrs/${g.icon}.webp`} alt="" /> {g.title}: <b>{fmtQty(c.data.totals[g.icon])}</b></span>
            ))}
          </section>
        )}
        {Object.keys(attrBonus(c.effects)).length > 0 && (
          <section className="panel grid three">
            {ATTR_GROUPS.map((g) => {
              const bonus = attrBonus(c.effects)
              const rows = g.fields.filter(([k]) => bonus[k])
              if (!rows.length) return null
              return (
                <div key={g.title} className="attr-group">
                  <h4><img className="attr-ico" src={`/attrs/${g.icon}.webp`} alt="" /> {g.title}</h4>
                  {rows.map(([k, l]) => <div key={k} className="row between"><span>{l}</span><b className={bonus[k] > 0 ? 'bonus-up' : 'bonus-down'}>{bonus[k] > 0 ? '+' : '−'}{fmtQty(Math.abs(bonus[k]))}</b></div>)}
                </div>
              )
            })}
          </section>
        )}

        {(c.effects || []).length > 0 && (
          <section className="panel">
            <h3>Efeitos</h3>
            {c.effects.map((e, i) => (
              <div key={i} className={'effect ' + e.kind}><Fx icon={e.icon} kind={e.kind} /> <b>{e.name}</b>{modLabel(e) ? <span className="muted small"> · {modLabel(e)}</span> : null}{e.duration ? <span className="muted small"> · {e.duration}</span> : null} <span className="muted small">{e.description}</span></div>
            ))}
          </section>
        )}

        {[['magias', 'Magias'], ['passivas', 'Passivas'], ['estilos', 'Estilos de luta']].map(([k, l]) =>
          (skills[k] || []).length > 0 && (
            <section className="panel" key={k}>
              <h3>{l}</h3>
              {skills[k].map((s) => (
                <div key={s.id} className="skill"><span className={rankClass(s.rank || 'F')}>{s.rank || 'F'}</span><div className="grow"><b>{s.name}</b>{TYPED_KINDS.includes(k) && <span className={'badge type-badge type-' + skillType(s)}>{skillTypeName(k, skillType(s))}</span>}
                  <div className="chips">{s.cost && <span>⚡ {s.cost}</span>}{s.damage && <span>⚔ {s.damage}</span>}{s.range && <span>🎯 {s.range}</span>}</div>
                  {s.description && <p className="small pre">{s.description}</p>}</div></div>
              ))}
            </section>
          )
        )}

        {(d.items || []).length > 0 && (
          <section className="panel">
            <h3>Itens</h3>
            {d.items.map((it) => <div key={it.id}><b>{it.name}</b> x{fmtQty(it.qty)}<span className="muted small">{it.desc}</span></div>)}
          </section>
        )}

        {(d.story || d.story_tagline) && (
          <section className="panel">
            <h3>História</h3>
            <article className="story">
              {d.story_tagline && <p className="story-tagline">{d.story_tagline}</p>}
              {String(d.story || '').split(/\n\s*\n/).filter((p) => p.trim()).map((p, i) => <p key={i}>{p.trim()}</p>)}
            </article>
          </section>
        )}
      </main>
    </div>
  )
}
