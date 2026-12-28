// Arquivo da ficha (exportar / importar JSON).
// No arquivo, as barras usam os nomes que aparecem na tela: vida, sanidade, magicula, barreira.
// Por dentro a Magicula continua guardada em bars.stamina (nome antigo da coluna).
import { ATTRS, RANKS, SKILL_TYPES, defaultData, fmtQty, uid, xpForLevel } from './lib'
import { BARS, barOf } from './bars'

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o)
const fold = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

// nome da barra no arquivo (o primeiro é o usado ao exportar; os outros são aceitos ao importar)
const FILE_BARS = {
  vida: ['vida', 'hp'],
  sanidade: ['sanidade'],
  stamina: ['magicula', 'magiculas', 'stamina'],
  barreira: ['barreira']
}
const SKILL_KINDS = [['magias', 'magias'], ['passivas', 'passivas'], ['estilos', 'estilos']]

const HELP = {
  barras: 'Só existem estas 4: vida, sanidade, magicula e barreira. Barreira com max 0 = sem barreira.',
  magicula: 'Magicula substituiu a Stamina. Não use Stamina: todo custo é em Magículas, por exemplo "80 Magículas" ou "8% das Magículas máximas".',
  ranks: RANKS.join(', '),
  tipos: 'Em magias e passivas, type é: comum, racial ou classe.',
  elementos: 'Elementos ficam em master_data.subclasses, com o nome começando por "Elemento".',
  ids: 'Não mude o id do que já existe. Em coisas novas pode deixar o id vazio.'
}

export function exportSheet(char) {
  const bars = {}
  BARS.forEach((b) => { const { cur, max } = barOf(char.bars, b.key); bars[FILE_BARS[b.key][0]] = { cur, max } })
  return JSON.stringify({ app: 'rpg-multiversal', v: 2, _ajuda: HELP, data: char.data, master_data: { ...char.master_data, xp_next: xpForLevel(char.master_data?.level) }, bars, skills: char.skills }, null, 2)
}

/** Número do arquivo: aceita 30450, "30450" e "30.450". Devolve null se não for número. */
const num = (v) => {
  if (typeof v === 'string') v = v.trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')
  if (v === '' || v === null || v === undefined || typeof v === 'boolean') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.trunc(n) : null
}

/** Magicula substituiu a Stamina: troca a palavra nos textos ("80 de Stamina" → "80 de Magículas"). */
const noStamina = (t) => t
  .replace(/\bstamina m[aá]xima\b/gi, 'Stamina máximas')
  .replace(/\b((?:d|n|su)?a) stamina\b/gi, '$1s Magículas')
  .replace(/\bstaminas?\b/gi, 'Magículas')

const RANK_OF = Object.fromEntries(RANKS.map((r) => [fold(r), r]))
Object.assign(RANK_OF, { definitiva: 'Definitivo', unica: 'Único', lendaria: 'Lendário', divina: 'Divino' })
const TYPE_OF = { ...Object.fromEntries(SKILL_TYPES.map(([k]) => [k, k])), raca: 'racial', 'de raca': 'racial', 'de classe': 'classe' }

function readBars(file, current, warn) {
  const byName = {}
  Object.entries(file).forEach(([k, v]) => { byName[fold(k)] = v })
  const out = {}
  const known = new Set()
  BARS.forEach(({ key, label }) => {
    const names = FILE_BARS[key]
    names.forEach((n) => known.add(n))
    out[key] = barOf(current, key) // barra que não veio no arquivo fica como está
    const name = names.find((n) => byName[n] !== undefined)
    if (!name) return
    const raw = byName[name]
    const max = num(isObj(raw) ? raw.max ?? raw.cur : raw)
    const cur = num(isObj(raw) ? raw.cur ?? raw.max : raw)
    if (max === null || cur === null) { warn(`Não entendi o valor da barra ${label}; ela não vai mudar.`); return }
    out[key] = { ...out[key], cur, max: Math.max(0, max) }
  })
  // Magicula substituiu a Stamina: se o arquivo trouxer as duas, vale a Magicula
  const stamina = byName.stamina
  if (stamina !== undefined && (byName.magicula ?? byName.magiculas) !== undefined) {
    const max = num(isObj(stamina) ? stamina.max ?? stamina.cur : stamina)
    if (max !== null && max !== out.stamina.max) warn(`O arquivo trouxe Stamina (${fmtQty(max)}) e Magicula (${fmtQty(out.stamina.max)}). São a mesma barra; fica a Magicula.`)
  }
  const extra = Object.keys(file).filter((k) => !known.has(fold(k)))
  if (extra.length) warn(`Barras que o site não tem e não entram: ${extra.join(', ')}.`)
  return out
}

