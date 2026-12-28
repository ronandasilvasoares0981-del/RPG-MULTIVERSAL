// Sistema de barras (Vida, Sanidade, Magicula, Barreira) — mesma lógica do RPG de espaço.
import { EFFECT_CATALOG, iconKey } from './fxcatalog'
import { ATTRS } from './lib'

export const BARS = [
  { key: 'vida', label: 'Vida', img: 'sangue', tone: 'blood' },
  { key: 'sanidade', label: 'Sanidade', img: 'insanidade', tone: 'madness' },
  { key: 'stamina', label: 'Magicula', img: 'resistencia', tone: 'res' },
  // opcional: máximo 0 = o personagem não tem barreira agora
  { key: 'barreira', label: 'Barreira', icon: '/Bar/barreira.webp', tone: 'barrier', optional: true }
]
const isOptional = (key) => !!BARS.find((b) => b.key === key)?.optional
/** Barra guardada na ficha, com os valores padrão de quem ainda não tem (100; barreira 0). */
export const barOf = (bars, key) => ({
  cur: Number(bars?.[key]?.cur) || 0, max: Number(bars?.[key]?.max) || (isOptional(key) ? 0 : 100),
  // barreira: party = limite recebido da party (o banco calcula); share = dá o próprio limite para a party
  ...(isOptional(key) && Number(bars?.[key]?.party) > 0 ? { party: Number(bars[key].party) } : {}),
  ...(isOptional(key) && bars?.[key]?.share ? { share: true } : {})
})
/** Barras que aparecem fora do Sistema: a Barreira só quando existe. */
export const shownBars = (ebars) => BARS.filter((b) => !b.optional || ebars[b.key]?.max > 0)
export const BAR_MIN = -999999
export const STEPS = [-10, -5, -1, 1, 5, 10]
const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
const fold = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const typ = (e) => e?.kind || e?.type

// ---------- efeitos que alteram o máximo das barras ou dão bônus nos substatus ----------
export const MOD_TARGETS = BARS.map((b) => ({ key: b.key, label: b.label }))
export const ATTR_TARGETS = ATTRS.map((a) => ({ key: a.key, label: a.label }))
const TARGET_KEYS = MOD_TARGETS.map((t) => t.key)
const ATTR_KEYS = ATTR_TARGETS.map((t) => t.key)
export const isAttrTarget = (k) => ATTR_KEYS.includes(k)
export const targetLabel = (k) => [...MOD_TARGETS, ...ATTR_TARGETS].find((t) => t.key === k)?.label || k
// substatus só recebem pontos (bônus fixo); barras aceitam % ou pontos
export const effectMods = (e) =>
  (Array.isArray(e?.mods) ? e.mods : [])
    .map((m) => ({ target: m?.target, kind: isAttrTarget(m?.target) || m?.kind === 'flat' ? 'flat' : 'pct', value: Number(m?.value) || 0 }))
    .filter((m) => (TARGET_KEYS.includes(m.target) || isAttrTarget(m.target)) && m.value !== 0)
export const fmtMod = (m) =>
  isAttrTarget(m.target)
    ? `${m.value > 0 ? '+' : '−'}${Math.abs(m.value)} ${targetLabel(m.target)}`
    : `${m.value > 0 ? '+' : '−'}${Math.abs(m.value)}${m.kind === 'flat' ? ' pts' : '%'} ${targetLabel(m.target)}`
export const modLabel = (e) => effectMods(e).map(fmtMod).join(', ')

/** Bônus ativo por substatus, vindo dos estados: { forca: 2, ... } (só o mestre cria/remove estados). */
export const attrBonus = (effects) => {
  const out = {}
  ;(effects || []).forEach((e) =>
    effectMods(e).forEach((m) => { if (isAttrTarget(m.target)) out[m.target] = (out[m.target] || 0) + m.value })
  )
  return out
}
/** Substatus base + bônus (usado nas rolagens). */
export const effectiveAttrs = (attrs, effects) => {
  const b = attrBonus(effects)
  const out = { ...(attrs || {}) }
  Object.keys(b).forEach((k) => { out[k] = (Number(out[k]) || 0) + b[k] })
  return out
}

