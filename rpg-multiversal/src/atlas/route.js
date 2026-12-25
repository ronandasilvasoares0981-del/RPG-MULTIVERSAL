// Rotas do atlas: porte fiel do cálculo do atlas original (trem, barco, portais, deserto, ferrovia de JoJo),
// com Dijkstra de verdade. Dados: { worlds, nodes, rail, sea, special } de /atlas/atlas.json

// km por unidade de mapa, por mundo (índice em worlds)
const FACTOR = [9, 5, 2, 1, 0.4, 0.18, 3, 5, 5, 3, 2, 1.8, 5]
const WALPURGIS = 4
const SUBMUNDO = 5
const JOJO = 11
const NINJA = 12

export function buildGraph(data) {
  const byId = new Map(data.nodes.map((n) => [n.id, n]))
  const widx = Object.fromEntries(data.worlds.map((w, i) => [w.id, i]))
  const adj = (edges) => {
    const m = new Map()
    for (const [a, b] of edges) {
      if (!m.has(a)) m.set(a, new Set())
      if (!m.has(b)) m.set(b, new Set())
      m.get(a).add(b)
      m.get(b).add(a)
    }
    return m
  }
  const sp = data.special || {}
  const ratio = data.worlds.map((w) => w.ratio || 2)
  return { byId, widx, ratio, rail: adj(data.rail), sea: adj(data.sea), road: adj(data.road || []), ports: new Set(data.sea.flat()), nodes: data.nodes, desert: sp.desert || [], west: sp.westEmpire || null }
}

const wi = (g, id) => g.widx[g.byId.get(id).world]
const isDesert = (g, a, b) => g.desert.length === 2 && ((a === g.desert[0] && b === g.desert[1]) || (a === g.desert[1] && b === g.desert[0]))

/** Estação de um local: sublocais e sedes pertencem à estação do pai. */
export const station = (g, id) => {
  const n = g.byId.get(id)
  return n.kind === 'local' ? id : n.parent
}

export function distance(g, u, v) {
  if (isDesert(g, u, v)) return 270
  const a = g.byId.get(u)
  const b = g.byId.get(v)
  const ai = wi(g, u)
  const bi = wi(g, v)
  if (ai !== bi && (ai === JOJO || bi === JOJO)) return ai + bi === JOJO ? 180 : 90
  if (ai !== bi && (ai === NINJA || bi === NINJA)) return 240
  if (ai !== bi && (ai === WALPURGIS || bi === WALPURGIS)) return ai + bi === 4 ? 120 : 12
  if (ai !== bi) return ai + bi === 1 ? 680 : bi === 2 || ai === 2 ? 48 : 14
  return Math.max(5, Math.round(Math.hypot((a.x - b.x) * g.ratio[ai], a.y - b.y) * FACTOR[ai]))
}

export const duration = (n) => `${Math.floor(n / 60)}h ${String(n % 60).padStart(2, '0')}min`

export function modeOf(g, a, b, seaLeg) {
  const ai = wi(g, a)
  const bi = wi(g, b)
  if (ai !== bi && (ai === NINJA || bi === NINJA)) return { foot: false, portal: false, mode: 'Expresso do Gelo' }
  const m = ai + bi
  const desert = isDesert(g, a, b)
  const portal = !desert && ai !== JOJO && bi !== JOJO && m !== 4 && ai !== bi && m > 1
  const foot = ai === SUBMUNDO && bi === SUBMUNDO
  const mode = desert ? 'Expresso das Dunas'
    : ai === JOJO || bi === JOJO ? (ai === bi ? 'Ferrovia das Oito Partes' : m === JOJO ? 'Expresso do Norte' : 'Expresso do Nilo')
    : foot ? 'A pé'
    : portal && Math.max(ai, bi) >= 5 ? 'Portal entre planos'
    : m === 6 && portal ? 'Portal astral'
    : m === 4 && !portal && ai !== bi ? 'Expresso astral'
    : m === 8 ? 'Ponte astral'
    : seaLeg ? 'Barco'
    : portal ? (m === 3 ? 'Ascensão' : 'Elevador')
    : 'Trem'
  return { foot, portal, mode }
}

