import { useMemo } from 'react'
import PhotoBox from '../PhotoBox'
import { BARS, effectiveBars, modLabel } from '../bars'
import { BarMeter } from '../BarUI'
import { iconKey } from '../fxcatalog'
import AttrTiles from '../AttrTiles'
import { CoinBadge, coinsText } from '../CoinBar'
import { barcode } from './CartaoTab'
import { Fx } from '../ui'
import XpBar from '../XpBar'
import { classText, subclassesOf } from '../lib'

export default function GeralTab({ ctx }) {
  const { char, setCol, canEdit, master, effects, goto } = ctx
  const d = char.data || {}
  const m = char.master_data || {}
  const adj = d.photoAdjust || []
  const ebars = effectiveBars(char.bars || {}, effects)
  const code = useMemo(() => barcode(char.id), [char.id])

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
          <span className="badge">Nv {m.level ?? 1} · Classe {m.class_level ?? 1}</span>{' '}
          {subclassesOf(d, m).map((s) => <span key={s.id} className="badge">{s.name || 'Subclasse'} · Nv {s.level ?? 0}{s.rank ? ` · ${s.rank}` : ''}</span>)}{' '}
          <CoinBadge coins={char.coins} />
          {m.guild_rank && <span className={`guild-badge g-${m.guild_rank.toLowerCase()}`} title={m.guild || 'Rank de guilda'}>Guilda · Rank {m.guild_rank}</span>}
          <h2>{d.name || 'Sem nome'}</h2>
          <p className="muted">{[d.race, classText(d, m), d.place].filter(Boolean).join(' · ') || 'Preencha a aba Ficha'}</p>
          <XpBar m={m} compact />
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
          <div className="idmini" role="button" tabIndex={0} onClick={() => goto('cartao')} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goto('cartao') } }} aria-label="Abrir o cartão do personagem">
            <div className="idmini-banner">{d.card_title || 'RPG Multiversal'}</div>
            <div className="idmini-body">
              <div className="idmini-photo">
                {char.photo_url ? <img src={char.photo_url} alt="" /> : <span aria-hidden="true">🛡</span>}
              </div>
              <div className="idmini-info">
                <strong>{d.name || 'Sem nome'}</strong>
                <span className="idmini-rank">{[d.race, d.class].filter(Boolean).join(' · ') || '—'}</span>
                <small>Player: {d.player_name || '—'}</small>
                <small>Local: {d.place || '—'}</small>
                <small>Moedas: {coinsText(char.coins)}</small>
              </div>
            </div>
            <div className="barcode">{code.map((w, i) => <i key={i} style={{ width: w * 2 }} />)}</div>
          </div>
          <small className="muted">Toque no cartão para exportar PNG/PDF.</small>
        </div>
      </div>
    </div>
  )
}