function readRank(rank, name, fallback, warn) {
  if (!fold(rank)) return fallback
  const ok = RANK_OF[fold(rank)]
  if (!ok) warn(`Rank "${rank}" não existe (${name}); ficou ${fallback || 'sem rank'}.`)
  return ok || fallback
}

/** Garante que cada linha tem um id só seu (sem id ou repetido, editar uma mudaria a outra). */
const withIds = (list) => {
  const seen = new Set()
  return list.filter(isObj).map((x) => {
    const id = x.id && !seen.has(String(x.id)) ? String(x.id) : uid()
    seen.add(id)
    return { ...x, id }
  })
}

function readSkills(file, current, warn) {
  const out = { ...(current || {}) }
  const swapped = []
  SKILL_KINDS.forEach(([kind]) => {
    if (file[kind] === undefined) return // categoria que não veio no arquivo fica como está
    if (!Array.isArray(file[kind])) { warn(`"${kind}" não é uma lista; não vai mudar.`); return }
    out[kind] = withIds(file[kind]).map((s) => {
      const name = noStamina(String(s.name ?? '').trim()) || 'Sem nome'
      const next = { ...s, name, rank: readRank(s.rank, name, 'F', warn) }
      ;['cost', 'range', 'damage', 'description'].forEach((k) => {
        const txt = s[k] === null || s[k] === undefined ? '' : String(s[k])
        next[k] = noStamina(txt)
        if (next[k] !== txt && !swapped.includes(name)) swapped.push(name)
      })
      if (fold(s.type)) {
        next.type = TYPE_OF[fold(s.type)]
        if (!next.type) { warn(`Tipo "${s.type}" não existe (${name}); ficou Comum.`); next.type = 'comum' }
      }
      return next
    })
  })
  if (swapped.length) warn(`Troquei "Stamina" por "Magículas" no texto de: ${swapped.join(', ')}.`)
  return out
}

function readMaster(file, warn) {
  const out = { ...file }
  ;['level', 'class_level', 'xp', 'xp_next'].forEach((k) => { if (out[k] !== undefined) out[k] = num(out[k]) ?? 0 })
  out.xp_next = xpForLevel(out.level) // o XP do próximo level vem sempre da tabela
  if (Array.isArray(out.subclasses)) {
    out.subclasses = withIds(out.subclasses).map((s) => ({ ...s, name: String(s.name ?? ''), level: num(s.level) ?? 0, rank: readRank(s.rank, s.name, '', warn) }))
  }
  if (Array.isArray(out.evolutions)) out.evolutions = withIds(out.evolutions)
  return out
}

function readData(file) {
  const out = { ...defaultData(), ...file }
  const attrs = { ...defaultData().attrs, ...(isObj(file.attrs) ? file.attrs : {}) }
  ATTRS.forEach(({ key }) => { attrs[key] = num(attrs[key]) ?? 0 })
  out.attrs = attrs
  if (Array.isArray(file.items)) out.items = withIds(file.items).map((it) => ({ ...it, name: String(it.name ?? ''), desc: noStamina(String(it.desc ?? '')), qty: Math.max(0, num(it.qty) ?? 1) }))
  return out
}

/**
 * Lê o arquivo e devolve a ficha já corrigida: { data, master_data?, bars?, skills?, warnings, summary }.
 * char = ficha atual (o que não veio no arquivo continua como está).
 */
export function parseImport(text, char) {
  let o
  try { o = JSON.parse(String(text).replace(/^\uFEFF/, '')) } catch { throw new Error('Arquivo inválido (não é JSON).') }
  if (!isObj(o) || o.app !== 'rpg-multiversal' || !isObj(o.data)) throw new Error('Esse arquivo não é uma ficha do RPG Multiversal.')
  const warnings = []
  const warn = (t) => { if (!warnings.includes(t)) warnings.push(t) }
  const out = { data: readData(o.data), warnings }
  if (isObj(o.master_data)) out.master_data = readMaster(o.master_data, warn)
  if (isObj(o.bars)) out.bars = readBars(o.bars, char?.bars, warn)
  if (isObj(o.skills)) out.skills = readSkills(o.skills, char?.skills, warn)
  out.summary = [
    out.bars && BARS.map((b) => `${b.label}: ${fmtQty(out.bars[b.key].cur)} / ${fmtQty(out.bars[b.key].max)}`).join('\n'),
    out.skills && SKILL_KINDS.map(([k, l]) => `${(out.skills[k] || []).length} ${l}`).join(', ')
  ].filter(Boolean).join('\n')
  return out
}
