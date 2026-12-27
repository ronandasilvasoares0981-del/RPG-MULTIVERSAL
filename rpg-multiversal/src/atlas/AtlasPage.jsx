import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Viewport from './Viewport'
import { buildGraph, duration, gatesOf, modeIcon, route, stagesOf } from './route'
import { supabase } from '../supabase'
import { MarkerInfo, MarkerLayer, MarkerTools, useMarkers } from './Markers'
import Interior from './Interior'
import Compass from './Compass'
import { placeLabels } from './labels'
import LocalMap from './LocalMap'
import { SKIES, nextHour, useCampaign, useSecrets } from './campaign'

function CampaignBar({ c, save, master, err, data }) {
  const seen = c.seen.filter((x) => !x.startsWith('int:')).length
  const total = data.nodes.filter((n) => n.kind === 'local').length
  return (
    <div className="campaign-bar">
      <strong>📅 Dia {c.day} · {c.time} · {c.sky}</strong>
      {c.fog && <span className="chip">🌫 Neblina · {seen}/{total} descobertos</span>}
      {master && (
        <span className="row wrap campaign-ctl">
          <label className="inline">Dia <input type="number" min="1" max="99999" value={c.day} onChange={(e) => save({ day: Math.max(1, Math.min(99999, Math.floor(+e.target.value) || 1)) })} style={{ width: 80 }} /></label>
          <label className="inline">Hora <input type="time" value={c.time} onChange={(e) => e.target.value && save({ time: e.target.value.slice(0, 5) })} style={{ width: 110 }} /></label>
          <button type="button" className="btn small" onClick={() => save(nextHour(c))}>+1 hora</button>
          <select value={c.sky} onChange={(e) => save({ sky: e.target.value })} aria-label="Clima" style={{ width: 'auto' }}>
            {[...new Set([c.sky, ...SKIES])].map((s) => <option key={s}>{s}</option>)}
          </select>
          <label className="inline"><input type="checkbox" checked={c.fog} onChange={(e) => save({ fog: e.target.checked })} style={{ width: 'auto' }} /> Neblina de guerra</label>
        </span>
      )}
      {err && <span className="notice small">{err}</span>}
    </div>
  )
}

// mapa interno secreto: os players só veem depois que o mestre mostra (fica em seen como "int:<id>")
const interiorsFor = (data, c, master) => (data.interiors || []).filter((it) => !it.secret || master || c.seen.includes(`int:${it.id}`))

const RISK = ['', 'Baixo', 'Moderado', 'Alto', 'Severo', 'Extremo']
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

let cache = null
const loadAtlas = () => (cache ||= fetch('/atlas/atlas.json?v=5', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error('Não consegui carregar o atlas'); return r.json() }).catch((e) => { cache = null; throw e }))

export const goAtlas = (world, node) => { location.hash = `#/mapa/${world}${node ? `/${node}` : ''}` }

function Layers({ data, g, world, ratio, layers, path, gates }) {
  const pts = useMemo(() => {
    const inWorld = new Set(data.nodes.filter((n) => n.world === world).map((n) => n.id))
    const seg = (edges) => edges.filter(([a, b]) => inWorld.has(a) && inWorld.has(b)).map(([a, b]) => [g.byId.get(a), g.byId.get(b)])
    return { rail: seg(data.rail), sea: seg(data.sea), road: seg(data.road || []) }
  }, [data, g, world])
  // trechos da rota dentro deste mapa, no sentido da viagem
  const hot = path.map((l) => [g.byId.get(l.a), g.byId.get(l.b)]).filter(([a, b]) => a.world === world && b.world === world)
  // trilho que sai do mapa: da estação até a placa de passagem
  const outs = gates.filter((q) => q.track).map((q) => {
    const n = g.byId.get(q.from)
    const at = { id: q.key, x: q.x, y: q.y }
    const leg = path.find((l) => (l.a === q.from && l.b === q.to) || (l.b === q.from && l.a === q.to))
    return { q, n, at, leg }
  })
  const line = (a, b, cls) => <line key={`${a.id}${b.id}${cls}`} className={cls} x1={a.x * 5 * ratio} y1={a.y * 5} x2={b.x * 5 * ratio} y2={b.y * 5} vectorEffect="non-scaling-stroke" />
  return (
    <svg className="atlas-lines" viewBox={`0 0 ${500 * ratio} 500`} preserveAspectRatio="none" aria-hidden="true">
      {layers.rail && [...pts.rail, ...outs.map((o) => [o.n, o.at])].map(([a, b]) => line(a, b, 'rail-bg'))}
      {layers.rail && pts.rail.map(([a, b]) => line(a, b, 'rail'))}
      {layers.rail && outs.map((o) => line(o.n, o.at, 'rail'))}
      {layers.rail && pts.road.map(([a, b]) => line(a, b, 'road'))}
      {layers.sea && pts.sea.map(([a, b]) => line(a, b, 'sea'))}
      {hot.map(([a, b]) => line(a, b, 'hot-bg'))}
      {hot.map(([a, b]) => line(a, b, 'hot'))}
      {outs.filter((o) => o.leg).map((o) => { const [a, b] = o.leg.a === o.q.from ? [o.n, o.at] : [o.at, o.n]; return [line(a, b, 'hot-bg'), line(a, b, 'hot')] })}
    </svg>
  )
}

