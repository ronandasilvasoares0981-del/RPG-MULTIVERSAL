// Bosses que se ajustam ao grupo. Diferente dos monstros (src/monsters.js), a ficha não precisa de receita:
// o original fica guardado em master_data.adapt_base e tudo sai dele, então dá para adaptar de novo ou voltar.
//   a Vida é o maior ataque do grupo vezes o número de ataques da dificuldade (4, 6 ou 9), e nunca menos que alguns turnos do grupo inteiro;
//   os outros números de Vida (barreira, cura, dano no preparo) crescem na mesma proporção; o limite por golpe deixa passar o maior ataque;
//   o XP segue o nível do boss e o número de ataques;
//   números de dano seguem a Vida de cada player;
//   status seguem os do grupo, para os testes continuarem difíceis;
//   a força de cada player é lida da ficha (src/power.js): dados, custos, Magículas, passivas e defesas;
//   a força do golpe é achada simulando a luta até a chance de vitória bater com a dificuldade do boss.
import { charName, xpForLevel } from './lib'
import { dice, nice } from './monsters'
import { groupStatus } from './power'

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const fmt = (n) => Math.round(n).toLocaleString('pt-BR')
const toN = (s) => num(String(s).replace(/\./g, ''))
const HEAD = /(\d+) FASES DE ([\d.]+) DE VIDA/

const LIMIT = /(Um player sozinho tira no máximo )([\d.]+)( de Vida por rodada)/
/** Quanto de Vida um player sozinho pode tirar por rodada, lido das regras escritas na ficha. 0 = sem limite. */
export const lifeLimit = (c) => toN(LIMIT.exec(String(c?.data?.story || ''))?.[2] || 0)
/** Quanto do dano entra. A Barreira não tem limite; o que passa dela para na conta do player na rodada. */
export function limitHit({ limit, used = 0, shield = 0, amount, pierce = false }) {
  const onShield = pierce ? 0 : Math.min(Math.max(0, shield), amount)
  const vida = limit > 0 ? Math.min(amount - onShield, Math.max(0, limit - used)) : amount - onShield
  return { onShield, vida, lost: amount - onShield - vida }
}
/** Vida que cada player já tirou deste boss na rodada, guardada na entrada do combate. */
export const hitsIn = (entry, round) => (entry?.hits?.round === round ? entry.hits.by || {} : {})
export const addHit = (st, id, round, who, vida) => ({ ...st, entries: st.entries.map((e) => (e.character_id === id ? { ...e, hits: { round, by: { ...hitsIn(e, round), [who]: Math.max(0, (hitsIn(e, round)[who] || 0) + vida) } } } : e)) })
/** Adaptar de novo refaz o texto a partir do original: o limite que estava na ficha continua, com o mesmo número. */
const keepLimit = (c, story) => {
  const n = lifeLimit(c)
  if (!n) return story
  if (LIMIT.test(story)) return story.replace(LIMIT, (_, a, x, b) => a + fmt(n) + b)
  const line = `• Um player sozinho tira no máximo ${fmt(n)} de Vida por rodada, somando tudo. O que passar disso é perdido.`
  return /REGRAS D[OAE][^\n]*\n/.test(story) ? story.replace(/REGRAS D[OAE][^\n]*\n/, (x) => `${x}${line}\n`) : `${story.trimEnd()}\n\n${line}`
}

/** Ficha como era antes de adaptar. */
export const originalOf = (c) => {
  const b = c?.master_data?.adapt_base
  return b ? { ...c, data: { ...c.data, ...b.data }, master_data: { ...c.master_data, level: b.level, class_level: b.class_level }, bars: b.bars, skills: b.skills } : c
}
export const isBossAdaptive = (c) => c?.master_data?.npc_type === 'boss' && (!!c.master_data.adapt_base || HEAD.test(String(c?.data?.story || '')))
export const isAdaptedBoss = (c) => !!c?.master_data?.adapt_base

const baseChance = (story) => {
  const t = (/Dificuldade:([^\n]*)/i.exec(story)?.[1] || '').toLowerCase()
  if (/lenda/.test(t)) return 0.15
  if (/quase imposs|a mais alta/.test(t)) return 0.25
  if (/muito dif/.test(t)) return 0.4
  if (/f[áa]cil para m[ée]dia/.test(t)) return 0.85
  if (/f[áa]cil/.test(t)) return 0.9
  if (/dif[íi]cil/.test(t)) return 0.6
  return 0.75
}
const target = (p, diff) => (diff === 'facil' ? 1 - (1 - p) * 0.4 : diff === 'dificil' ? p * 0.6 : p)