/** Menor caminho (minutos) entre duas ESTAÇÕES. Devolve a lista de trechos, ou null se não houver caminho. */
export function plan(g, src, end, boats = false, onlySea = true) {
  if (src === end) return []
  const W = g.west
  const cost = new Map([[src, 0]])
  const prev = new Map()
  const done = new Set()
  const skipRail = onlySea && boats && g.ports.has(src) && g.ports.has(end)
  for (;;) {
    let a = null
    let best = Infinity
    for (const [id, c] of cost) if (!done.has(id) && c < best) { best = c; a = id }
    if (a === null) return null
    if (a === end) break
    done.add(a)
    for (const seaLeg of [false, true]) {
      // sem barco, o mar só serve para a travessia do Império Ocidental (uma ilha)
      if (seaLeg && !boats && a !== W && src !== W && end !== W) continue
      if (!seaLeg && skipRail) continue
      for (const b of (seaLeg ? g.sea : g.rail).get(a) || []) {
        if (seaLeg && !boats && a !== W && b !== W) continue
        if (!seaLeg && (a === W || b === W)) continue
        const km = distance(g, a, b)
        const { foot, portal, mode } = modeOf(g, a, b, seaLeg)
        const min = Math.ceil((km * 60) / (foot ? 4 : seaLeg ? 35 : portal ? 24 : 90)) + (foot ? 0 : seaLeg ? 20 : 10)
        const c = cost.get(a) + min
        if (c < (cost.get(b) ?? Infinity)) { cost.set(b, c); prev.set(b, { a, b, km, min, mode }) }
      }
    }
    // estradas (Nações Ninja): viagem a pé, 5 km/h
    for (const b of (skipRail ? null : g.road.get(a)) || []) {
      const km = distance(g, a, b)
      const min = Math.ceil((km * 60) / 5)
      const c = cost.get(a) + min
      if (c < (cost.get(b) ?? Infinity)) { cost.set(b, c); prev.set(b, { a, b, km, min, mode: 'Estrada' }) }
    }
  }
  const legs = []
  for (let n = end; n !== src; n = prev.get(n).a) legs.unshift(prev.get(n))
  return legs
}

/** Rota entre dois locais quaisquer (sublocais incluídos), com os trechos de acesso local. */
export function route(g, fromId, toId, boats = false) {
  const u = station(g, fromId)
  const v = station(g, toId)
  let legs = plan(g, u, v, boats)
  let forced = false
  if (legs === null) {
    // ilha sem trilho nem estrada: tenta de novo misturando barco com o resto
    legs = plan(g, u, v, true, false)
    if (legs === null) return null
    forced = !boats
  }
  const name = (id) => g.byId.get(id).name
  const rows = legs.map((l) => ({ ...l, text: `${l.mode} · ${name(l.a)} → ${name(l.b)}` }))
  if (fromId !== u) rows.unshift({ a: fromId, b: u, km: 0, min: 0, mode: 'Acesso local', text: `${name(fromId)} → ${name(u)} · acesso local`, local: true })
  if (toId !== v) rows.push({ a: v, b: toId, km: 0, min: 0, mode: 'Acesso local', text: `${name(v)} → ${name(toId)} · acesso local`, local: true })
  return { legs: rows, forced, km: legs.reduce((s, l) => s + l.km, 0), min: legs.reduce((s, l) => s + l.min, 0) }
}

/** Divide a rota por mapa: [{ world, legs (dentro do mapa), pts (lugares), enter, exit (trechos que trocam de mapa) }]. */
export function stagesOf(g, result, fromId) {
  if (!result) return []
  const wOf = (id) => g.byId.get(id).world
  const out = [{ world: wOf(fromId), legs: [], pts: [fromId], enter: null, exit: null }]
  for (const l of result.legs) {
    const cur = out[out.length - 1]
    if (wOf(l.a) === wOf(l.b)) { cur.legs.push(l); cur.pts.push(l.a, l.b); continue }
    cur.exit = l
    cur.pts.push(l.a)
    out.push({ world: wOf(l.b), legs: [], pts: [l.b], enter: l, exit: null })
  }
  for (const s of out) s.pts = [...new Set(s.pts)]
  return out
}

/** Passagens de um mapa para outro: { from, to, sea, mode, x, y (onde fica a placa), track (o trilho vai até a placa) }. */
export function gatesOf(g, data, world) {
  const out = []
  for (const kind of ['rail', 'sea']) {
    for (const e of data[kind]) {
      for (const [a, b] of [e, [e[1], e[0]]]) {
        const n = g.byId.get(a)
        if (n.world !== world || g.byId.get(b).world === world) continue
        const at = kind === 'rail' && data.exits?.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))?.at[a]
        out.push({ key: `${kind}|${a}|${b}`, from: a, to: b, sea: kind === 'sea', mode: modeOf(g, a, b, kind === 'sea').mode, x: at ? at[0] : n.x, y: at ? at[1] : n.y, track: !!at })
      }
    }
  }
  // várias passagens na mesma estação: uma placa acima da outra
  const same = {}
  for (const q of out) { const k = `${q.x}|${q.y}`; q.slot = same[k] || 0; same[k] = q.slot + 1 }
  return out
}
export const modeIcon = (mode) => (/^Barco/.test(mode) ? '⛵' : /Portal|Elevador|Ascens|Ponte/.test(mode) ? '🌀' : mode === 'Estrada' || mode === 'A pé' ? '🥾' : '🚂')
