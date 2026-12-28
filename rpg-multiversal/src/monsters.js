// Monstros que se ajustam ao grupo. A ficha guarda a receita em master_data.adapt:
// { vida: turnos de um player para derrubar 1, golpes: { idDaSkill: { pct, tipo } }, pesos: [8 substatus], acoes }
//   tipo 'dano': pct da Vida do player atingido | 'cura': pct da Vida do monstro
//   como aliado: 'ajuda': pct do dano por turno de um player | 'cura_player': pct da Vida do player curado
// nivel (opcional): quantos níveis acima do grupo ele fica
import { ATTRS, charName, xpForLevel } from './lib'
import { damageOf, groupStatus, statusOf, toughnessOf } from './power'

export const DIFFS = [['facil', 'Fácil', 0.7], ['normal', 'Normal', 1], ['dificil', 'Difícil', 1.4]]
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const fmt = (n) => Math.round(n).toLocaleString('pt-BR')
export const isAdaptive = (c) => !!c?.master_data?.adapt?.golpes

/** Arredonda para 2 algarismos: 12.345 -> 12.000 */
export const nice = (n) => {
  if (!(n > 0)) return 1
  if (n < 20) return Math.max(1, Math.round(n))
  const p = 10 ** (Math.floor(Math.log10(n)) - 1)
  return Math.round(n / p) * p
}
/** Média desejada -> dado pronto para o bot (sem pontos nos números). */
export function dice(avg) {
  const a = nice(avg)
  if (a < 4) return { roll: `1d${Math.max(2, a * 2)}`, avg: a }
  const base = Math.round(a / 2)
  return { roll: `1d${a}+${base}`, avg: a }
}

const interp = (pts, x) => {
  if (x <= pts[0][0]) return pts[0][1]
  for (let i = 1; i < pts.length; i += 1) {
    const [x1, y1] = pts[i]
    const [x0, y0] = pts[i - 1]
    if (x <= x1) return Math.exp(Math.log(y0) + ((x - x0) / (x1 - x0)) * (Math.log(y1) - Math.log(y0)))
  }
  return pts[pts.length - 1][1]
}
const DANO = [[1, 60], [5, 120], [10, 900], [15, 3000], [22, 9000], [30, 25000], [40, 45000], [50, 120000], [75, 300000], [100, 450000]]
const VIDA = [[1, 500], [5, 700], [10, 1500], [15, 2800], [22, 5000], [30, 8500], [36, 20000], [50, 60000], [75, 200000], [100, 400000]]

/** O que a ficha diz sobre a força do player (ver src/power.js). */
export const readPower = (c) => {
  const d = damageOf(c, interp(DANO, Math.min(40, num(c.master_data?.level) || 1)))
  const t = toughnessOf(c)
  return { ...d, dano: nice(d.dano), pico: nice(d.pico), vida: nice(t.vida), odd: t.odd, status: statusOf(c) }
}
/** Um player na luta. O mestre pode digitar o dano por turno, o maior ataque e quanto ele aguenta. */
export const fighterOf = (c, dano, vida, pico) => {
  const r = readPower(c)
  return { id: c.id, name: charName(c), level: Math.max(1, num(c.master_data?.level) || 1), vida: Math.max(1, num(vida) || r.vida), dano: Math.max(1, num(dano) || r.dano), pico: Math.max(1, num(pico) || r.pico, num(dano)), status: r.status }
}
export const fighterOfLevel = (level) => ({ id: 'nivel', name: `Player nível ${level}`, level, vida: nice(interp(VIDA, level)), dano: nice(interp(DANO, level)), pico: nice(interp(DANO, level) * 1.5) })

const geo = (l) => Math.exp(l.reduce((a, v) => a + Math.log(v), 0) / l.length)
const median = (l) => { const s = [...l].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)] }