/** Placas de passagem: de onde o trilho (ou portal, ou barco) leva a outro mapa. Tocar abre o outro mapa. */
function Gates({ data, g, gates, fog, path, compact, onGo }) {
  return gates.map((q) => {
    const dest = g.byId.get(q.to)
    const world = data.worlds.find((w) => w.id === dest.world)
    const leg = path.find((l) => (l.a === q.from && l.b === q.to) || (l.b === q.from && l.a === q.to))
    const hidden = fog(dest) === 'hide'
    const text = `${q.mode} para ${world.name}${hidden ? '' : ` · ${dest.name}`}`
    return (
      <button key={q.key} type="button" className={'gate' + (leg ? ' on' : '') + (q.track ? ' end' : '')} style={{ left: `${q.x}%`, top: `${q.y}%`, '--slot': q.slot }} onClick={() => onGo(q, leg)} title={text} aria-label={text}>
        <span>{modeIcon(q.mode)}{(!compact || leg) && <b>{world.name}</b>}{leg && leg.b === q.from ? ' ◂' : ' ▸'}</span>
      </button>
    )
  })
}

/** Passo a passo da rota por mapa, logo embaixo do mapa. */
function RouteNav({ data, name, stages, stage, onStage, onClear }) {
  if (!stages.length) return null
  const wn = (s) => data.worlds.find((w) => w.id === s.world).name
  const s = stages[stage]
  const i = s ? stage : -1
  return (
    <div className="route-nav" role="group" aria-label="Percurso por mapa">
      <button type="button" className="btn small" disabled={i <= 0} onClick={() => onStage(i - 1)} aria-label="Mapa anterior do percurso">◀</button>
      <div className="route-now" aria-live="polite">
        {s ? <><b>{stages.length > 1 ? `Mapa ${i + 1} de ${stages.length} · ` : ''}{wn(s)}</b>
          <small>{name(s.pts[0])}{s.pts.length > 1 ? ` → ${name(s.pts[s.pts.length - 1])}` : ''}{s.exit ? ` · depois ${modeIcon(s.exit.mode)} ${wn(stages[i + 1])}` : ''}</small></>
          : <><b>Rota traçada</b><small>Este mapa não faz parte do percurso.</small></>}
      </div>
      {i + 1 < stages.length && <button type="button" className="btn small primary" onClick={() => onStage(i + 1)}>{i < 0 ? 'Ver percurso' : wn(stages[i + 1])} ▶</button>}
      <button type="button" className="btn small" onClick={onClear} aria-label="Limpar rota">✕</button>
    </div>
  )
}

