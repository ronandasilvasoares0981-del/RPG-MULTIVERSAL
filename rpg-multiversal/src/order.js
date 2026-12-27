// Ordem do combate.
//   'posicao': o número é o lugar na fila (1 = age primeiro). Mudar um empurra os outros.
//   'rolagem': o número é o resultado do dado, e o maior age primeiro.
// Depois que a luta começa, quem está na vez continua na vez quando a fila muda.
const n = (v) => Math.max(0, Math.trunc(Number(v)) || 0)
const renumber = (list) => list.map((e, i) => (e.init === i + 1 ? e : { ...e, init: i + 1 }))
const keepTurn = (st, entries) => {
  if (st.round <= 1 && st.turn === 0) return { ...st, entries } // a luta não começou: a vez é do primeiro da fila
  const who = st.entries[st.turn]?.character_id
  const i = entries.findIndex((e) => e.character_id === who)
  return { ...st, entries, turn: i >= 0 ? i : Math.min(st.turn, Math.max(0, entries.length - 1)) }
}

/** Arruma a fila inteira. Quem ainda está sem número fica no fim. */
export function arrange(st, mode) {
  const list = st.entries.slice()
  if (mode === 'rolagem') return keepTurn(st, list.sort((a, b) => (Number(b.init) || 0) - (Number(a.init) || 0)))
  return keepTurn(st, renumber(list.sort((a, b) => (n(a.init) || Infinity) - (n(b.init) || Infinity) || 0)))
}
/** O mestre digitou um número para alguém. */
export function place(st, id, value, mode) {
  if (mode === 'rolagem') return arrange({ ...st, entries: st.entries.map((e) => (e.character_id === id ? { ...e, init: Number(value) || 0 } : e)) }, mode)
  const me = st.entries.find((e) => e.character_id === id)
  if (!me || !n(value)) return st
  const rest = st.entries.filter((e) => e.character_id !== id)
  rest.splice(Math.min(n(value), st.entries.length) - 1, 0, me)
  return keepTurn(st, renumber(rest))
}
export const add = (st, items, mode) => {
  const s = { ...st, entries: [...st.entries, ...items] }
  return mode === 'rolagem' ? s : { ...s, entries: renumber(s.entries) }
}
/** Tira alguém da luta. Se era a vez dele, passa para o próximo. */
export function drop(st, id, mode) {
  const at = st.entries.findIndex((e) => e.character_id === id)
  if (at < 0) return st
  const left = st.entries.filter((_, k) => k !== at)
  const turn = Math.max(0, Math.min(at < st.turn ? st.turn - 1 : st.turn, left.length - 1))
  return { ...st, turn, entries: mode === 'rolagem' ? left : renumber(left) }
}
/** Troca o jeito de ordenar sem mexer na fila atual. */
export const switchMode = (st, mode) => ({ ...st, entries: mode === 'rolagem' ? st.entries.map((e) => ({ ...e, init: 0 })) : renumber(st.entries) })
