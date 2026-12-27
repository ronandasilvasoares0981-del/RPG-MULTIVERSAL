import { softSlash } from './lib'
import { useMemo } from 'react'
import { barcode } from './tabs/CartaoTab'

/** Cartão pequeno do personagem (Visão geral e Party). */
export default function IdMini({ id, name, card_title, race, klass, player_name, place, photo_url, guild, guild_rank, extra, onOpen, badge }) {
  const code = useMemo(() => barcode(String(id || name || 'x')), [id, name])
  const clickable = !!onOpen
  return (
    <div className={'idmini' + (clickable ? '' : ' static')}
      {...(clickable ? { role: 'button', tabIndex: 0, onClick: onOpen, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }, 'aria-label': `Abrir o cartão de ${name || 'personagem'}` } : {})}>
      <div className="idmini-banner">{card_title || 'RPG Multiversal'}</div>
      <div className="idmini-body">
        <div className="idmini-photo">
          {photo_url ? <img src={photo_url} alt="" loading="lazy" /> : <span aria-hidden="true">🛡</span>}
        </div>
        <div className="idmini-info">
          <strong>{name || 'Sem nome'}{badge}</strong>
          <span className="idmini-rank">{softSlash([race, klass].filter(Boolean).join(' · ')) || '—'}</span>
          <small>Player: {player_name || '—'}</small>
          <small>Local: {place || '—'}</small>
          <small className="idmini-guild">
            Guilda: {guild_rank ? <b className="guild-rank">Rank {guild_rank}</b> : '—'}{guild ? ` · ${guild}` : ''}
          </small>
          {extra}
        </div>
      </div>
      <div className="barcode">{code.map((w, i) => <i key={i} style={{ width: w * 2 }} />)}</div>
    </div>
  )
}
