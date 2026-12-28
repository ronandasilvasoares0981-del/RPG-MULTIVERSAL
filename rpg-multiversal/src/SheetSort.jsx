import { useState } from 'react'
import { barOf } from './bars'

const KEY = 'fichas-ordem'
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const sum = (o) => Object.values(o || {}).reduce((a, v) => a + num(v), 0)
const fmt = (n) => n.toLocaleString('pt-BR')

export const levelOf = (c) => num(c.master_data?.level ?? 1)
export const manaOf = (c) => barOf(c.bars, 'stamina').max
/** Status totais: Foco + Físico + Mental. Ficha sem esses totais usa a soma dos substatus. */
export const statusOf = (c) => sum(c.data?.totals) || sum(c.data?.attrs)

const BY = { nivel: levelOf, magiculas: manaOf, status: statusOf }
const OPTIONS = [['recentes', 'Mais recentes'], ['nivel', 'Level'], ['magiculas', 'Magículas'], ['status', 'Status totais']]

const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** A ficha tem todas as palavras da busca no nome, na raça, na classe ou no lugar? Ignora acentos e maiúsculas. */
export function sheetMatches(c, q) {
  const words = norm(q).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = norm([c.data?.name, c.data?.card_title, c.data?.race, c.data?.class, c.data?.place, c.data?.player_name].join(' '))
  return words.every((w) => text.includes(w))
}

/** Ordena uma cópia da lista. Empate mantém a ordem original (mais recentes primeiro). */
export function sortSheets(list, { by, asc }) {
  const val = BY[by]
  if (!val) return list
  return [...list].sort((a, b) => (asc ? val(a) - val(b) : val(b) - val(a)))
}

/** Escolha da ordem, lembrada neste aparelho. */
export function useSheetSort() {
  const [sort, setSort] = useState(() => {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && (s.by === 'recentes' || BY[s.by])) return { by: s.by, asc: !!s.asc } } catch { /* sem armazenamento */ }
    return { by: 'recentes', asc: false }
  })
  const save = (patch) => setSort((cur) => {
    const next = { ...cur, ...patch }
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* vale só nesta tela */ }
    return next
  })
  return [sort, save]
}

export function SheetSort({ sort, onChange }) {
  return (
    <div className="row wrap sheet-sort">
      <label className="inline">Ordenar por{' '}
        <select value={sort.by} onChange={(e) => onChange({ by: e.target.value })} style={{ width: 'auto' }}>
          {OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      {sort.by !== 'recentes' && (
        <div className="row seg" role="group" aria-label="Direção">
          <button type="button" className={'btn small' + (sort.asc ? '' : ' primary')} aria-pressed={!sort.asc} onClick={() => onChange({ asc: false })}>↓ Mais primeiro</button>
          <button type="button" className={'btn small' + (sort.asc ? ' primary' : '')} aria-pressed={sort.asc} onClick={() => onChange({ asc: true })}>↑ Menos primeiro</button>
        </div>
      )}
    </div>
  )
}

/** Linha com os números da ficha; o que está ordenando fica destacado. */
export function SheetNumbers({ c, by }) {
  const parts = [['nivel', `Nv ${fmt(levelOf(c))}`], ['magiculas', `${fmt(manaOf(c))} Magículas`], ['status', `${fmt(statusOf(c))} Status`]]
  return (
    <div className="muted small">
      {parts.map(([k, t], i) => <span key={k}>{i > 0 && ' · '}{k === by ? <b className="sorted">{t}</b> : t}</span>)}
    </div>
  )
}