const applyMods = (base, effects, target) => {
  let pct = 0
  let flat = 0
  ;(effects || []).forEach((e) =>
    effectMods(e).forEach((m) => {
      if (m.target !== target) return
      if (m.kind === 'flat') flat += m.value
      else pct += m.value
    })
  )
  return Math.round(base * (1 + pct / 100) + flat)
}

/** Barras com o máximo já alterado pelos efeitos (o mestre edita o valor base). */
export const effectiveBars = (bars, effects) => {
  const out = {}
  BARS.forEach((b) => {
    const lo = b.optional ? 0 : 1
    const bar = bars?.[b.key] || { cur: 0, max: lo }
    const max = Math.max(lo, applyMods(Number(bar.max) || lo, effects, b.key), b.optional ? Number(bar.party) || 0 : 0)
    out[b.key] = { ...bar, cur: Math.min(b.optional ? Math.max(0, Number(bar.cur) || 0) : bar.cur, max), max }
  })
  return out
}

export const pctSigned = (cur, max) => (max > 0 ? Math.min(100, Math.round((cur / max) * 100)) || 0 : 0)
export const adjustBar = (bar, delta, cap = bar.max) => ({ ...bar, cur: clamp((Number(bar.cur) || 0) + delta, BAR_MIN, cap) })
/** Máximo real de uma barra (base + estados). */
export const barCap = (key, bar, effects) => effectiveBars({ [key]: bar }, effects)[key].max
/** Barreira: nunca fica negativa nem passa do limite. Só quem não tem limite (máximo 0) ganha um com o que receber. */
export const setBarrier = (bar, cur, effects) => {
  const want = Math.max(0, Math.round(cur) || 0)
  const max = Number(bar.max) || Math.max(0, want - barCap('barreira', bar, effects))
  return { ...bar, cur: Math.min(want, barCap('barreira', { ...bar, max }, effects)), max }
}
export const setBarMax = (bar, max) => {
  const m = Math.max(0, Math.floor(max) || 0)
  return { ...bar, cur: Math.min(Number(bar.cur) || 0, m), max: m }
}

// ---------- estados visuais especiais (imagens 9 em diante) ----------
export const BAR_SPECIALS = {
  vida: { a: 'Sangramento', b: 'Veneno necrosante', c: 'Veneno', d: 'Vulnerável', e: 'Infecção', f: 'Queimadura', g: 'Hemorragia', h: 'Derretimento', i: 'Sangue quente' },
  sanidade: { a: 'Colapso', b: 'Insanidade', c: 'Desespero', d: 'Terror', e: 'Ganho de insanidade', f: 'Alucinação' },
  stamina: { a: 'Cansaço', b: 'Exaustão', c: 'Sobrecarga', d: 'Fadiga', e: 'Fraqueza', f: 'Paralisia', g: 'Lentidão', h: 'Atordoado', i: 'Sono', j: 'Calor extremo', k: 'Cegueira' }
}
const SPECIAL_INDEX = Object.fromEntries([...'abcdefghijk'].map((l, i) => [l, 9 + i]))

