// Tabela "Pontos de Status e Upgrade" da mesa (níveis 1 a 500), enviada pelo mestre em 27/12/2026.
// [último nível da faixa, pontos de Status por nível]. Upgrade é sempre +1 por nível.
const STATUS = [[5, 2], [9, 4], [14, 5], [19, 6], [29, 7], [54, 4], [89, 9], [120, 10], [145, 4], [180, 10], [211, 11], [236, 4], [271, 11], [302, 12], [327, 4], [362, 12], [393, 13], [418, 4], [453, 13], [484, 14], [500, 4]]
export const MAX_LEVEL = 500
export const statusAt = (level) => (STATUS.find(([to]) => level <= to) || [0, 0])[1]

/** Pontos ganhos ao ir de um nível para outro. low = quantos desses níveis valem "2 ou 3" (níveis 1 a 5). */
export function levelGain(from, to) {
  let status = 0; let upgrade = 0; let low = 0
  for (let l = Math.max(0, from) + 1; l <= Math.min(to, MAX_LEVEL); l++) { status += statusAt(l); upgrade += 1; if (l <= 5) low += 1 }
  return { status, upgrade, low }
}

const n = (v) => Math.max(0, Math.trunc(Number(v)) || 0)
// fichas antigas têm elementos sem a palavra "Elemento" no nome
const ELEMENTS = /element|^(fogo|[áa]gua|terra|vento|gelo|luz|sagrado|escurid[ãa]o|trevas|rel[âa]mpago|metal|veneno|sangue|espa[çc]o|caos|vazio|nuclear)$/i
export const isElementName = (name) => ELEMENTS.test(String(name || '').trim())

/** Classe principal e subclasses da ficha. Elementos não dão ponto de classe. */
export function classRows(d, m) {
  const subs = Array.isArray(m?.subclasses) ? m.subclasses : []
  return [
    ...(d?.class ? [{ id: 'main', name: String(d.class).trim(), level: n(m?.class_level) }] : []),
    ...subs.filter((s) => s.name && !isElementName(s.name)).map((s) => ({ id: s.id, name: String(s.name).trim(), level: n(s.level) }))
  ]
}

/** O que subiu na ficha e ainda não virou ponto nas anotações. */
export function pendingPoints(d, m) {
  const notes = m?.notes
  if (!notes) return null
  const to = Math.min(n(m.level), MAX_LEVEL)
  const from = n(notes.level)
  const level = to > from ? { from, to, ...levelGain(from, to), bonus: n(notes.bonus) * (to - from) } : null
  const classes = classRows(d, m).map((c) => ({ ...c, from: n(notes.classes?.[c.id]?.level ?? 0) })).filter((c) => c.level > c.from)
  return level || classes.length ? { level, classes } : null
}

/** Soma o que está pendente e anota no histórico. each = pontos por nível nos níveis 1 a 5 (2 ou 3). */
export function countPoints(d, m, at, id, each = 2) {
  const p = pendingPoints(d, m)
  if (!p) return m
  const notes = { ...m.notes, classes: { ...m.notes.classes }, log: [...(m.notes.log || [])] }
  if (p.level) {
    const s = p.level.status + p.level.low * (each - 2) + p.level.bonus
    notes.status = n(notes.status) + s
    notes.upgrade = n(notes.upgrade) + p.level.upgrade
    notes.level = p.level.to
    notes.log.unshift({ id: id(), at, text: `Nível ${p.level.from} → ${p.level.to}: +${s} de Status e +${p.level.upgrade} de Upgrade${p.level.bonus ? ` (${p.level.bonus} da bênção)` : ''}` })
  }
  for (const c of p.classes) {
    const g = c.level - c.from
    notes.classes[c.id] = { ...notes.classes[c.id], name: c.name, level: c.level, pts: n(notes.classes[c.id]?.pts) + g }
    notes.log.unshift({ id: id(), at, text: `${c.name} ${c.from} → ${c.level}: +${g} ${g === 1 ? 'ponto' : 'pontos'} de classe` })
  }
  return { ...m, notes }
}

/** Primeira vez: guarda os níveis de hoje como ponto de partida, sem dar pontos antigos. */
export const startNotes = (d, m, at, id) => ({
  level: n(m?.level), status: 0, upgrade: 0, bonus: 0,
  classes: Object.fromEntries(classRows(d, m).map((c) => [c.id, { name: c.name, level: c.level, pts: 0 }])),
  log: [{ id: id(), at, text: `Anotações abertas no nível ${n(m?.level)}. Os pontos contam daqui para frente.` }]
})
