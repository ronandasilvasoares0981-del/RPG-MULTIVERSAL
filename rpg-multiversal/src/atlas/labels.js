// Posiciona os nomes ao redor dos pontos sem sobrepor (em pixels da tela, no zoom atual).
let ctx = null
let font = ''
const cache = new Map()
function textW(t) {
  if (!ctx) {
    ctx = document.createElement('canvas').getContext('2d')
    const fam = getComputedStyle(document.body).fontFamily || 'Georgia, serif'
    font = `700 11px ${fam}`
  }
  if (!cache.has(t)) { ctx.font = font; cache.set(t, ctx.measureText(t).width) }
  return cache.get(t)
}
const H = 19
// candidatos: canto superior esquerdo do rótulo relativo ao centro do ponto
const CANDS = (W) => [
  [-W / 2, 9], [-W / 2, -9 - H], [10, -H / 2], [-10 - W, -H / 2],
  [5, 6], [-W - 5, 6], [5, -6 - H], [-W - 5, -6 - H],
  [-W / 2, 12 + H], [-W / 2, -12 - 2 * H], [14, 8], [-14 - W, 8], [14, -8 - H], [-14 - W, -8 - H]
]
const hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]

/**
 * items: [{ id, x, y (% do mapa), text, prio (maior = primeiro), force }]
 * devolve Map id -> { left, top } (relativo ao centro do ponto) ou null (sem espaço: fica só o ponto)
 */
export function placeLabels(items, cw, ch, k, obstacles = []) {
  const out = new Map()
  if (!cw) return out
  const W0 = cw * k
  const H0 = ch * k
  const pts = items.map((it) => ({ ...it, sx: (it.x / 100) * W0, sy: (it.y / 100) * H0 }))
  const dots = pts.map((p) => [p.sx - 8, p.sy - 8, 16, 16, p.id])
  // ícones dos marcadores (personagens, tesouros...): o nome desvia deles
  for (const o of obstacles) { const sx = (o.x / 100) * W0; const sy = (o.y / 100) * H0 + (o.dy || 0); dots.push([sx - o.w / 2, sy - o.h / 2, o.w, o.h + (o.below || 0), '']) }
  const placed = []
  for (const p of [...pts].sort((a, b) => b.prio - a.prio)) {
    const W = textW(p.text) + 16
    let best = null
    for (const [ox, oy] of CANDS(W)) {
      const r = [p.sx + ox, p.sy + oy, W, H]
      if (r[0] < 2 || r[1] < 2 || r[0] + W > W0 - 2 || r[1] + H > H0 - 2) continue
      if (placed.some((q) => hit(r, q))) continue
      if (dots.some((d) => d[4] !== p.id && hit(r, d))) continue
      best = [ox, oy]
      break
    }
    if (!best && p.force) best = [-W / 2, 9]
    if (best) { placed.push([p.sx + best[0] - 1, p.sy + best[1] - 1, W + 2, H + 2]); out.set(p.id, { left: best[0], top: best[1] }) } else out.set(p.id, null)
  }
  return out
}
