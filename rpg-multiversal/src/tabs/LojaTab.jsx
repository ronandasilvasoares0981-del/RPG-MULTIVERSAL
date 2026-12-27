import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import CoinBar, { CoinBadge, EventBadge } from '../CoinBar'
import { Empty, Section } from '../ui'
import { fmtQty } from '../lib'
import { skillKindLabel } from '../tarot'
import { priceText } from '../coins'
import CartasTab from './CartasTab'

export function ShopItem({ it, coins, canBuy, busy, onBuy }) {
  const event = it.currency === 'virada'
  const [qty, setQty] = useState(1)
  const left = it.stock == null ? null : Math.max(0, it.stock - Number(it.sold))
  const mineLeft = it.max_per_player == null ? null : Math.max(0, it.max_per_player - Number(it.mine))
  const max = Math.min(left ?? 99, mineLeft ?? 99, it.kind === 'habilidade' ? 1 : 99)
  const q = Math.max(1, Math.min(max || 1, Math.floor(Number(qty)) || 1))
  const total = it.price * q
  const pl = it.payload || {}
  const out = max === 0
  const poor = coins < total
  const why = out ? (left === 0 ? 'Esgotado' : 'Limite atingido') : poor ? (event ? 'Moedas da Virada insuficientes' : 'Moedas insuficientes') : ''
  return (
    <li className="shop-item">
      <div className="shop-art" style={it.image ? { backgroundImage: `url(${it.image})` } : undefined} aria-hidden="true">{!it.image && <span>{it.kind === 'habilidade' ? '✦' : '🎒'}</span>}</div>
      <div className="shop-body">
        <strong>{it.name}</strong>
        <div className="shop-tags">
          <span className="chip">{it.kind === 'habilidade' ? `${skillKindLabel(pl.skill)} · Rank ${pl.rank || 'F'}` : `Item${pl.qty > 1 ? ` ×${fmtQty(pl.qty)}` : ''}`}</span>
          {it.category && <span className="chip">{it.category}</span>}
          {left != null && <span className="chip">Restam {left}</span>}
          {it.max_per_player != null && <span className="chip">Seu limite: {Number(it.mine)}/{it.max_per_player}</span>}
        </div>
        {it.description && <p className="muted small pre">{it.description}</p>}
        {it.kind === 'habilidade' && (pl.cost || pl.damage || pl.range) && (
          <p className="small muted">{[pl.cost && `Custo ${pl.cost}`, pl.damage && `Dano ${pl.damage}`, pl.range && `Alcance ${pl.range}`].filter(Boolean).join(' · ')}</p>
        )}
        <div className="row wrap shop-buy">
          {event ? <EventBadge n={it.price} /> : <CoinBadge coins={it.price} />}
          {it.kind !== 'habilidade' && max > 1 && (
            <input type="number" min="1" max={max} value={q} onChange={(e) => setQty(e.target.value)} style={{ width: 70 }} aria-label={`Quantidade de ${it.name}`} />
          )}
          <button type="button" className="btn primary small" disabled={!canBuy || busy || !!why} onClick={() => onBuy(it, q)}>
            {busy ? 'Comprando…' : `Comprar${q > 1 ? ` (${total})` : ''}`}
          </button>
          {why && <small className="muted">{why}</small>}
        </div>
      </div>
    </li>
  )
}

export default function LojaTab({ ctx }) {
  const { char, canEdit, reload, shopSub, setShopSub } = ctx
  const view = shopSub === 'cartas' ? 'cartas' : 'loja'
  const [items, setItems] = useState(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busyId, setBusyId] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('shop_overview', { p_char: char.id })
    if (error) setErr(error.message)
    else setItems(data || [])
  }, [char.id])
  useEffect(() => { load() }, [load, char.coins, char.event_coins])

  const buy = async (it, qty) => {
    setBusyId(it.id)
    setErr('')
    setMsg('')
    const { data, error } = await supabase.rpc('buy_item', { p_char: char.id, p_item: it.id, p_qty: qty })
    setBusyId(null)
    if (error) return setErr(error.message)
    setMsg(`Comprado: ${it.name}${qty > 1 ? ` ×${qty}` : ''} (−${priceText(data.paid, data.currency)}).`)
    await reload()
    await load()
  }

  return (
    <Section title="Loja">
      <div className="stack">
        <CoinBar ctx={ctx} />
        <div className="row seg" role="group" aria-label="Loja e cartas">
          {[['loja', 'Loja'], ['cartas', 'Cartas']].map(([k, l]) => (
            <button key={k} type="button" className={'btn small' + (view === k ? ' primary' : '')} onClick={() => setShopSub(k)}>{l}</button>
          ))}
        </div>
        {view === 'cartas' ? <CartasTab ctx={ctx} /> : (
          <>
            {err && <p className="notice">{err}</p>}
            {msg && <p className="notice good" role="status">{msg}</p>}
            {items === null ? <p className="muted">Carregando…</p> : items.length === 0 ? <Empty>Nada à venda por enquanto. O mestre cadastra os itens no Painel do Mestre.</Empty> : (
              [['virada', 'Loja da Virada'], ['normal', 'Loja do reino']].map(([cur, title]) => {
                const part = items.filter((it) => (it.currency || 'normal') === cur)
                if (!part.length) return null
                return (
                  <div key={cur} className="stack tight">
                    {part.length < items.length || cur === 'virada' ? <div className="row wrap"><h4 style={{ margin: 0 }}>{title}</h4>{cur === 'virada' && <EventBadge n={char.event_coins} />}</div> : null}
                    <ul className="shop-list">
                      {part.map((it) => <ShopItem key={it.id} it={it} coins={(cur === 'virada' ? char.event_coins : char.coins) || 0} canBuy={canEdit} busy={busyId === it.id} onBuy={buy} />)}
                    </ul>
                  </div>
                )
              })
            )}
          </>
        )}
      </div>
    </Section>
  )
}
