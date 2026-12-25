import PhotoBox from '../PhotoBox'
import { BARS, effectiveBars, modLabel } from '../bars'
import { BarMeter } from '../BarUI'
import { iconKey } from '../fxcatalog'
import AttrTiles from '../AttrTiles'
import { CoinBadge, coinsText } from '../CoinBar'
import IdMini from '../IdMini'
import LoreNote from '../LoreNote'
import { Fx } from '../ui'
import XpBar from '../XpBar'
import { classPools, classText, isElement, subclassesOf } from '../lib'

export default function GeralTab({ ctx }) {
  const { char, setCol, canEdit, master, effects, goto } = ctx
  const d = char.data || {}
  const m = char.master_data || {}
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

  const pools = classPools(d, m, char.skills)
  const pts = (key) => { const x = pools.find((q) => q.key === key); return x && (x.total || x.spent) ? <span className={'pts-tag' + (x.free < 0 ? ' over' : '')} title={`Pontos livres de ${x.name}`}> · 🎓 {x.free.toLocaleString('pt-BR')}</span> : null }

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
          <span className="badge">Nv {m.level ?? 1} · Classe {m.class_level ?? 1}{pts('main')}</span>{' '}
          {subclassesOf(d, m).filter((s) => !isElement(s.name)).map((s) => <span key={s.id} className="badge">{s.name || 'Subclasse'} · Nv {s.level ?? 0}{s.rank ? ` · ${s.rank}` : ''}{pts(s.id)}</span>)}{' '}
          <CoinBadge coins={char.coins} />
          {m.guild_rank && <span className={`guild-badge g-${m.guild_rank.toLowerCase()}`} title={m.guild || 'Rank de guilda'}>Guilda · Rank {m.guild_rank}</span>}
          {subclassesOf(d, m).some((s) => isElement(s.name)) && (
            <div className="element-badges">
              <small className="muted">Elementos</small>
              {subclassesOf(d, m).filter((s) => isElement(s.name)).map((s) => <span key={s.id} className="badge">{s.name.replace(/^\s*elemento\s+(?=\S)/i, '')} · Nv {s.level ?? 0}{s.rank ? ` · ${s.rank}` : ''}</span>)}
            </div>
          )}
          <h2>{d.name || 'Sem nome'}</h2>
          <p className="muted">{[d.race, classText(d, m), d.place].filter(Boolean).join(' · ') || 'Preencha a aba Ficha'}</p>
          <XpBar m={m} compact />
          {(m.elements || m.blessing || m.curse) && (
            <div className="lore-notes">
              {m.elements && (m.elements.length <= 60 && !m.elements.includes('\n')
                ? <span className="chip">✦ {m.elements}</span>
                : <LoreNote icon="✦" title="Elementos" text={m.elements} />)}
              <LoreNote kind="buff" icon="✝" title="Bênção" text={m.blessing} />
              <LoreNote kind="debuff" icon="☠" title="Maldição" text={m.curse} />
            </div>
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

      <div className="grid two overview">
        <div className="panel stack tight">
          <h3>Sistema {!master && <small className="muted">(barras em %)</small>}</h3>
          {BARS.map((b) => <BarMeter key={b.key} def={b} bar={ebars[b.key]} compact veil={!master} effects={effects} />)}
          <h4 className="sub-title">Substatus <small className="muted">(toque para rolar 1d20)</small></h4>
          <AttrTiles ctx={ctx} />
          {!master && <small className="muted">Os valores são definidos pelo mestre (você só vê). O número colorido ao lado é o bônus de buff.</small>}
        </div>
        <div className="panel stack tight">
          <h3>Cartão</h3>
          <IdMini id={char.id} name={d.name} card_title={d.card_title} race={d.race} klass={d.class} player_name={d.player_name} place={d.place}
            photo_url={char.photo_url} guild={char.master_data?.guild} guild_rank={char.master_data?.guild_rank}
            extra={<small>Moedas: {coinsText(char.coins)}</small>} onOpen={() => goto('cartao')} />
          <small className="muted">Toque no cartão para exportar PNG/PDF.</small>
        </div>
      </div>
    </div>
  )
}
