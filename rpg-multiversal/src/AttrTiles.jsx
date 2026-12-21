import { attrBonus } from './bars'
import { attrExpr } from './dice'
import { ATTR_GROUPS } from './lib'
import { NumInput } from './ui'

/**
 * Substatus por grupo (Físico, Mental, Foco).
 * Mestre: vê o valor base e o bônus. Player: não vê o valor base, só o bônus (+N) que o mestre deu.
 * Tocar em um substatus rola 1d20 + valor (a conta usa o valor real, mesmo oculto).
 */
export default function AttrTiles({ ctx }) {
  const { char, setCol, effects, master, canEdit, doRoll } = ctx
  const attrs = char.data?.attrs || {}
  const totals = char.data?.totals || {}
  const setTotal = (k, v) => setCol('data', (cur) => ({ ...cur, totals: { ...(cur.totals || {}), [k]: v } }))
  const bonus = attrBonus(effects)
  return (
    <div className="attr-tiles">
      {ATTR_GROUPS.map((g) => (
        <div key={g.title} className="attr-tile">
          <h4>
            <img className="attr-ico" src={`/attrs/${g.icon}.webp`} alt="" width="26" height="26" /> {g.title}
            <label className="attr-total" title={`Valor total de ${g.title} (o player preenche)`}>
              <span>Total</span>
              {canEdit
                ? <NumInput live={false} value={Number(totals[g.icon]) || 0} onCommit={(v) => setTotal(g.icon, v)} aria-label={`Total de ${g.title}`} />
                : <strong>{Number(totals[g.icon]) || 0}</strong>}
            </label>
          </h4>
          {g.fields.map(([k, l]) => {
            const b = bonus[k] || 0
            return (
              <button type="button" key={k} className="attr-row" disabled={!canEdit} onClick={() => doRoll(attrExpr(k), l)} title={`Rolar 1d20 + ${l}`}>
                <span>{l}</span>
                {master && <strong>{attrs[k] ?? 0}</strong>}
                {b !== 0 && <em className={b > 0 ? 'buff' : 'debuff'} title="Bônus de estado">{b > 0 ? '+' : '−'}{Math.abs(b)}</em>}
                <i aria-hidden="true">🎲</i>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}