function Pins({ data, world, layers, sel, onPick, deep, path, fog, view, obstacles = [] }) {
  const pathIds = new Set(path.flatMap((l) => [l.a, l.b]))
  const shown = data.nodes.filter((n) => n.world === world).filter((n) => {
    const isSel = sel?.id === n.id
    const related = sel && (n.parent === sel.id || sel.parent === n.id || sel.parent === n.parent)
    const f = fog(n)
    if (f === 'hide' && n.kind !== 'local') return false
    return n.kind === 'local' || deep || isSel || related
  })
  const key = shown.map((n) => n.id).join() + (sel?.id || '') + [...pathIds].join()
  const pos = useMemo(() => placeLabels(shown.map((n) => {
    const hidden = fog(n) === 'hide'
    const isSel = sel?.id === n.id
    return {
      id: n.id, x: n.x, y: n.y, text: hidden ? '?' : n.name,
      prio: (isSel ? 1000 : 0) + (pathIds.has(n.id) ? 500 : 0) + (n.kind === 'local' ? (n.branch ? 50 : 100) : 10) - n.name.length * 0.1,
      force: isSel || pathIds.has(n.id)
    }
  }), view.cw, view.cw / view.ratio, view.k, obstacles), [key, view.cw, view.k, view.ratio, obstacles]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {shown.map((n) => {
        const isSel = sel?.id === n.id
        const sub = n.kind !== 'local'
        const f = fog(n)
        const at = pos.get(n.id)
        const lstyle = at ? { left: at.left, top: at.top, transform: 'none' } : undefined
        if (f === 'hide') {
          return (
            <button key={n.id} type="button" className={`pin mist ${isSel ? 'on' : ''}`} style={{ left: `${n.x}%`, top: `${n.y}%` }} onClick={() => onPick(n)} aria-label="Território inexplorado">
              <i className="pin-dot" />{at !== null && <span className="pin-label" style={lstyle}><b>?</b></span>}
            </button>
          )
        }
        return (
          <button
            key={n.id}
            type="button"
            className={`pin ${sub ? 'sub' : ''} ${f === 'dim' ? 'unseen' : ''} ${isSel ? 'on' : ''} ${pathIds.has(n.id) ? 'route' : ''} risk${layers.risk ? n.risk || 0 : 0}`}
            style={{ left: `${n.x}%`, top: `${n.y}%` }}
            onClick={() => onPick(n)}
            aria-label={`${n.name}${n.lord && layers.lords ? `, ${n.lord}` : ''}`}
            aria-pressed={isSel}
            title={n.name}
          >
            <i className="pin-dot" />
            {at !== null && (
              <span className="pin-label" style={lstyle}>
                <b>{n.name}</b>
                {layers.lords && n.lord && <em>{n.lord}</em>}
                {layers.risk && n.risk ? <small>R{n.risk}</small> : null}
              </span>
            )}
          </button>
        )
      })}
    </>
  )
}