const N = '\\d+(?:\\.\\d{3})*'
const DICE = new RegExp(`(\\d+)d(${N})(?:\\+(${N})(?![\\dd]))?|(${N})\\+(\\d+)d(${N})`, 'g')
const avgOf = (m) => (m[1] ? num(m[1]) * (toN(m[2]) + 1) / 2 + toN(m[3] || 0) : toN(m[4]) + num(m[5]) * (toN(m[6]) + 1) / 2)
const maxDice = (t) => Math.max(0, ...[...String(t || '').matchAll(DICE)].map(avgOf))
// linhas cujos números acompanham o dano do grupo, não a Vida dos players
const DEF = /DEFESA PRONTA|CURA PRONTA|bloque|reduz|reduza|absorve|refaz a barreira|recuper/i
const isDefSkill = (s) => /DEFESA PRONTA|CURA PRONTA/.test(String(s.description || '')) || /^Cura|de barreira/i.test(String(s.damage || ''))

function anatomy(o) {
  const story = String(o.data?.story || '')
  const h = HEAD.exec(story)
  const phases = num(h?.[1]) || 1
  const phase = toN(h?.[2])
  const acts = [...story.matchAll(/^Fase \d[^\n]*\n(\d+) aç/gm)].map((m) => num(m[1]))
  const all = [...(o.skills?.magias || []), ...(o.skills?.estilos || [])]
  const hits = all.filter((s) => !isDefSkill(s)).map((s) => {
    const d = String(s.description || '')
    return { avg: maxDice(s.damage) || 0, ult: /gasta 1 turno inteiro preparando|durante o preparo/i.test(d), area: /por alvo|por inimigo/.test(String(s.damage)) }
  }).filter((x) => x.avg >= 100)
  const single = hits.filter((x) => !x.ult && !x.area).map((x) => x.avg).sort((a, b) => a - b)
  const area = hits.filter((x) => !x.ult && x.area).map((x) => x.avg).sort((a, b) => a - b)
  const main = single[Math.floor(single.length / 2)] || Math.max(1, ...hits.map((x) => x.avg))
  const ult = Math.max(0, ...hits.filter((x) => x.ult).map((x) => x.avg))
  return {
    story, phases, phase, total: phase * phases, main, hearts: hits.length === 0,
    acts: Array.from({ length: phases }, (_, i) => acts[i] || acts[acts.length - 1] || 2),
    area: area.length ? Math.min(CAP, area[Math.floor(area.length / 2)] / main) : 0, ult: Math.min(CAP, ult / main)
  }
}
// o golpe mais forte da ficha vale no máximo tantas vezes o golpe comum (os Primordiais passam de 30)
const CAP = 3.5
/** Quantos turnos a luta dura: mais fases, luta mais longa. No boss de Corações vale o ritmo com que ele foi feito. */
const turnsOf = (a) => (a.hearts ? a.total / 85000 : 5 + a.phases)
// daqui para cima quase todo player tem alguma passiva, cura ou item que segura a primeira queda
const SAVE_LEVEL = 15

/** Sorteio com semente: a mesma escolha dá sempre a mesma conta. */
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

/** Chance de o grupo vencer se o golpe comum tirar k da Vida de quem leva. */
export function winChance(a, fighters, k, each, runs = 400) {
  let wins = 0
  for (let n = 0; n < runs; n += 1) {
    const r = rng(n * 7919 + 17)
    const vida = fighters.map(() => 1)
    const saved = fighters.map((x) => x.level < SAVE_LEVEL)
    let ph = 0; let hp = each; let ult = 0; let done = false
    for (let t = 1; t <= 60 && !done; t += 1) {
      let hit = 0
      fighters.forEach((x, i) => { if (vida[i] > 0) hit += x.dano * (0.5 + r()) })
      hp -= hit
      if (hp <= 0) {
        ph += 1
        if (ph >= a.phases) { wins += 1; break }
        hp = each
        if (ph === a.phases - 1 && a.ult) ult = 1
      }
      const alive = () => vida.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0)
      if (ult === 2) { ult = 3; const half = r() < 0.5 ? 0.5 : 1; alive().forEach((i) => { vida[i] -= a.ult * k * half * (0.7 + 0.6 * r()) }) }
      else if (ult === 1) ult = 2
      else {
        for (let j = 0; j < a.acts[ph]; j += 1) {
          const l = alive()
          if (!l.length) break
          if (a.area && j === 0 && t % 3 === 0) l.sort(() => r() - 0.5).slice(0, 4).forEach((i) => { if (r() < 0.82) vida[i] -= a.area * k * (0.6 + 0.8 * r()) })
          else if (r() < 0.88) vida[l[Math.floor(r() * l.length)]] -= k * (0.6 + 0.8 * r())
        }
      }
      vida.forEach((v, i) => { if (v <= 0 && !saved[i]) { saved[i] = true; vida[i] = 0.35 } })
      if (!alive().length) done = true
      vida.forEach((v, i) => { if (v > 0) vida[i] = Math.min(1, v + 0.05) })
    }
  }
  return wins / runs
}

