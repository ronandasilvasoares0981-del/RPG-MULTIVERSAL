import { useEffect, useState } from 'react'

export const uid = () =>
  crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)

export const defaultData = (playerName = '') => ({
  player_name: playerName,
  name: '',
  age: '',
  race: '',
  class: '',
  place: '',
  card_title: '',
  attrs: { forca: 0, defesa: 0, velocidade: 0, inteligencia: 0, sabedoria: 0, pontaria: 0, furtividade: 0, concentracao: 0 },
  items: []
})

export const ATTR_GROUPS = [
  { title: 'Físico', icon: 'fisico', fields: [['forca', 'Força'], ['defesa', 'Defesa'], ['velocidade', 'Velocidade']] },
  { title: 'Mental', icon: 'mental', fields: [['inteligencia', 'Inteligência'], ['sabedoria', 'Sabedoria']] },
  { title: 'Foco', icon: 'foco', fields: [['pontaria', 'Pontaria'], ['furtividade', 'Furtividade'], ['concentracao', 'Concentração']] }
]

export const BAR_DEFS = [
  ['vida', 'Vida', 'var(--hp)'],
  ['sanidade', 'Sanidade', 'var(--san)'],
  ['stamina', 'Magicula', 'var(--sta)']
]

export const pct = (b) => (b && b.max > 0 ? Math.max(0, Math.min(100, Math.round((b.cur * 100) / b.max))) : 0)

export function rollDice(count, sides, mod) {
  const arr = new Uint32Array(count)
  crypto.getRandomValues(arr)
  const dice = [...arr].map((n) => (n % sides) + 1)
  return { dice, total: dice.reduce((a, b) => a + b, 0) + mod }
}

export const cacheSet = (k, v) => {
  try { localStorage.setItem('rpgm:' + k, JSON.stringify(v)) } catch { /* cheio */ }
}
export const cacheGet = (k) => {
  try { return JSON.parse(localStorage.getItem('rpgm:' + k)) } catch { return null }
}

export function useOnline() {
  const [on, setOn] = useState(navigator.onLine)
  useEffect(() => {
    const a = () => setOn(true)
    const b = () => setOn(false)
    addEventListener('online', a)
    addEventListener('offline', b)
    return () => { removeEventListener('online', a); removeEventListener('offline', b) }
  }, [])
  return on
}

// reduz a foto antes de enviar (economiza o Storage)
export function resizeImage(file, max = 900) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * s)
      c.height = Math.round(img.height * s)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao processar a imagem'))), 'image/jpeg', 0.85)
    }
    img.onerror = () => reject(new Error('Imagem inválida'))
    img.src = URL.createObjectURL(file)
  })
}

export const charName = (c) => c?.data?.name || 'Sem nome'

export const FX_BUFF = ['aceleracao', 'adrenalina', 'alcance', 'atordoamento-buff', 'barreira-energia', 'bate-papo', 'buff-agilidade', 'buff-critico', 'buff-defesa', 'buff-drogas', 'buff-forca', 'buff-mana', 'buff-mental', 'buff-por-drogas', 'buff-resistencia', 'buff-saude', 'buff-vel-ataque', 'concentrado', 'controle-esper', 'critico-mais', 'dano-arremessavel', 'dano-esper', 'dano-fisico-mais', 'dano-perfurante-mais', 'dano-projetil-mais', 'furtividade', 'ganho-pontos', 'infinidade', 'inquebravel', 'insanidade-menos', 'leveza', 'mana-mais', 'perfuracao-mais', 'recarga', 'reg-mana', 'reg-mana-menor', 'reg-resistencia', 'reg-sangue', 'reg-sangue-menor', 'resistencia-mais', 'ricochete', 'sangue-mais', 'sorte', 'vel-arremessavel', 'vel-projetil']
export const FX_DEBUFF = ['alucinacao', 'atordoado', 'calor', 'cegueira', 'chamas', 'corrupcao', 'critico-menos', 'dano-projetil-menos', 'derretimento', 'fraqueza', 'hemorragia', 'infeccao', 'infectado', 'insanidade-mais', 'lentidao', 'mana-drenada', 'mana-menos', 'paralisia', 'paranoia', 'queimadura', 'sangramento', 'sangue-quente', 'silencio', 'sobrecarregado', 'sono', 'spike', 'veneno', 'veneno-necrotico', 'vulnerabilidade']
export const fxLabel = (slug) => slug.replace(/-/g, ' ')

