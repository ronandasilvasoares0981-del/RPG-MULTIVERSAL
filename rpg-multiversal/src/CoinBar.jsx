import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { COINS, bestUnit, coinById, coinsText, eventText, splitCoins } from './coins'

export { coinsText }

export function CoinIcon({ id, size = 16 }) {
  if (id === 'estelar') return <img className="coin-ico-img" src="/ui/coin-estelar.webp" alt="" width={size} height={size} />
  if (id === 'virada') return <img className="coin-ico-img event" src="/ui/coin-virada.webp" alt="" width={size + 6} height={size + 6} />
  return <i className={`coin-ico c-${id}`} style={{ width: size, height: size }} aria-hidden="true" />
}

/** Valor em moedas, cada moeda com o seu ícone. */
export function CoinBadge({ coins }) {
  const parts = splitCoins(coins)
  return (
    <span className="coin-badge" title={coinsText(coins)} aria-label={coinsText(coins)}>
      {parts.length === 0 ? <span className="coin-part"><CoinIcon id="bronze" />0</span>
        : parts.map((p) => <span key={p.coin.id} className="coin-part"><CoinIcon id={p.coin.id} />{p.qty.toLocaleString('pt-BR')} <small>{p.coin.name}</small></span>)}
    </span>
  )
}

/** Saldo ou preço em Moedas da Virada (moeda de evento). */
export function EventBadge({ n }) {
  const v = Math.max(0, Math.floor(Number(n) || 0))
  return <span className="coin-badge event" title={eventText(v)} aria-label={eventText(v)}><span className="coin-part"><CoinIcon id="virada" />{v.toLocaleString('pt-BR')} <small>Virada</small></span></span>
}

/** Campo de valor: quantidade + moeda. Devolve o total em Bronze (ou null se vazio e allowEmpty). */
export function CoinInput({ value, onChange, allowEmpty = false, min = 0, label = 'Valor' }) {
  const [unit, setUnit] = useState(() => bestUnit(value).id)
  const [qty, setQty] = useState(() => (value == null || value === '' ? '' : String(Math.floor(Number(value) / bestUnit(value).value))))
  // valor mudou de fora (outro item aberto): reposiciona
  useEffect(() => {
    const cur = qty === '' ? null : Math.floor(Number(qty)) * coinById(unit).value
    const v = value == null || value === '' ? null : Number(value)
    if (cur !== v) {
      const u = bestUnit(v)
      setUnit(u.id); setQty(v == null ? '' : String(Math.floor(v / u.value)))
    }
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const emit = (q, u) => {
    if (q === '') return onChange(allowEmpty ? null : 0)
    onChange(Math.max(min, Math.floor(Number(q) || 0)) * coinById(u).value)
  }
  return (
    <span className="coin-input">
      <input type="number" min={min} inputMode="numeric" value={qty} placeholder={allowEmpty ? 'vazio' : '0'} aria-label={label}
        onChange={(e) => { setQty(e.target.value); emit(e.target.value, unit) }} />
      <select value={unit} aria-label={`${label}: moeda`} onChange={(e) => { setUnit(e.target.value); emit(qty, e.target.value) }}>
        {COINS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </span>
  )
}

/** Saldo de moedas. O mestre também dá, tira e define o saldo (o player só vê). */
export default function CoinBar({ ctx }) {
  const { char, master, reload } = ctx
  const [amt, setAmt] = useState(10000)
  const [ev, setEv] = useState(10)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const n = Math.max(0, Math.floor(Number(amt)) || 0)

  const evN = Math.max(0, Math.floor(Number(ev)) || 0)

  const run = async (delta, set = false, fn = 'adjust_coins') => {
    setBusy(true)
    setErr('')
    const { error } = await supabase.rpc(fn, { p_char: char.id, p_amount: delta, p_set: set })
    setBusy(false)
    if (error) return setErr(error.message)
    await reload()
  }

  return (
    <div className="panel coinbar">
      <div className="row wrap">
        <CoinBadge coins={char.coins} />
        {(master || char.event_coins > 0) && <EventBadge n={char.event_coins} />}
      </div>
      {master && (
        <div className="row wrap coin-actions">
          <CoinInput value={amt} onChange={setAmt} label="Quantidade" />
          <button type="button" className="btn small" disabled={busy || !n} onClick={() => run(-n)}>− Tirar</button>
          <button type="button" className="btn small primary" disabled={busy || !n} onClick={() => run(n)}>+ Dar</button>
          <button type="button" className="btn small" disabled={busy} onClick={() => run(n, true)}>Definir saldo</button>
        </div>
      )}
      {master && (
        <div className="row wrap coin-actions">
          <label className="inline"><CoinIcon id="virada" /> <input type="number" min="0" inputMode="numeric" value={ev} onChange={(e) => setEv(e.target.value)} style={{ width: 90 }} aria-label="Quantidade de Moedas da Virada" /></label>
          <button type="button" className="btn small" disabled={busy || !evN} onClick={() => run(-evN, false, 'adjust_event_coins')}>− Tirar</button>
          <button type="button" className="btn small primary" disabled={busy || !evN} onClick={() => run(evN, false, 'adjust_event_coins')}>+ Dar</button>
          <button type="button" className="btn small" disabled={busy} onClick={() => run(evN, true, 'adjust_event_coins')}>Definir saldo</button>
        </div>
      )}
      <details className="coin-table">
        <summary>Tabela de moedas</summary>
        <table>
          <thead><tr><th>Moeda</th><th>Equivale a</th><th>Em Bronze</th></tr></thead>
          <tbody>
            {[...COINS].reverse().map((c, i, arr) => (
              <tr key={c.id}>
                <td><CoinIcon id={c.id} /> {c.name}</td>
                <td>{i === 0 ? '—' : `${(c.value / arr[i - 1].value).toLocaleString('pt-BR')} ${arr[i - 1].name}`}</td>
                <td>{c.value.toLocaleString('pt-BR')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      {err && <p className="notice">{err}</p>}
    </div>
  )
}