/** Números do monstro para este grupo. */
export function plan(c, fighters, { diff = 'normal', qty = 1 } = {}) {
  const f = DIFFS.find(([k]) => k === diff)?.[2] ?? 1
  const q = Math.max(1, Math.min(50, Math.floor(num(qty)) || 1))
  const recipe = c.master_data.adapt
  const each = nice(num(recipe.vida) * geo(fighters.map((x) => x.dano)) * f)
  const level = Math.max(1, (num(recipe.nivel) || 0) + Math.round(fighters.reduce((a, x) => a + x.level, 0) / fighters.length))
  const hit = (g) => {
    if (g.tipo === 'cura') return { main: dice(each * g.pct), by: [] }
    if (g.tipo === 'ajuda') return { main: dice(geo(fighters.map((x) => x.dano)) * g.pct), by: [] }
    const k = g.pct * (g.tipo === 'cura_player' ? 1 : f)
    return { main: dice(median(fighters.map((x) => x.vida)) * k), by: fighters.map((x) => ({ name: x.name, ...dice(x.vida * k) })) }
  }
  return { level, qty: q, each, total: each * q, status: groupStatus(fighters), hits: Object.fromEntries(Object.entries(recipe.golpes).map(([id, g]) => [id, { ...hit(g), tipo: g.tipo }])) }
}

/** Reescreve a ficha com os números do plano. Só mexe em level, Vida, Magículas, substatus e no topo dos textos. */
export function applyPlan(c, p) {
  const recipe = c.master_data.adapt
  const skill = (s) => {
    const h = p.hits[s.id]
    if (!h) return s
    const at = String(s.description || '').indexOf('EFEITO')
    const rest = at >= 0 ? s.description.slice(at) : s.description || ''
    const per = h.by.length > 1 ? `\n\nPOR PLAYER\n${h.by.map((x) => `• ${x.name}: ${x.roll} • média ${fmt(x.avg)}`).join('\n')}` : ''
    return { ...s, damage: `${h.main.roll} • média ${fmt(h.main.avg)}`, description: `${String(h.tipo).startsWith('cura') ? 'CURA PRONTA' : 'DANO PRONTO'} • média ${fmt(h.main.avg)}\n${h.main.roll}${per}\n\n${rest}` }
  }
  const list = (l) => (l || []).map(skill)
  const w = recipe.pesos || Array(8).fill(1)
  const keys = ['forca', 'defesa', 'pontaria', 'sabedoria', 'velocidade', 'furtividade', 'concentracao', 'inteligencia']
  // nunca muito abaixo dos status do grupo, para os testes continuarem valendo
  const unit = Math.max(p.level * 8, (p.status?.attrs || 0) * 0.7)
  const attrs = Object.fromEntries(ATTRS.map(({ key }) => [key, Math.max(1, Math.round(unit * (w[keys.indexOf(key)] ?? 1)))]))
  const avg = (...k) => Math.round((k.reduce((a, x) => a + attrs[x], 0) / k.length) * 1.2)
  const name = charName(c)
  const acts = Math.max(1, num(recipe.acoes) || 1)
  const act = `${acts} ${acts > 1 ? 'ações' : 'ação'} por turno.`
  const now = p.qty > 1
    ? `AGORA • ${p.qty} de uma vez, nível ${p.level}\nCada um tem ${fmt(p.each)} de Vida. A barra mostra a soma: a cada ${fmt(p.each)} de dano, um cai.\nCada um que estiver de pé faz ${act}`
    : `AGORA • 1 sozinho, nível ${p.level}\n${fmt(p.each)} de Vida e ${act}`
  const story = String(c.data?.story || '')
  const cut = story.indexOf('COMO USAR')
  return {
    data: { ...c.data, name, attrs, totals: { foco: avg('pontaria', 'concentracao'), fisico: avg('forca', 'defesa'), mental: avg('sabedoria', 'inteligencia') }, story: `${now}\n\n${cut >= 0 ? story.slice(cut) : story}` },
    master_data: { ...c.master_data, level: p.level, class_level: p.level, xp_next: xpForLevel(p.level) },
    bars: { ...c.bars, vida: { cur: p.total, max: p.total }, stamina: { cur: p.level * 100, max: p.level * 100 } },
    skills: { magias: list(c.skills?.magias), estilos: list(c.skills?.estilos), passivas: list(c.skills?.passivas) }
  }
}
