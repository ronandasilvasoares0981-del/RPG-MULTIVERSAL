// Cartas de aposta: raridades, tipos de recompensa e helpers de exibição (o sorteio de verdade é feito no servidor).
import { RANKS, fmtQty } from './lib'
import { coinsText } from './coins'
import { isAttrTarget, modLabel } from './bars'

export const RARITIES = [
  { id: 'comum', label: 'Comum', weight: 60 },
  { id: 'incomum', label: 'Incomum', weight: 25 },
  { id: 'raro', label: 'Raro', weight: 10 },
  { id: 'epico', label: 'Épico', weight: 4 },
  { id: 'lendario', label: 'Lendário', weight: 1 },
  { id: 'mitico', label: 'Mítico', weight: 0.5 },
  { id: 'secreto', label: 'Secreto', weight: 0.25 },
  { id: 'divino', label: 'Divino', weight: 0.1 }
]
export const HIGH_RARITIES = ['epico', 'lendario', 'mitico', 'secreto', 'divino']
export const rarityInfo = (id) => RARITIES.find((r) => r.id === id) || RARITIES[0]
export const defaultWeight = (id) => rarityInfo(id).weight
export const rarityRank = (id) => RARITIES.findIndex((r) => r.id === id)

export const REWARD_KINDS = [
  { id: 'nada', label: 'Nada (azar)' },
  { id: 'item', label: 'Item' },
  { id: 'moedas', label: 'Moedas' },
  { id: 'buff', label: 'Estado (BUFF/DEBUFF)' },
  { id: 'habilidade', label: 'Skill nova (magia, passiva ou estilo)' },
  { id: 'evolucao', label: 'Evolução de skill' },
  { id: 'combo', label: 'Combinação (várias juntas)' }
]
export const PART_KINDS = REWARD_KINDS.filter((k) => !['nada', 'combo'].includes(k.id))
export const MAX_PARTS = 12
export const kindLabel = (id) => REWARD_KINDS.find((k) => k.id === id)?.label || id
export const SKILL_KINDS = [['magias', 'Magia'], ['passivas', 'Passiva'], ['estilos', 'Estilo de luta']]
export const skillKindLabel = (k) => SKILL_KINDS.find((x) => x[0] === k)?.[1] || 'Magia'

export const MAX_SPINS = 10
export const clampSpins = (n) => Math.max(1, Math.min(MAX_SPINS, Math.floor(Number(n)) || 1))

const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
export function roman(n) {
  let x = Math.floor(Number(n)) || 0
  if (x <= 0) return '0'
  let out = ''
  for (const [v, s] of ROMAN) while (x >= v) { out += s; x -= v }
  return out
}

export function chances(rewards) {
  const total = rewards.reduce((a, r) => a + (Number(r.weight) > 0 ? Number(r.weight) : 0), 0)
  return rewards.map((r) => ({ id: r.id, pct: total > 0 ? ((Number(r.weight) > 0 ? Number(r.weight) : 0) / total) * 100 : 0 }))
}

/** Limpa o payload de um tipo antes de salvar. */
export function cleanPayload(kind, payload) {
  const pl = { ...(payload || {}) }
  if (pl.qty !== undefined) pl.qty = Math.max(1, Math.floor(Number(pl.qty)) || 1)
  if (kind === 'buff') {
    pl.type = pl.type === 'debuff' ? 'debuff' : 'buff'
    pl.mods = (pl.mods || [])
      .map((m) => (isAttrTarget(m.target)
        ? { target: m.target, kind: 'flat', value: Math.trunc(Number(m.value)) || 0 }
        : { target: m.target, kind: m.kind === 'flat' ? 'flat' : 'pct', value: Number(m.value) || 0 }))
      .filter((m) => m.target && m.value !== 0)
  }
  if (kind === 'moedas') pl.coins = Math.max(1, Math.floor(Number(pl.coins)) || 1)
  if (kind === 'habilidade') {
    pl.skill = ['magias', 'passivas', 'estilos'].includes(pl.skill) ? pl.skill : 'magias'
    pl.rank = RANKS.includes(pl.rank) ? pl.rank : 'F'
  }
  if (kind === 'evolucao') {
    pl.from = RANKS.includes(pl.from) ? pl.from : 'F'
    pl.to = RANKS.includes(pl.to) ? pl.to : 'E'
  }
  if (kind === 'combo') {
    pl.parts = (pl.parts || [])
      .slice(0, MAX_PARTS)
      .filter((x) => PART_KINDS.some((k) => k.id === x.kind))
      .map((x) => ({ kind: x.kind, name: String(x.name || '').trim(), description: String(x.description || '').trim(), payload: cleanPayload(x.kind, x.payload) }))
  }
  return pl
}

export function rewardSummary(r) {
  if (r.kind !== 'combo') return kindLabel(r.kind).replace(/ \(.*\)/, '')
  const parts = r.payload?.parts || []
  return parts.length ? parts.map((x) => (PART_KINDS.find((k) => k.id === x.kind)?.label || x.kind).replace(/ \(.*\)/, '')).join(' + ') : 'Combinação vazia'
}

/** Detalhe curto de uma recompensa aplicada (para o resultado) */
export function partDetail(kind, pl = {}) {
  if (kind === 'evolucao') return `Rank ${pl.from || 'F'} → ${pl.to || 'E'}`
  if (kind === 'item') return `×${fmtQty(pl.qty || 1)}`
  if (kind === 'moedas') return `+${coinsText(pl.coins || 0)}`
  if (kind === 'habilidade') return `${skillKindLabel(pl.skill)} · Rank ${pl.rank || 'F'}`
  if (kind === 'buff') return [pl.type === 'debuff' ? 'DEBUFF' : 'BUFF', modLabel({ mods: pl.mods })].filter(Boolean).join(' · ')
  return ''
}

export const fmtChance = (n) => `${String(Math.round((Number(n) || 0) * 100) / 100).replace('.', ',')}%`

export const HIDDEN_ODDS = ['secreto', 'divino']
export function oddsRows(odds) {
  const rows = (odds || []).filter((o) => !HIDDEN_ODDS.includes(o.rarity)).map((o) => ({ rarity: o.rarity, chance: o.chance }))
  const hidden = HIDDEN_ODDS.map((rarity) => ({ rarity, chance: null }))
  const nada = rows.filter((r) => r.rarity === 'nada')
  return [...rows.filter((r) => r.rarity !== 'nada'), ...hidden, ...nada]
}

export function noteText(n) {
  const nm = n?.name ? `“${n.name}”` : ''
  if (n?.type === 'skill_dup') return `Você já tinha a skill ${nm}: ela não foi adicionada de novo.`
  if (n?.type === 'buff_refused') return `O estado ${nm} não contou: você já tem um de raridade igual ou maior vindo desta carta.`
  if (n?.type === 'buff_replaced') return `O estado ${nm} substituiu um de raridade menor vindo desta carta.`
  return ''
}
export const guaranteedText = (g) => (g === 'mitico' ? 'Garantia de Mítico ativada!' : g === 'lendario' ? 'Garantia de Lendário ativada!' : g === 'epico' ? 'Garantia do giro de 10: Épico ou melhor!' : '')
export const rewardScore = (r) => (r?.kind === 'nada' ? -1 : Math.max(0, rarityRank(r?.rarity)))
export const revealOrder = (list) => [...(list || [])].sort((a, b) => rewardScore(a) - rewardScore(b))
export const allNotes = (list) => [...new Set((list || []).flatMap((r) => (r.notes || []).map(noteText)).filter(Boolean))]
