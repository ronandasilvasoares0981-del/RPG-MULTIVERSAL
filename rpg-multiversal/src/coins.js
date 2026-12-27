// Moedas do mundo. O saldo é guardado num número só, em BRONZE.
export const COINS = [
  { id: 'estelar', name: 'Ouro Estelar', value: 10_000_000_000 },
  { id: 'platina', name: 'Platina', value: 10_000_000 },
  { id: 'ouro', name: 'Ouro', value: 10_000 },
  { id: 'prata', name: 'Prata', value: 100 },
  { id: 'bronze', name: 'Bronze', value: 1 }
]
// moeda de evento: saldo separado (event_coins), não converte para Bronze
export const eventText = (n) => { const v = Math.max(0, Math.floor(Number(n) || 0)); return `${v.toLocaleString('pt-BR')} ${v === 1 ? 'Moeda' : 'Moedas'} da Virada` }
export const priceText = (n, currency) => (currency === 'virada' ? eventText(n) : coinsText(n))
export const coinById = (id) => COINS.find((c) => c.id === id) || COINS[COINS.length - 1]

/** 1234567 -> [{coin: Platina?..}] só com as moedas que aparecem. */
export function splitCoins(n) {
  let v = Math.max(0, Math.floor(Number(n) || 0))
  const out = []
  for (const c of COINS) {
    const q = Math.floor(v / c.value)
    if (q > 0) { out.push({ coin: c, qty: q }); v -= q * c.value }
  }
  return out
}
const fmt = (n) => n.toLocaleString('pt-BR')
export const coinsText = (n) => {
  const parts = splitCoins(n)
  return parts.length ? parts.map((p) => `${fmt(p.qty)} ${p.coin.name}`).join(' · ') : '0 Bronze'
}
/** Maior moeda que divide o valor exatamente (para mostrar um preço num campo só). */
export function bestUnit(n) {
  const v = Math.floor(Number(n) || 0)
  if (v <= 0) return COINS.find((c) => c.id === 'ouro')
  return COINS.find((c) => v % c.value === 0) || COINS[COINS.length - 1]
}