/** Quantos dos maiores ataques do grupo o boss aguenta em cada dificuldade. */
export const ATTACKS = { facil: 4, normal: 6, dificil: 9 }
const PACE = { facil: 0.8, normal: 1, dificil: 1.3 }

/** fighters: [{ name, level, dano, pico, vida, status }], de fighterOf. */
export function bossPlan(c, fighters, { diff = 'normal', who = '', attacks = 0 } = {}) {
  const o = originalOf(c)
  const a = anatomy(o)
  const sum = fighters.reduce((t, x) => t + x.dano, 0)
  const n = Math.max(1, Math.min(100, Math.round(num(attacks)) || ATTACKS[diff] || 6))
  const top = fighters.reduce((b, x) => ((x.pico || x.dano) > (b.pico || b.dano) ? x : b))
  const pico = top.pico || top.dano
  // com um número digitado, vale só ele. Boss com mais fases aguenta um pouco mais.
  const life = a.hearts ? sum * turnsOf(a) : num(attacks) > 0 ? pico * n : Math.max(pico * n * (1 + 0.08 * (a.phases - 2)), sum * turnsOf(a) * PACE[diff])
  const phase = nice(life / a.phases)
  const goal = target(baseChance(a.story), diff)
  let lo = 0.02; let hi = 1.6
  for (let i = 0; i < 9; i += 1) { const mid = (lo + hi) / 2; if (winChance(a, fighters, mid, phase) > goal) lo = mid; else hi = mid }
  const k = (lo + hi) / 2
  const avgLevel = fighters.reduce((t, x) => t + x.level, 0) / fighters.length
  const level = Math.max(1, Math.round(avgLevel + Math.min(80, Math.max(0, num(o.master_data?.level) - 30))))
  const xp = nice(xpForLevel(level) * 0.28 * n)
  return { a, level, xp, attacks: n, top: top.name, pico, status: groupStatus(fighters), diff, phase, phases: a.phases, total: phase * a.phases, fv: phase / a.phase, k, hearts: a.hearts, chance: a.hearts ? null : winChance(a, fighters, k, phase, 800), fighters, who: who || fighters.map((x) => x.name).join(', ') }
}

const lowMedian = (l) => { const s = [...l].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)] }
/** Dano médio original -> média para um player. */
const hurt = (p, avg, vida) => Math.min(CAP, avg / p.a.main) * p.k * vida

const list = (p, avg) => p.fighters.map((x) => ({ name: x.name, ...dice(hurt(p, avg, x.vida)) }))
/** Números de um golpe: um por player, e um só para o topo da ficha. */
export function hitOf(p, skill) {
  if (isDefSkill(skill) || p.hearts) return null
  const avg = maxDice(skill.damage)
  if (avg < 100) return null
  return { main: dice(hurt(p, avg, lowMedian(p.fighters.map((x) => x.vida)))), by: list(p, avg) }
}

