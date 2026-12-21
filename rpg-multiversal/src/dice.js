// Rolagem de dados: 1d20+Força+2, 2d6+1d4, 2d20kh1 (vantagem), 2d20kl1 (desvantagem).
import { ATTRS } from './lib'

export const MAX_DICE = 100
export const MAX_SIDES = 1000

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

const ATTR_BY_KEY = Object.fromEntries(ATTRS.map((a) => [a.key, a.label]))

export function tokenize(expr) {
  const s = String(expr ?? '').replace(/\s+/g, '')
  if (!s) throw new Error('Digite uma expressão, ex.: 1d20+Força')
  const re = /([+-]?)([^+-]+)/g
  const terms = []
  let m
  let consumed = 0
  while ((m = re.exec(s)) !== null) {
    consumed += m[0].length
    terms.push({ sign: m[1] === '-' ? -1 : 1, raw: m[2] })
  }
  if (consumed !== s.length || !terms.length) throw new Error('Expressão inválida')
  return terms
}

const DICE_RE = /^(\d*)d(\d+)(?:(kh|kl)(\d*))?$/i

export function parseTerm(term, attrs = {}) {
  const raw = term.raw
  const d = DICE_RE.exec(raw)
  if (d) {
    const count = d[1] === '' ? 1 : parseInt(d[1], 10)
    const sides = parseInt(d[2], 10)
    if (count < 1 || count > MAX_DICE) throw new Error(`Use de 1 a ${MAX_DICE} dados`)
    if (sides < 2 || sides > MAX_SIDES) throw new Error(`Os dados vão de d2 a d${MAX_SIDES}`)
    let keep = null
    if (d[3]) {
      const n = d[4] === '' || d[4] === undefined ? 1 : parseInt(d[4], 10)
      if (n < 1 || n > count) throw new Error('Quantidade mantida inválida (kh/kl)')
      keep = { mode: d[3].toLowerCase(), n }
    }
    return { type: 'dice', sign: term.sign, count, sides, keep, label: raw.toLowerCase() }
  }
  if (/^\d+$/.test(raw)) return { type: 'num', sign: term.sign, value: parseInt(raw, 10), label: raw }
  const key = norm(raw)
  if (key in ATTR_BY_KEY) {
    const v = Number(attrs[key] ?? 0)
    return { type: 'attr', sign: term.sign, key, value: Number.isFinite(v) ? v : 0, label: ATTR_BY_KEY[key] }
  }
  throw new Error(`Não entendi "${raw}"`)
}

export const rollDie = (sides, rng = Math.random) => 1 + Math.floor(rng() * sides)

/** { expression, total, parts:[{label,sign,rolls,kept,subtotal,kind}], crit: 'crit'|'fail'|null } */
export function roll(expr, attrs = {}, rng = Math.random) {
  const terms = tokenize(expr).map((t) => parseTerm(t, attrs))
  let total = 0
  let crit = null
  let critSet = false
  const parts = terms.map((t) => {
    if (t.type === 'num' || t.type === 'attr') {
      total += t.sign * t.value
      return { label: t.label, sign: t.sign, rolls: [], kept: [], subtotal: t.value, kind: t.type }
    }
    const rolls = Array.from({ length: t.count }, () => rollDie(t.sides, rng))
    let kept = rolls.slice()
    if (t.keep) kept = rolls.slice().sort((a, b) => (t.keep.mode === 'kh' ? b - a : a - b)).slice(0, t.keep.n)
    const subtotal = kept.reduce((a, b) => a + b, 0)
    total += t.sign * subtotal
    if (!critSet && t.sides === 20 && kept.length === 1 && t.sign === 1) {
      critSet = true
      if (kept[0] === 20) crit = 'crit'
      else if (kept[0] === 1) crit = 'fail'
    }
    return { label: t.label, sign: t.sign, rolls, kept, subtotal, kind: 'dice' }
  })
  return { expression: String(expr).trim(), total, parts, crit }
}

export function formatRoll(r, hideAttr = false) {
  const body = r.parts
    .map((p, i) => {
      const sign = p.sign < 0 ? '- ' : i === 0 ? '' : '+ '
      if (p.kind === 'dice') {
        const dropped = p.kept.length !== p.rolls.length ? ` → ${p.kept.join(', ')}` : ''
        return `${sign}${p.label} [${p.rolls.join(', ')}${dropped}]`
      }
      return `${sign}${p.label}${p.kind === 'attr' && !hideAttr ? ` (${p.subtotal})` : ''}`
    })
    .join(' ')
  return `${body} = ${r.total}`
}

export const QUICK_DICE = [4, 6, 8, 10, 12, 20, 100]
export const quickExpr = (sides) => `1d${sides}`
export const attrExpr = (key) => `1d20+${ATTR_BY_KEY[key] ?? key}`