// orbes das barras: frames 0 (cheio) a 8 (vazio)
export const BAR_IMG = { vida: 'sangue', sanidade: 'insanidade', stamina: 'resistencia' }
export const barImg = (key, percent) => `/Bar/${BAR_IMG[key]}/${Math.min(8, Math.max(0, Math.round(((100 - percent) / 100) * 8)))}.webp`

// ---------- atributos (8) ----------
export const ATTRS = ATTR_GROUPS.flatMap((g) => g.fields.map(([key, label]) => ({ key, label, group: g.icon })))

// ---------- ranks das skills ----------
export const RANKS = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'Definitivo', 'Único', 'Divino']
// classe CSS de cada rank (os nomes longos viram selos largos)
export const rankClass = (r) => {
  const k = { Definitivo: 'def', 'Único': 'uni', Divino: 'div' }[r] || String(r || 'F').toLowerCase()
  return `rank rank-${k}${k.length > 1 ? ' rank-long' : ''}`
}
// tipo de magia/passiva (skills antigas, sem tipo, contam como Comum)
export const SKILL_TYPES = [['comum', 'Comum', '✦'], ['racial', 'Raça', '🧬'], ['classe', 'Classe', '⚔']]
export const TYPED_KINDS = ['magias', 'passivas']
export const skillType = (s) => (SKILL_TYPES.some(([k]) => k === s?.type) ? s.type : 'comum')
/** "Magia de Raça", "Passiva Comum"… */
export const skillTypeName = (kind, type) => `${kind === 'magias' ? 'Magia' : 'Passiva'} ${{ comum: 'Comum', racial: 'de Raça', classe: 'de Classe' }[type]}`
export const rankIdx = (r) => Math.max(0, RANKS.indexOf(r))

export const fmtDate = (iso) => {
  try { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) } catch { return '' }
}

// ---------- imagens (moldura 7:10 com enquadramento) ----------
export function loadImage(src) {
  return new Promise((res, rej) => {
    if (!src) return rej(new Error('sem imagem'))
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => res(img)
    img.onerror = () => rej(new Error('falha ao carregar'))
    img.src = src
  })
}

export function drawCover(ctx, img, dx, dy, dw, dh, adj = {}) {
  const z = Math.max(1, Number(adj.z) || 1)
  const s = Math.max(dw / img.width, dh / img.height) * z
  const w = img.width * s
  const h = img.height * s
  const maxX = Math.max(0, (w - dw) / 2)
  const maxY = Math.max(0, (h - dh) / 2)
  const ox = Math.max(-1, Math.min(1, Number(adj.x) || 0)) * maxX
  const oy = Math.max(-1, Math.min(1, Number(adj.y) || 0)) * maxY
  ctx.save()
  ctx.beginPath()
  ctx.rect(dx, dy, dw, dh)
  ctx.clip()
  ctx.drawImage(img, dx + (dw - w) / 2 + ox, dy + (dh - h) / 2 + oy, w, h)
  ctx.restore()
}

// ---------- instalar como app (PWA) ----------
export function useInstall() {
  const [evt, setEvt] = useState(null)
  const [installed, setInstalled] = useState(
    typeof matchMedia !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true)
  )
  useEffect(() => {
    const a = (e) => { e.preventDefault(); setEvt(e) }
    const b = () => setInstalled(true)
    addEventListener('beforeinstallprompt', a)
    addEventListener('appinstalled', b)
    return () => { removeEventListener('beforeinstallprompt', a); removeEventListener('appinstalled', b) }
  }, [])
  return {
    installed,
    canPrompt: !!evt,
    isIOS: /iphone|ipad|ipod/i.test(navigator.userAgent),
    prompt: async () => { if (evt) { evt.prompt(); await evt.userChoice; setEvt(null) } }
  }
}

