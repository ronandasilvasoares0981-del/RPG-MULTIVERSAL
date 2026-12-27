// Anota no banco os erros que acontecem na tela de quem usa o site (só o mestre vê a lista).
// Nunca pode atrapalhar o site: qualquer falha aqui é ignorada.
import { supabase, configured } from './supabase'

/* global __BUILD__ */
const VERSION = typeof __BUILD__ === 'string' ? __BUILD__ : 'local'
const BOOT_KEY = 'rpgm:bootfail' // gravado pelo index.html quando o site não abre
const MAX = 8 // por página aberta
const seen = new Set()
let sent = 0
let off = false

// não são defeitos do site: internet caiu, extensão do navegador, aviso inofensivo
const NOISE = [
  /ResizeObserver loop/i, /^Script error\.?$/i, /extension:\/\//i,
  /Failed to fetch$/i, /^(TypeError: )?Load failed$/i, /NetworkError/i, /network connection was lost/i, /AbortError|aborted/i
]

/** Tira do texto o que não deve ser guardado: e-mails, chaves de acesso e códigos de link. */
const clean = (t, max) => String(t ?? '')
  .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[chave]')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
  .replace(/\/ler\/[^\s/?#)]+/g, '/ler/[link]')
  .replace(/(https?:\/\/(?!reactjs\.org)[^\s?#)]+)[?#][^\s)]*/g, '$1') // o endereço do reactjs.org só explica o erro
  .slice(0, max)

const page = () => clean(location.hash.slice(1) || '/', 120)

function device() {
  const ua = navigator.userAgent
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Outro'
  const nav = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Outro'
  return `${os} · ${nav}`
}

/** kind: 'tela' (a tela quebrou), 'script' (erro sem quebrar tudo) ou 'abrir' (o site não abriu). */
export async function logError(kind, err, extra = '') {
  try {
    if (off || !configured || sent >= MAX) return
    const message = clean(err?.message || err, 500).trim()
    if (!message || NOISE.some((r) => r.test(message) || r.test(err?.stack || ''))) return
    const where = page()
    const key = `${where}|${message}`
    if (seen.has(key)) return
    seen.add(key)
    sent += 1
    const { data } = await supabase.auth.getSession()
    if (!data?.session) return // só quem está com a conta aberta
    const stack = clean([err?.stack, extra].filter(Boolean).join('\n---'), 3000)
    const { error } = await supabase.rpc('log_client_error', { p: { kind, message, stack, page: where, version: VERSION, device: device() } })
    if (error) off = true // SQL ainda não rodou, por exemplo: não insiste
  } catch { /* nunca atrapalha o site */ }
}

export function watchErrors() {
  addEventListener('error', (e) => { if (e.error || e.message) logError('script', e.error || e.message) })
  addEventListener('unhandledrejection', (e) => logError('script', e.reason))
  // da última vez o site não abriu: conta agora que abriu
  try {
    const why = localStorage.getItem(BOOT_KEY)
    if (why) { localStorage.removeItem(BOOT_KEY); logError('abrir', why) }
  } catch { /* sem armazenamento */ }
}
