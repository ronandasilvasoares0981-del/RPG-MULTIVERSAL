import { useState } from 'react'
import { attrBonus } from './bars'
import { ATTR_GROUPS, cacheGet, cacheSet, fmtQty } from './lib'

const DEFAULT_KEYS = ['fisico', 'forca']
const GROUP_KEYS = ATTR_GROUPS.map((g) => g.icon)
const KEYS = ATTR_GROUPS.flatMap((g) => [g.icon, ...g.fields.map(([k]) => k)])
const LABELS = Object.fromEntries(ATTR_GROUPS.flatMap((g) => [[g.icon, g.title], ...g.fields]))

/**
 * Soma automática: quem está vendo escolhe os status e o total aparece embaixo (Físico = 140, Força = 20, Total = 160).
 * Só mostra: não muda nada na ficha. A escolha fica guardada no aparelho, uma para cada ficha.
 * O bônus dos estados entra na conta, igual às rolagens.
 */
export default function StatSum({ char, effects }) {
  const cacheKey = `soma:${char.id}`
  const [picked, setPicked] = useState(() => {
    const saved = cacheGet(cacheKey)
    return Array.isArray(saved) ? saved.filter((k) => KEYS.includes(k)) : DEFAULT_KEYS
  })
  const toggle = (k) => {
    const next = picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]
    setPicked(next)
    cacheSet(cacheKey, next)
  }
  const bonus = attrBonus(effects)
  const rows = KEYS.filter((k) => picked.includes(k)).map((k) => {
    const base = Math.trunc(Number((GROUP_KEYS.includes(k) ? char.data?.totals : char.data?.attrs)?.[k])) || 0
    const b = bonus[k] || 0
    return { k, base, b, value: base + b }
  })
  return (
    <section className="stat-sum" aria-label="Soma dos status">
      <h4>Soma dos status</h4>
      <div className="stat-sum-pick" role="group" aria-label="Status que entram na soma">
        {KEYS.map((k) => (
          <button type="button" key={k} className={picked.includes(k) ? 'on' : ''} aria-pressed={picked.includes(k)} onClick={() => toggle(k)}>{LABELS[k]}</button>
        ))}
      </div>
      <div className="stat-sum-box" aria-live="polite">
        {rows.length === 0 && <p>Toque nos status que você quer somar.</p>}
        {rows.map((r) => (
          <div key={r.k}>
            <span>{LABELS[r.k]} =</span> <strong>{fmtQty(r.value)}</strong>
            {r.b !== 0 && <small className={r.b > 0 ? 'bonus-up' : 'bonus-down'}>{fmtQty(r.base)} {r.b > 0 ? '+' : '−'} {fmtQty(Math.abs(r.b))}</small>}
          </div>
        ))}
        {rows.length > 0 && <div className="stat-sum-total"><span>Total =</span> <strong>{fmtQty(rows.reduce((s, r) => s + r.value, 0))}</strong></div>}
      </div>
    </section>
  )
}
