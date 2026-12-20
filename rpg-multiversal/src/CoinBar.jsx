import { useState } from 'react'
import { supabase } from './supabase'

export const coinsText = (n) => {
  const v = Number(n) || 0
  return `${v} ${v === 1 ? 'moeda' : 'moedas'}`
}

export function CoinBadge({ coins }) {
  return <span className="coin-badge"><i className="coin-dot" aria-hidden="true" />{coinsText(coins)}</span>
}

/** Saldo de moedas. O mestre também dá, tira e define o saldo (o player só vê). */
export default function CoinBar({ ctx }) {
  const { char, master, reload } = ctx
  const [amt, setAmt] = useState('10')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const n = Math.max(0, Math.floor(Number(amt)) || 0)

  const run = async (delta, set = false) => {
    setBusy(true)
    setErr('')
    const { error } = await supabase.rpc('adjust_coins', { p_char: char.id, p_amount: delta, p_set: set })
    setBusy(false)
    if (error) return setErr(error.message)
    await reload()
  }

  return (
    <div className="panel coinbar">
      <div className="row wrap">
        <CoinBadge coins={char.coins} />
        {master && (
          <>
            <button type="button" className="btn small" disabled={busy || !n} onClick={() => run(-n)}>− Tirar</button>
            <input type="number" min="0" value={amt} onChange={(e) => setAmt(e.target.value)} style={{ width: 90 }} aria-label="Quantidade de moedas" />
            <button type="button" className="btn small primary" disabled={busy || !n} onClick={() => run(n)}>+ Dar</button>
            <button type="button" className="btn small" disabled={busy} onClick={() => run(n, true)}>Definir saldo</button>
          </>
        )}
      </div>
      {err && <p className="notice">{err}</p>}
    </div>
  )
}