/** Troca os números de um texto. forceDef = tudo acompanha a Vida do boss. main = média do golpe principal, que já tem a lista por player. */
export function rescale(text, p, forceDef = false, main = 0) {
  const mid = lowMedian(p.fighters.map((x) => x.vida))
  // quem aguenta muito mais que os outros ganha o próprio número no dano extra (queimadura, espinhos…)
  const big = p.fighters.filter((x) => x.vida > mid * 5)
  const extra = (avg, show) => (avg === main ? '' : big.map((x) => ` (${x.name}: ${show(hurt(p, avg, x.vida))})`).join(''))
  const vida = (n) => { const i = n / p.a.phase; return Number.isInteger(i) && i <= p.phases ? i * p.phase : nice(n * p.fv) }
  return String(text || '').split('\n').map((line) => {
    if (/XP|1d100\b(?!\+)|moedas/i.test(line) && !/\d\.\d{3}/.test(line.replace(/[\d.]+ de XP/g, ''))) return line
    const def = forceDef || (DEF.test(line) && !/metade do dano causado/.test(line) ? true : false)
    const slots = []
    const keep = (s) => { slots.push(s); return `\u0001${slots.length - 1}\u0002` }
    let out = line.replace(DICE, (...m) => {
      const g = m.slice(0, 7)
      const avg = avgOf(g)
      if (avg < 100) return keep(g[0])
      if (def || p.hearts) return keep(dice(avg * p.fv).roll)
      return keep(dice(hurt(p, avg, mid)).roll + extra(avg, (v) => dice(v).roll))
    })
    out = out.replace(/\d{1,3}(?:\.\d{3})+/g, (s, at) => {
      const after = out.slice(at + s.length); const before = out.slice(0, at)
      if (/^ (Mag[ií]cula|pontos|de Mag|de XP|vezes)|^ de Vida máxima/i.test(after)) return s
      const n = toN(s)
      const dano = !def && !p.hearts && (/(\+|some |soma |causa |causam |sofre |sofrem |no máximo )$/i.test(before) || /direto na Vida, até $/i.test(before) || /no dano, até $/i.test(before) || /^\d\. /.test(line))
      return keep(dano ? fmt(nice(hurt(p, n, mid))) + extra(n, (v) => fmt(nice(v))) : fmt(vida(n)))
    })
    return out.replace(/\u0001(\d+)\u0002/g, (_, i) => slots[i])
  }).join('\n')
}

function skillFor(p, s) {
  const h = hitOf(p, s)
  const d = String(s.description || '')
  if (!h) return isDefSkill(s) || !/\d{4,}|\d\.\d{3}/.test(d + s.damage) ? { ...s, ...fixDef(p, s) } : { ...s, damage: rescale(s.damage, p), description: rescale(d, p) }
  const main = maxDice(s.damage)
  const by = h.by.some((x) => x.roll !== h.by[0].roll) ? `POR PLAYER\n${h.by.map((x) => `• ${x.name}: ${x.roll} • média ${fmt(x.avg)}`).join('\n')}` : ''
  const suffix = / por (alvo|inimigo)/.exec(String(s.damage))?.[0] || ''
  const damage = `${h.main.roll} • média ${fmt(h.main.avg)}${suffix}`
  const top = /^DANO PRONTO • média [\d.]+[^\n]*\n[^\n]*/.exec(d)
  if (top) return { ...s, damage, description: `DANO PRONTO • média ${fmt(h.main.avg)}${suffix}\n${h.main.roll}${by ? `\n\n${by}` : ''}${rescale(d.slice(top[0].length), p, false, main)}` }
  return { ...s, damage, description: `${rescale(d, p, false, main)}${by ? `\n\n${by}` : ''}` }
}
/** Defesa e cura: refaz a média junto com o dado para os dois baterem. */
function fixDef(p, s) {
  const avg = maxDice(s.damage)
  const d = String(s.description || '')
  if (avg < 100) return { damage: rescale(s.damage, p, true), description: rescale(d, p, isDefSkill(s)) }
  const n = dice(avg * p.fv)
  const top = /^(DEFESA|CURA) PRONTA • média [\d.]+([^\n]*)\n[^\n]*/.exec(d)
  if (!top) return { damage: rescale(s.damage, p, true), description: rescale(d, p, true) }
  return { damage: `${n.roll} • média ${fmt(n.avg)}`, description: `${top[1]} PRONTA • média ${fmt(n.avg)}${top[2]}\n${n.roll}${rescale(d.slice(top[0].length), p)}` }
}

