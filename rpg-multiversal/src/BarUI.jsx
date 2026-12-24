import { NumInput } from './ui'
import { BAR_MIN, BAR_SPECIALS, STEPS, adjustBar, barCap, barBuffWinner, barHidden, barImageIndex, barSpecial, pctSigned, setBarMax } from './bars'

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

  const src = buffWin ? `/fx/${buffWin.icon}.webp` : `/Bar/${def.img}/${barImageIndex(bar, special)}.webp`
  return (
    <div className={`bar2 tone-${def.tone}${compact ? ' bar2-compact' : ''}`}>
      <img className={`bar2-ico${buffWin ? ' bar2-ico-buff' : ''}`} src={src} alt="" aria-hidden="true" draggable="false" />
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
  return (
    <div className="bar-card">
      <BarMeter def={def} bar={bar} effects={effects} />
      <div className="steps">
        {STEPS.map((s) => (
          <button key={s} type="button" className="btn small" onClick={() => onChange(adjustBar(bar, s, cap))} aria-label={`${def.label} ${s > 0 ? '+' : ''}${s}`}>
            {s > 0 ? `+${s}` : s}
          </button>
        ))}
      </div>
      <div className="row">
        <label className="mini"><span>Atual</span>
          <NumInput value={bar.cur} onCommit={(n) => onChange({ ...bar, cur: Math.min(Math.max(BAR_MIN, n), cap) })} aria-label={`${def.label} atual`} />
        </label>
        <label className="mini"><span>Máximo</span>
          <NumInput live={false} value={bar.max} onCommit={(n) => { const nb = setBarMax(bar, n); onChange({ ...nb, cur: Math.min(Number(bar.cur) || 0, barCap(def.key, nb, effects)) }) }} aria-label={`${def.label} máximo`} title="Confirme com Enter ou saindo do campo" />
        </label>
      </div>
    </div>
  )
}