// ---------- exportar / importar ficha ----------
export function exportSheet(char) {
  return JSON.stringify({ app: 'rpg-multiversal', v: 1, data: char.data, master_data: char.master_data, bars: char.bars, skills: char.skills }, null, 2)
}
export function parseImport(text) {
  let o
  try { o = JSON.parse(text) } catch { throw new Error('Arquivo inválido (não é JSON).') }
  if (!o || o.app !== 'rpg-multiversal' || typeof o.data !== 'object') throw new Error('Esse arquivo não é uma ficha do RPG Multiversal.')
  return o
}

// ---------- classe / subclasse e XP ----------
/** Subclasses (master_data.subclasses). Fichas antigas: usa data.subclass + master_data.subclass_level. */
export const subclassesOf = (d, m) => {
  // subclasses primeiro, elementos depois (a ordem dentro de cada grupo não muda)
  if (Array.isArray(m?.subclasses)) return [...m.subclasses.filter((s) => !isElement(s.name)), ...m.subclasses.filter((s) => isElement(s.name))]
  if (d?.subclass || m?.subclass_level) return [{ id: 'antiga', name: d?.subclass || '', level: Number(m?.subclass_level) || 0 }]
  return []
}
export const classText = (d, m) => {
  const subs = subclassesOf(d, m).map((s) => s.name).filter(Boolean)
  // muitas subclasses: mostra as 2 primeiras e "+N" (a lista completa fica na aba Ficha)
  const shown = subs.length > 3 ? [...subs.slice(0, 2), `+${subs.length - 2}`] : subs
  return [d?.class, ...shown].filter(Boolean).join(' · ')
}
/** Subclasse de elemento ("Elemento Fogo") não dá pontos. */
export const isElement = (name) => /element/i.test(String(name || ''))
/**
 * Pontos de classe: 1 por level da classe e de cada subclasse (menos as de elemento) + extras do mestre.
 * Cada skill guarda quanto custou (pts) e de onde saiu (pts_from: 'main' ou o id da subclasse).
 */
export const classPools = (d, m, skills) => {
  const spent = {}
  for (const k of ['magias', 'passivas', 'estilos']) {
    for (const s of skills?.[k] || []) if (s?.pts_from) spent[s.pts_from] = (spent[s.pts_from] || 0) + Math.max(0, Number(s.pts) || 0)
  }
  const pool = (key, name, level, bonus) => {
    const b = Number(bonus) || 0
    const total = Math.max(0, Number(level) || 0) + b
    return { key, name, bonus: b, total, spent: spent[key] || 0, free: total - (spent[key] || 0) }
  }
  return [
    pool('main', String(d?.class || '').trim() || 'Classe', m?.class_level, m?.class_points_bonus),
    ...subclassesOf(d, m).filter((s) => !isElement(s.name)).map((s) => pool(s.id, s.name || 'Subclasse', s.level, s.pts_bonus))
  ]
}
/** XP: master_data.xp (atual) e master_data.xp_next (quanto falta para o próximo level). */
export const xpInfo = (m) => {
  const xp = Math.max(0, Number(m?.xp) || 0)
  const next = Math.max(0, Number(m?.xp_next) || 0)
  const pct = next > 0 ? Math.min(100, Math.round((xp / next) * 100)) : 0
  return { xp, next, pct, ready: next > 0 && xp >= next }
}
export const GUILD_RANKS = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS']

// ---------- tipo de NPC (fica em master_data.npc_type) ----------
export const NPC_TYPES = [['npc', 'NPC'], ['monstro', 'Monstro'], ['boss', 'Boss']]
export const npcType = (c) => (c?.is_npc ? (NPC_TYPES.some(([k]) => k === c?.master_data?.npc_type) ? c.master_data.npc_type : 'npc') : null)
export const npcLabel = (c) => NPC_TYPES.find(([k]) => k === npcType(c))?.[1] || ''