function Info({ data, g, node, onPick, onFrom, onTo, onInterior, fog, master, c, save, secret, onLocal }) {
  if (!node) {
    return (
      <div className="atlas-info">
        <h3>Atlas</h3>
        <p className="muted">Toque num local do mapa ou use a busca. Arraste para mover e use a pinça ou a roda do mouse para ampliar. Toque duas vezes para dar zoom.</p>
      </div>
    )
  }
  const f = fog(node)
  if (f === 'hide') {
    return (
      <div className="atlas-info">
        <h3>Território inexplorado</h3>
        <p className="muted">A neblina cobre este lugar. O mestre revela quando o grupo chegar lá.</p>
      </div>
    )
  }
  const st = node.kind === 'local' ? node : g.byId.get(node.parent)
  const kids = data.nodes.filter((n) => n.parent === node.id)
  const parent = node.parent ? g.byId.get(node.parent) : null
  const world = data.worlds.find((w) => w.id === node.world)
  return (
    <div className="atlas-info">
      <small className="muted">{world?.name}{node.region ? ` · ${node.region}` : ''}{parent ? ` · em ${parent.name}` : ''}</small>
      <h3>{node.name}</h3>
      <div className="row wrap">
        {node.kind === 'local' && <span className={`chip risk-chip r${node.risk}`}>Risco {node.risk}/5 · {RISK[node.risk]}</span>}
        {node.kind === 'seat' && <span className="chip">Sede</span>}
        {node.port && <span className="chip">⚓ Porto</span>}
      </div>
      {node.lord && <p className="atlas-lord">Domínio de <b>{node.lord}</b></p>}
      {node.seat && <p className="muted small">Sede: {node.seat}</p>}
      {node.desc && <p>{node.desc}</p>}
      {master && secret && <p className="secret">{secret.title} — {secret.body}</p>}
      {master && c.fog && st && (
        <div className="row wrap">
          {c.seen.includes(st.id)
            ? <button type="button" className="btn small" onClick={() => save({ seen: c.seen.filter((x) => x !== st.id) })}>🌫 Cobrir {st.name}</button>
            : <button type="button" className="btn small primary" onClick={() => save({ seen: [...c.seen, st.id] })}>👁 Descobrir {st.name}</button>}
          {!c.seen.includes(st.id) && <small className="muted">Os players ainda não veem este lugar.</small>}
        </div>
      )}
      {st?.stops?.length > 0 && <button type="button" className="btn small atlas-explore" onClick={() => onLocal(st, node.kind === 'local' ? null : node.name)}>🏘 Planta local de {st.name}</button>}
      {data.art?.[node.id] && <img className="atlas-art" src={data.art[node.id]} alt={`Ilustração: ${node.name}`} loading="lazy" />}
      {interiorsFor(data, c, master).filter((it) => it.near === node.id || it.near === node.parent || g.byId.get(it.near)?.parent === node.id).map((it) => (
        <button key={it.id} type="button" className="btn small primary atlas-explore" onClick={() => onInterior(it)}>🗺 Explorar {it.name}</button>
      ))}
      {node.spots?.length > 0 && (
        <>
          <h4>Pontos de interesse</h4>
          <ul className="spot-list">{node.spots.map((s) => <li key={s}>{s}</li>)}</ul>
        </>
      )}
      {kids.length > 0 && (
        <>
          <h4>Dentro daqui</h4>
          <div className="row wrap">{kids.map((k) => <button key={k.id} type="button" className="btn small" onClick={() => onPick(k)}>{k.name}</button>)}</div>
        </>
      )}
      <div className="row wrap atlas-actions">
        <button type="button" className="btn small" onClick={() => onFrom(node)}>Partir daqui</button>
        <button type="button" className="btn small primary" onClick={() => onTo(node)}>Chegar aqui</button>
      </div>
    </div>
  )
}