function storyFor(p, story) {
  let t = story.replace(/^TESTE[^\n]*\n[\s\S]*?\n\n/m, '')
  const lines = t.split('\n').flatMap((l) => {
    if (/Dificuldade:/.test(l)) return [l.replace(/Dificuldade:[^\n]*/, `Dificuldade: adaptada para ${p.who}.${p.chance == null ? '' : ` Chance de vitória: cerca de ${Math.round(p.chance * 20) * 5}%.`}`), `Recompensa: ${fmt(p.xp)} de XP para cada player que lutar.`]
    if (/recebe só 2% do dano|já está na escala d(os três|eles)/.test(l)) return ['• Cada golpe traz o dano de cada player. Não use a regra dos 2%. Bonecas recebem o número do dono.']
    if (/Se a Elysia entrar na luta|As fases são a luta de verdade|Estas fases são a luta de verdade|some 50\.000 em cada fase/.test(l)) return []
    if (/^• Espalhe os golpes/.test(l)) return ['• Espalhe os golpes entre todos os players.']
    return [l]
  })
  t = lines.join('\n')
  const ally = t.indexOf('SE FOR ALIADO')
  const limit = (x) => (p.hearts ? x : x.replace(/(Nenhum golpe ou magia tira mais de )[\d.]+/, (_, w) => `${w}${fmt(nice(p.pico))}`))
  if (ally < 0) return limit(rescale(t, p))
  // o dano dele como aliado acompanha o dano do grupo
  const end = t.indexOf('\n\n', ally)
  const roll = maxDice(t.slice(ally, end))
  const n = dice(roll * p.fv)
  return limit(rescale(t.slice(0, ally), p)) + t.slice(ally, end).replace(/média [\d.]+/, `média ${fmt(n.avg)}`).replace(DICE, n.roll) + limit(rescale(t.slice(end), p))
}

/** Reescreve a ficha para o grupo e guarda o original. */
export function applyBoss(c, p) {
  const o = originalOf(c)
  const base = c.master_data.adapt_base || { data: { story: o.data?.story || '', attrs: o.data?.attrs || {}, totals: o.data?.totals || {} }, level: o.master_data?.level ?? 1, class_level: o.master_data?.class_level ?? null, bars: o.bars, skills: o.skills }
  const f = p.level / Math.max(1, num(o.master_data?.level))
  // o boss fica um pouco acima da média de status do grupo, mantendo os pontos fortes e fracos dele
  const over = p.diff === 'facil' ? 0.9 : p.diff === 'dificil' ? 1.25 : 1.1
  const grow = (obj, ref) => {
    const l = Object.values(obj || {}).map(num).filter((v) => v > 0 && v < 9e6)
    const mid = l.length ? l.reduce((t, v) => t + v, 0) / l.length : 0
    const g = Math.max(f, mid && ref ? (ref * over) / mid : 0)
    return Object.fromEntries(Object.entries(obj || {}).map(([k, v]) => [k, num(v) >= 9e6 ? v : Math.max(1, Math.round(num(v) * g))]))
  }
  const bar = o.bars?.barreira
  const shield = nice(num(bar?.max) * p.fv)
  const own = (s) => (p.fighters.length > 1 && !p.hearts ? { ...s, description: String(s.description || '').replace(/Role (o dano )?uma vez para todos( na área)?\./g, 'Role o dado de cada player.') } : s)
  const each = (l) => (l || []).map((s) => own(skillFor(p, s)))
  return {
    data: { ...c.data, name: charName(c), story: keepLimit(c, storyFor(p, String(o.data?.story || ''))), attrs: grow(o.data?.attrs, p.status?.attrs), totals: grow(o.data?.totals, p.status?.totals) },
    master_data: { ...c.master_data, level: p.level, class_level: p.level, xp_next: xpForLevel(p.level), adapt_base: base },
    bars: { ...o.bars, vida: { cur: p.total, max: p.total }, ...(num(bar?.max) > 0 ? { barreira: { cur: shield, max: shield } } : {}) },
    skills: { ...o.skills, magias: each(o.skills?.magias), estilos: each(o.skills?.estilos), passivas: (o.skills?.passivas || []).map((s) => ({ ...s, description: rescale(s.description, p) })) }
  }
}

/** Volta a ficha ao original, com a Vida cheia. */
export function restoreBoss(c) {
  const o = originalOf(c)
  const { adapt_base: b, ...md } = c.master_data
  const full = Object.fromEntries(Object.entries(b.bars || {}).map(([k, v]) => [k, { ...v, cur: v.max }]))
  return { data: o.data, master_data: { ...md, level: b.level, class_level: b.class_level, xp_next: xpForLevel(b.level) }, bars: full, skills: b.skills }
}
