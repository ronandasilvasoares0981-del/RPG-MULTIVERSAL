import { useState } from 'react'
import { fmtQty, xpForLevel, xpInfo } from './lib'

/** Barra de XP. O mestre dá XP e sobe o level; o player só vê. */
export default function XpBar({ m, master, onChange, compact }) {
  const { xp, next, pct, ready } = xpInfo(m)
  const [gain, setGain] = useState('')
  const give = (e) => {
    e.preventDefault()
    const n = Math.trunc(Number(gain))
    if (!n) return
    onChange({ xp: Math.max(0, xp + n) })
    setGain('')
  }
  const levelUp = () => {
    const level = (Number(m?.level) || 1) + 1
    onChange({ level, xp: Math.max(0, xp - next), xp_next: xpForLevel(level) })
  }
  return (
    <div className={'xp' + (compact ? ' xp-compact' : '')}>
      <div className="xp-top">
        <span>XP · Nv {m?.level ?? 1}</span>
        <strong>{fmtQty(xp)} / {fmtQty(next)}</strong>
      </div>
      <div className="xp-track" role="meter" aria-label="Experiência" aria-valuemin={0} aria-valuemax={next || 0} aria-valuenow={xp}>
        <i style={{ width: `${pct}%` }} />
      </div>
      {ready && <small className="xp-ready">Pronto para subir de level!</small>}
      {master && onChange && (
        <form className="xp-actions" onSubmit={give}>
          <input type="number" inputMode="numeric" value={gain} onChange={(e) => setGain(e.target.value)} placeholder="+XP (ou −)" aria-label="XP a dar" />
          <button type="submit" className="btn small primary">Dar XP</button>
          {ready && <button type="button" className="btn small" onClick={levelUp}>Subir level</button>}
        </form>
      )}
    </div>
  )
}
