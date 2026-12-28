import { NumInput } from './ui'
import { BAR_MIN, BAR_SPECIALS, STEPS, adjustBar, barCap, barBuffWinner, barHidden, barImageIndex, barSpecial, pctSigned, setBarMax, setBarrier } from './bars'

/**
 * Barra com orbe, igual ao RPG de espaço.
 * veil = visão do player: um efeito de "percepção cega" esconde o valor (??).
 * pctOnly = mostra porcentagem em vez de atual/máximo (link público de leitura).
 */
export function BarMeter({ def, bar, compact, pctOnly, veil, effects }) {
  const p = pctSigned(bar.cur, bar.max)
  const special = barSpecial(def.key, effects)
  const buffWin = barBuffWinner(def.key, effects)

  if (veil && barHidden(effects)) {
    return (
      <div className={`bar2 tone-${def.tone}${compact ? ' bar2-compact' : ''}`}>
        <div className="bar2-ico bar2-veil" aria-hidden="true">?</div>
        <div className="bar2-body">
          <div className="bar2-top"><span>{def.label}</span><strong title="Você não consegue perceber isto agora">{pctOnly ? '??%' : '??/??'}</strong></div>
          <div className="bar2-track" aria-hidden="true" />
        </div>
      </div>
    )
  }

  const src = buffWin ? `/fx/${buffWin.icon}.webp` : def.icon || `/Bar/${def.img}/${barImageIndex(bar, special)}.webp`
  return (
    <div className={`bar2 tone-${def.tone}${compact ? ' bar2-compact' : ''}`}>
      <img className={`bar2-ico${buffWin ? ' bar2-ico-buff' : ''}${def.optional && !(bar.cur > 0) ? ' bar2-broken' : ''}`} src={src} alt="" aria-hidden="true" draggable="false" />
      <div className="bar2-body">
        <div className="bar2-top">
          <span>
            {def.label}
            {special ? <em className="bar2-state"> · {BAR_SPECIALS[def.key][special]}</em> : buffWin ? <em className="bar2-state buff"> · {buffWin.name}</em> : null}
          </span>
          <strong>{pctOnly ? `${p}%` : `${Number(bar.cur).toLocaleString('pt-BR')}/${Number(bar.max).toLocaleString('pt-BR')}`}</strong>
        </div>
        <div className="bar2-track" role="meter" aria-label={def.label} aria-valuemin={0} aria-valuemax={pctOnly ? 100 : bar.max} aria-valuenow={pctOnly ? p : bar.cur}>
          <i style={{ width: `${Math.max(0, p)}%` }} />
        </div>
      </div>
    </div>
  )
}

/** Barra com controles do mestre: passos, atual e máximo. */
export function BarControl({ def, bar, onChange, effects }) {
  const cap = barCap(def.key, bar, effects)
  const barrier = def.key === 'barreira'
  const setMax = (n) => {
    const nb = setBarMax(bar, n)
    const nc = barCap(def.key, nb, effects)
    // barreira inteira continua inteira quando o máximo muda
    onChange({ ...nb, cur: barrier && (Number(bar.cur) || 0) >= cap ? nc : Math.min(Number(bar.cur) || 0, nc) })
  }
  return (
    <div className="bar-card">
      <BarMeter def={def} bar={bar} effects={effects} />
      <div className="steps">
        {STEPS.map((s) => (
          <button key={s} type="button" className="btn small" onClick={() => onChange(barrier ? setBarrier(bar, (Number(bar.cur) || 0) + s, effects) : adjustBar(bar, s, cap))} aria-label={`${def.label} ${s > 0 ? '+' : ''}${s}`}>
            {s > 0 ? `+${s}` : s}
          </button>
        ))}
      </div>
      <div className="row">
        <label className="mini"><span>Atual</span>
          <NumInput value={bar.cur} onCommit={(n) => onChange(barrier ? setBarrier(bar, n, effects) : { ...bar, cur: Math.min(Math.max(BAR_MIN, n), cap) })} aria-label={`${def.label} atual`} />
        </label>
        <label className="mini"><span>Máximo</span>
          <NumInput live={false} value={bar.max} onCommit={setMax} aria-label={`${def.label} máximo`} title="Confirme com Enter ou saindo do campo" />
        </label>
      </div>
      {barrier && <small className="muted">O Máximo é o limite: somar barreira nunca passa dele. Máximo 0 = sem barreira.</small>}
      {barrier && (
        <label className="check">
          <input type="checkbox" checked={!!bar.share} onChange={(e) => onChange({ ...bar, share: e.target.checked })} /><span>Dar este limite para a party toda</span>
        </label>
      )}
    </div>
  )
}
