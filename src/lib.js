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
  ['stamina', 'Stamina', 'var(--sta)']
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
