import { NumInput } from './ui'

const nf = (n) => Number(n || 0).toLocaleString('pt-BR')

/** Pontos de classe ao lado da classe/subclasse. O mestre pode dar (ou tirar) pontos extras. */
export default function ClassPoints({ pool, master, onBonus }) {
  if (!pool) return null
  return (
    <div className={'class-points' + (pool.free < 0 ? ' over' : '')}>
      <span title="1 ponto por level">🎓 <b>{nf(pool.free)}</b> {Math.abs(pool.free) === 1 ? 'ponto livre' : 'pontos livres'}</span>
      <small className="muted">{nf(pool.spent)} de {nf(pool.total)} gastos{!master && pool.bonus ? ` (${pool.bonus > 0 ? '+' : ''}${nf(pool.bonus)} extras)` : ''}</small>
      {master && (
        <label className="inline">Extras
          <NumInput value={pool.bonus} live={false} onCommit={onBonus} title="Pontos a mais (ou a menos, com −) dados pelo mestre" />
        </label>
      )}
    </div>
  )
}