function Planner({ data, g, fog, a, b, setA, setB, boats, setBoats, result, stages, stage, onStage, name }) {
  const opts = data.worlds.map((w) => (
    <optgroup key={w.id} label={w.name}>
      {data.nodes.filter((n) => n.world === w.id && fog(n) !== 'hide').sort((x, y) => x.name.localeCompare(y.name, 'pt')).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
    </optgroup>
  ))
  return (
    <div className="atlas-planner">
      <h4>Traçar uma rota</h4>
      <div className="row">
        <select value={a} onChange={(e) => setA(e.target.value)} aria-label="Origem"><option value="">Origem…</option>{opts}</select>
        <button type="button" className="btn small" onClick={() => { setA(b); setB(a) }} aria-label="Inverter origem e destino">⇄</button>
        <select value={b} onChange={(e) => setB(e.target.value)} aria-label="Destino"><option value="">Destino…</option>{opts}</select>
      </div>
      <label className="inline"><input type="checkbox" checked={boats} onChange={(e) => setBoats(e.target.checked)} style={{ width: 'auto' }} /> Usar barco entre portos</label>
      {a && b && (a === b ? <p className="muted">Você já está no destino.</p> : result === null ? <p className="notice">Não há caminho entre esses dois lugares.</p> : result && (
        <div className="route-out" aria-live="polite">
          <strong>{result.km.toLocaleString('pt-BR')} km · {duration(result.min)}</strong>
          {result.forced && <p className="muted small">⛵ Só dá para chegar de barco, então incluí o barco.</p>}
          {stages.map((s, i) => (
            <div key={i} className={'route-stage' + (i === stage ? ' on' : '')}>
              <button type="button" className="route-stage-head" onClick={() => onStage(i)}>
                <b>{i + 1}. {data.worlds.find((w) => w.id === s.world).name}</b><span>ver no mapa ▸</span>
              </button>
              <ol>
                {[...s.legs, ...(s.exit ? [s.exit] : [])].map((l, j) => (
                  <li key={j}>
                    <span className="chip">{l.local ? '🚶' : modeIcon(l.mode)} {l.mode}</span>{' '}
                    {name(l.a)} → {name(l.b)}
                    {!l.local && <small className="muted"> · {l.km} km · {duration(l.min)}</small>}
                  </li>
                ))}
                {!s.legs.length && !s.exit && <li className="muted">Chegada: {name(s.pts[0])}</li>}
              </ol>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export default function AtlasPage({ world: worldParam, node: nodeParam, master = false }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [layers, setLayers] = useState({ marks: true, rail: true, sea: false, lords: true, risk: false })
  const [deep, setDeep] = useState(false)
  const [full, setFull] = useState(false)
  const [q, setQ] = useState('')
  const [ra, setRa] = useState('')
  const [rb, setRb] = useState('')
  const [boats, setBoats] = useState(false)
  const [ready, setReady] = useState(null)     // mundo cuja imagem já carregou
  const [imgErr, setImgErr] = useState(0)      // falha ao baixar a imagem do mapa
  const [stage, setStage] = useState(-1)       // parte do percurso em vista
  const [stageTick, setStageTick] = useState(0)
  const mapBox = useRef(null)
  const tabs = useRef(null)
  const vp = useRef(null)
  const [tool, setTool] = useState(null)       // o que o mestre vai colocar
  const [mkSel, setMkSel] = useState(null)     // marcador aberto
  const [moving, setMoving] = useState(false)
  const [chars, setChars] = useState([])
  const [inside, setInside] = useState(null)   // mapa interno aberto
  const [local, setLocal] = useState(null)     // planta local aberta: { node, focus }
  const camp = useCampaign()
  const secrets = useSecrets(master)

  useEffect(() => { loadAtlas().then(setData).catch((e) => setErr(e.message)) }, [])
  const g = useMemo(() => (data ? buildGraph(data) : null), [data])

  const world = data ? (data.worlds.find((w) => w.id === worldParam) || data.worlds[0]).id : null
  const node = g && nodeParam && g.byId.get(nodeParam)?.world === world ? g.byId.get(nodeParam) : null
  const result = useMemo(() => (g && ra && rb && ra !== rb ? route(g, ra, rb, boats) : undefined), [g, ra, rb, boats])
  const path = useMemo(() => (result ? result.legs.filter((l) => !l.local) : []), [result])

  const stages = useMemo(() => (g && result ? stagesOf(g, result, ra) : []), [g, result, ra])
  const gates = useMemo(() => (g && world ? gatesOf(g, data, world) : []), [g, data, world])

  const fitStage = (i) => { const s = stages[i]; vp.current?.fit([...s.pts.map((id) => g.byId.get(id)), ...gates.filter((q) => q.track && [s.enter, s.exit].some((l) => l && (l.a === q.from ? l.b === q.to : l.b === q.from && l.a === q.to)))]) }
  /** Abre o mapa daquela parte do percurso e enquadra o caminho. */
  const goStage = (i) => {
    if (!stages[i]) return
    setStage(i)
    setStageTick((n) => n + 1)
    goAtlas(stages[i].world)
    // no celular o planejador fica embaixo: sobe até o mapa
    const r = mapBox.current?.getBoundingClientRect()
    if (r && (r.top < 0 || r.top > innerHeight * 0.5)) mapBox.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  // rota nova: vai direto para o começo do percurso
  useEffect(() => { if (stages.length) goStage(0); else setStage(-1) }, [stages]) // eslint-disable-line react-hooks/exhaustive-deps

  // ao trocar de mundo/local: mostra o percurso (se passar por aqui), o local escolhido ou o mapa inteiro
  useEffect(() => {
    setImgErr(0)
    // a aba do mapa atual pode estar fora da tela: rola só a barra de abas
    const tab = tabs.current?.querySelector('.on')
    if (tab) tabs.current.scrollTo({ left: tab.offsetLeft - tabs.current.offsetLeft - (tabs.current.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' })
  }, [world])
  useEffect(() => {
    if (ready !== world || !vp.current) return
    if (node) { vp.current.focus(node.x, node.y, node.kind === 'local' ? 2 : 2.8); return }
    const i = stages[stage]?.world === world ? stage : stages.findIndex((s) => s.world === world)
    if (stages.length && i !== stage) setStage(i)
    if (i >= 0) fitStage(i)
    else vp.current.home()
  }, [ready, world, node?.id, stageTick]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!full) return undefined
    const k = (e) => { if (e.key === 'Escape') setFull(false) }
    addEventListener('keydown', k)
    document.body.classList.add('atlas-lock')
    return () => { removeEventListener('keydown', k); document.body.classList.remove('atlas-lock') }
  }, [full])

  const mk = useMarkers(world)
  useEffect(() => { setMkSel(null); setMoving(false) }, [world])
  useEffect(() => {
    if (!master) return
    supabase.from('characters').select('id,data,is_npc,photo_url').order('created_at').then(({ data }) => setChars(data || []))
  }, [master])
  const selMarker = mkSel && mk.list.find((m) => m.id === mkSel)

  const saveMk = async (id, patch) => {
    mk.setList((l) => l.map((m) => (m.id === id ? { ...m, ...patch } : m)))
    const { error } = await supabase.from('map_markers').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) { mk.setErr(error.message); mk.load() }
  }
  const place = async (x, y) => {
    if (moving && selMarker) { setMoving(false); return saveMk(selMarker.id, { x, y, world }) }
    if (!tool) return
    let res
    if (tool.kind === 'player') {
      const c = tool.char
      const row = { world, x, y, kind: 'player', label: c.data?.name || 'Sem nome', photo_url: c.photo_url || null, character_id: c.id, visible: true }
      res = await supabase.from('map_markers').upsert(row, { onConflict: 'character_id' }).select().single()
      setTool(null)
    } else {
      res = await supabase.from('map_markers').insert({ world, x, y, kind: tool.kind, label: '', visible: tool.kind !== 'tesouro' }).select().single()
    }
    if (res.error) { mk.setErr(res.error.message); return }
    mk.load()
    setMkSel(res.data.id)
  }
  const delMk = async (m) => {
    if (!confirm(`Remover "${m.label || 'marcador'}" do mapa?`)) return
    setMkSel(null)
    mk.setList((l) => l.filter((x) => x.id !== m.id))
    const { error } = await supabase.from('map_markers').delete().eq('id', m.id)
    if (error) { mk.setErr(error.message); mk.load() }
  }

  const [view, setView] = useState({ k: 1, cw: 0 })
  const crowdedNow = data ? data.nodes.filter((n) => n.world === world && n.kind === 'local').length > 25 : false
  const markObst = useMemo(() => (layers.marks ? mk.list.map((m) => (m.kind === 'player' ? { x: m.x, y: m.y, w: 44, h: 44, below: 26 } : { x: m.x, y: m.y, w: 30, h: 30, below: 22 })) : []), [mk.list, layers.marks])
  const onRoute = (q) => path.some((l) => (l.a === q.from && l.b === q.to) || (l.b === q.from && l.a === q.to))
  const shownGates = gates.filter((q) => (onRoute(q) || (q.sea ? layers.sea : layers.rail)) && !(g && camp.c.fog && !master && !camp.c.seen.includes(q.from)))
  const compactGates = crowdedNow && !deep
  const gateKey = shownGates.map((q) => q.key + onRoute(q)).join() + compactGates
  const obstacles = useMemo(() => [...markObst, ...shownGates.map((q) => ({ x: q.x, y: q.y, dy: q.track ? 0 : -24 - q.slot * 24, w: compactGates && !onRoute(q) ? 44 : 40 + 7 * data.worlds.find((w) => w.id === g.byId.get(q.to).world).name.length, h: 22 }))], [markObst, gateKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const onZoom = useCallback((k, cw) => {
    setDeep((d) => (d === k >= 1.8 ? d : k >= 1.8))
    // recalcula a posição dos nomes quando o zoom ou o tamanho mudam
    setView((v) => (Math.abs(v.k - k) < 0.02 && Math.abs(v.cw - cw) < 1 ? v : { k: Math.round(k * 100) / 100, cw }))
  }, [])

  const stationOf = (n) => (n.kind === 'local' ? n.id : n.parent)
  // neblina: 'hide' para players em lugar não descoberto; o mestre vê tudo ('dim' = ainda não descoberto)
  const fog = (n) => (!camp.c.fog || camp.c.seen.includes(stationOf(n)) ? null : master ? 'dim' : 'hide')

  const nameOf = (id) => { const n = g.byId.get(id); return fog(n) === 'hide' ? 'Território inexplorado' : n.name }

  const found = useMemo(() => {
    const s = norm(q.trim())
    if (!data || s.length < 2) return []
    return data.nodes
      .filter((n) => fog(n) !== 'hide')
      .filter((n) => norm(`${n.name} ${n.keywords} ${n.lord} ${(n.spots || []).join(' ')}`).includes(s))
      .sort((a, b) => Number(norm(b.name).startsWith(s)) - Number(norm(a.name).startsWith(s)) || a.name.localeCompare(b.name, 'pt'))
      .slice(0, 8)
  }, [data, q, camp.c, master])

  if (err) return <p className="notice">{err}</p>
  if (!data) return <p className="muted">Carregando o atlas…</p>

  const w = data.worlds.find((x) => x.id === world)
  const ratio = w.ratio || 2
  const crowded = crowdedNow
  const pick = (n) => { setQ(''); goAtlas(n.world, n.id) }
  const goGate = (q, leg) => {
    if (leg) { const i = stages.findIndex((s) => s.world === world && (s.exit === leg || s.enter === leg)); if (i >= 0) { goStage(stages[i].exit === leg ? i + 1 : i - 1); return } }
    const n = g.byId.get(q.to)
    goAtlas(n.world, fog(n) === 'hide' ? '' : n.id)
  }
  const toggle = (k) => setLayers((l) => ({ ...l, [k]: !l[k] }))

  return (
    <div className={`atlas${full ? ' atlas-full' : ''}`}>
      <CampaignBar c={camp.c} save={camp.save} master={master} err={camp.err} data={data} />
      <div className="atlas-bar">
        <div className="atlas-search">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar país, cidade ou lugar…" aria-label="Buscar no atlas" autoComplete="off" />
          {found.length > 0 && (
            <ul className="atlas-results" role="listbox">
              {found.map((n) => (
                <li key={n.id}><button type="button" onClick={() => pick(n)}><b>{n.name}</b><small>{data.worlds.find((x) => x.id === n.world)?.name}{n.parent ? ` · ${g.byId.get(n.parent).name}` : ''}</small></button></li>
              ))}
            </ul>
          )}
        </div>
        <div ref={tabs} className="atlas-worlds" role="tablist" aria-label="Mundos">
          {data.worlds.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={x.id === world} className={(x.id === world ? 'on' : '') + (stages.some((s) => s.world === x.id) ? ' in-route' : '')}
              onMouseEnter={() => { new Image().src = x.image }} onFocus={() => { new Image().src = x.image }} onClick={() => goAtlas(x.id)}>{x.name}</button>
          ))}
        </div>
        {interiorsFor(data, camp.c, master).length > 0 && (
          <div className="atlas-interiors" aria-label="Mapas internos">
            <span className="muted small">Mapas internos:</span>
            {interiorsFor(data, camp.c, master).map((it) => <button key={it.id} type="button" className="btn small" onClick={() => setInside(it)}>{it.secret && !camp.c.seen.includes(`int:${it.id}`) ? '🔒 ' : ''}{it.name}</button>)}
          </div>
        )}
      </div>

      <div className={`atlas-main${ratio > 2 ? ' wide' : ''}`}>
        <div ref={mapBox} className={`atlas-map${crowded && !deep ? ' crowded' : ''}`} style={{ '--ratio': ratio }}>
          <Viewport key={world} ref={vp} ratio={ratio} onZoom={onZoom} className="atlas-vp">
            <img key={imgErr} src={w.image + (imgErr > 1 ? `&r=${imgErr}` : '')} alt={`Mapa ilustrado: ${w.name}`} width={Math.round(887 * ratio)} height="887" draggable="false" onLoad={() => setReady(world)} onError={() => setImgErr((n) => (n % 2 ? n : n + 1))} className="atlas-img" />
            <Layers data={data} g={g} world={world} ratio={ratio} layers={layers} path={path} gates={gates} />
            <Gates data={data} g={g} gates={shownGates} fog={fog} path={path} compact={compactGates} onGo={goGate} />
            <Pins data={data} world={world} layers={layers} sel={node} onPick={pick} deep={deep} path={path} fog={fog} view={{ ...view, ratio }} obstacles={obstacles} />
            {layers.marks && <MarkerLayer list={mk.list} selId={mkSel} onSelect={(m) => { setMkSel(m.id); setMoving(false) }} placing={master && (!!tool || moving)} onPlace={place} />}
          </Viewport>
          {ready !== world && (
            <div className="atlas-loading" role="status">
              {imgErr % 2 ? <><span>Não consegui carregar este mapa.</span><button type="button" className="btn small primary" onClick={() => setImgErr((n) => n + 1)}>Tentar de novo</button></> : <span>Carregando {w.name}…</span>}
            </div>
          )}
          <Compass />
          <div className="atlas-tools" role="group" aria-label="Controles do mapa">
            <button type="button" className="btn small" onClick={() => vp.current?.zoomBy(1.5)} aria-label="Aproximar">＋</button>
            <button type="button" className="btn small" onClick={() => vp.current?.zoomBy(1 / 1.5)} aria-label="Afastar">－</button>
            <button type="button" className="btn small" onClick={() => vp.current?.reset()} aria-label="Ver o mapa inteiro">⤢</button>
            <button type="button" className="btn small" onClick={() => setFull((f) => !f)} aria-label={full ? 'Sair da tela cheia' : 'Tela cheia'}>{full ? '✕' : '⛶'}</button>
          </div>
          <RouteNav data={data} name={nameOf} stages={stages} stage={stage} onStage={goStage} onClear={() => { setRa(''); setRb('') }} />
          <div className="atlas-layers">
            {[['marks', 'Marcadores'], ['rail', 'Trilhos'], ['sea', 'Mar'], ['lords', 'Domínios'], ['risk', 'Risco']].map(([k, l]) => (
              <label key={k} className={layers[k] ? 'on' : ''}><input type="checkbox" checked={layers[k]} onChange={() => toggle(k)} />{l}</label>
            ))}
          </div>
        </div>

        <aside className="atlas-side">
          {mk.err && <p className="notice">{mk.err}</p>}
          {!master && layers.marks && <p className="muted small mk-party-hint">👥 No mapa você só vê os players da sua party. Forme um grupo para ver seus aliados.</p>}
          {master && tool?.kind === 'player' && <p className="muted small mk-party-hint">Cada player só vê o próprio ícone e o de quem está na mesma party.</p>}
          {selMarker && (
            <MarkerInfo m={selMarker} master={master} moving={moving}
              onChange={(patch) => saveMk(selMarker.id, patch)} onDelete={() => delMk(selMarker)}
              onMove={() => { setTool(null); setMoving((v) => !v) }} onClose={() => { setMkSel(null); setMoving(false) }} />
          )}
          {master && <MarkerTools tool={tool} setTool={(t) => { setMoving(false); setTool(t) }} chars={chars} />}
          <Info data={data} g={g} node={node} onPick={pick} onFrom={(n) => setRa(n.id)} onTo={(n) => setRb(n.id)} onInterior={setInside} fog={fog} master={master} c={camp.c} save={camp.save} secret={node && secrets[stationOf(node)]} onLocal={(n, focus) => setLocal({ node: n, focus })} />
          <Planner data={data} g={g} fog={fog} a={ra} b={rb} setA={setRa} setB={setRb} boats={boats} setBoats={setBoats} result={result} stages={stages} stage={stage} onStage={goStage} name={nameOf} />
        </aside>
      </div>
      {local && <LocalMap node={local.node} focus={local.focus} data={data} g={g} master={master} secret={secrets[local.node.id]} art={data.art?.['castelo-de-clayman']}
        onClose={() => setLocal(null)} onRoute={(id) => { setRb(id); setLocal(null) }} />}
      {inside && <Interior it={inside} master={master} shown={camp.c.seen.includes(`int:${inside.id}`)} onShow={(v) => { const k = `int:${inside.id}`; const rest = camp.c.seen.filter((x) => x !== k); camp.save({ seen: v ? [...rest, k] : rest }) }} guests={camp.c.guests} onGuest={(i, v) => { const gs = [...camp.c.guests]; gs[i] = v; camp.save({ guests: gs }) }} onClose={() => setInside(null)} onGo={() => { const n = g.byId.get(inside.near); setInside(null); if (n) pick(n) }} />}
    </div>
  )
}