const DEBUFF_RULES = [
  [/necro|putref|apodrec/, { vida: 'b' }],
  [/envenen|veneno|toxic|intoxic/, { vida: 'c' }],
  [/infec/, { vida: 'e' }],
  [/vulneravel|vulnerabilidade/, { vida: 'd' }],
  [/sangr|ferid/, { vida: 'a' }],
  [/hemorrag/, { vida: 'g' }],
  [/queima|\bchamas?\b|flame|incend|fogo/, { vida: 'f' }],
  [/derret/, { vida: 'h' }],
  [/sangue quente|febre/, { vida: 'i' }],
  [/colapso/, { sanidade: 'a' }],
  [/panico|loucur|trauma/, { sanidade: 'b' }],
  [/desesper|pavor/, { sanidade: 'c' }],
  [/terror/, { sanidade: 'd' }],
  [/insanidade/, { sanidade: 'e' }],
  [/alucin|paranoi/, { sanidade: 'f' }],
  [/cansa/, { stamina: 'a' }],
  [/exaust|esgot/, { stamina: 'b' }],
  [/sobrecarg/, { stamina: 'c' }],
  [/fadiga/, { stamina: 'd' }],
  [/fraquez/, { stamina: 'e' }],
  [/paralis/, { stamina: 'f' }],
  [/lentid|lento/, { stamina: 'g' }],
  [/atordo/, { stamina: 'h' }],
  [/\bsono\b|sonolen|dorm|zzz/, { stamina: 'i' }],
  [/calor|superaquec|hipertermia|insolac/, { stamina: 'j' }],
  [/cegueir|cerqueir|\bcego\b/, { stamina: 'k' }]
]
const SPECIAL_PRIORITY = {
  vida: ['b', 'h', 'c', 'g', 'e', 'f', 'i', 'a', 'd'],
  sanidade: ['b', 'd', 'c', 'a', 'e', 'f'],
  stamina: ['f', 'b', 'c', 'h', 'k', 'j', 'i', 'e', 'd', 'g', 'a']
}
const SPECIAL_SEVERITY = {
  vida: { a: 1, d: 1, f: 1, i: 1, c: 2, e: 2, g: 2, b: 3, h: 3 },
  sanidade: { f: 1, b: 2, e: 2, a: 3, c: 3, d: 3 },
  stamina: { a: 1, d: 1, g: 1, e: 2, h: 2, i: 2, j: 2, k: 2, b: 3, c: 3, f: 3 }
}
// BUFF mais forte que o debuff mantém a imagem normal (e mostra o ícone do buff)
const BUFF_RULES = [
  [/regeneracao de sangue menor/, { vida: 1 }],
  [/regeneracao de sangue/, { vida: 2 }],
  [/aumento de sangue|buff de saude/, { vida: 2 }],
  [/regeneracao de resistencia/, { stamina: 2 }],
  [/aumento de resistencia|buff (de )?resistencia/, { stamina: 2 }],
  [/perda de insanidade|buff mental/, { sanidade: 2 }]
]

// o nome pode ter sido digitado livre; o ícone escolhido também conta
const nameOf = (e) => {
  const n = fold(e?.name)
  if (n) return n
  const slug = String(e?.icon || '').split('/')[1]
  return fold(EFFECT_CATALOG.find((c) => c[0] === slug)?.[1])
}

function barDuel(barKey, effects) {
  const found = new Set()
  let boost = 0
  let buff = null
  ;(effects || []).forEach((e) => {
    const n = nameOf(e)
    if (typ(e) === 'buff') {
      const r = BUFF_RULES.find(([re]) => re.test(n))
      if (r && r[1][barKey] && r[1][barKey] > boost) { boost = r[1][barKey]; buff = e }
      return
    }
    if (typ(e) !== 'debuff') return
    DEBUFF_RULES.forEach(([re, map]) => { if (map[barKey] && re.test(n)) found.add(map[barKey]) })
  })
  const sev = SPECIAL_SEVERITY[barKey] || {}
  const special = (SPECIAL_PRIORITY[barKey] || []).find((st) => found.has(st) && (sev[st] || 1) >= boost) || ''
  return { special, buff: !special && buff ? buff : null }
}
export const barSpecial = (barKey, effects) => barDuel(barKey, effects).special
export const barBuffWinner = (barKey, effects) => {
  const { buff } = barDuel(barKey, effects)
  if (!buff) return null
  const icon = buff.icon && buff.icon.includes('/') ? buff.icon : iconKey(buff.name)
  return icon ? { name: buff.name, icon } : null
}

// Desespero/Terror/Pavor: o player só vê "??%" (o mestre vê tudo)
export const FEAR_RE = /desesper|terror|pavor/
export const barHidden = (effects) => (effects || []).some((e) => typ(e) === 'debuff' && FEAR_RE.test(nameOf(e)))

/** Imagem 0..8 por faixa (100, 90, 75, 50, 25, 10, 5, 1, 0) ou especial 9+ por debuff. Valor acima de 0 nunca mostra "vazio". */
export function barImageIndex(bar, special = '') {
  if (SPECIAL_INDEX[special]) return SPECIAL_INDEX[special]
  if (!(bar.cur > 0) || !(bar.max > 0)) return 8
  const r = (bar.cur / bar.max) * 100
  if (r >= 100) return 0
  if (r >= 90) return 1
  if (r >= 75) return 2
  if (r >= 50) return 3
  if (r >= 25) return 4
  if (r >= 10) return 5
  if (r >= 5) return 6
  return 7
}
