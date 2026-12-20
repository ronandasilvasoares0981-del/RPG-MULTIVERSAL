import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Viewport from './Viewport'
import { buildGraph, duration, route } from './route'

const RISK = ['', 'Baixo', 'Moderado', 'Alto', 'Severo', 'Extremo']
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

let cache = null
const loadAtlas = () => (cache ||= fetch('/atlas/atlas.json').then((r) => { if (!r.ok) throw new Error('Não consegui carregar o atlas'); return r.json() }).catch((e) => { cache = null; throw e }))

export const goAtlas = (world, node) => { location.hash = `#/mapa/${world}${node ? `/${node}` : ''}` }

function Layers({ data, g, world, layers, sel, deep, path }) {
  const pts = useMemo(() => {
    const inWorld = new Set(data.nodes.filter((n) => n.world === world).map((n) => n.id))
    const seg = (edges) => edges.filter(([a, b]) => inWorld.has(a) && inWorld.has(b)).map(([a, b]) => [g.byId.get(a), g.byId.get(b)])
    return { rail: seg(data.rail), sea: seg(data.sea) }
  }, [data, g, world])
  const onPath = new Set(path.map((l) => `${l.a}|${l.b}`))
  const hot = (a, b) => onPath.has(`${a.id}|${b.id}`) || onPath.has(`${b.id}|${a.id}`)
  const line = (a, b, cls) => <line key={`${a.id}${b.id}${cls}`} className={cls} x1={a.x * 10} y1={a.y * 5} x2={b.x * 10} y2={b.y * 5} vectorEffect="non-scaling-stroke" />
  return (
    <svg className="atlas-lines" viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">
      {layers.rail && pts.rail.map(([a, b]) => line(a, b, 'rail'))}
      {layers.sea && pts.sea.map(([a, b]) => line(a, b, 'sea'))}
      {[...pts.rail, ...pts.sea].filter(([a, b]) => hot(a, b)).map(([a, b]) => line(a, b, 'hot'))}
    </svg>
  )
}

function Pins({ data, world, layers, sel, onPick, deep, path }) {
  const pathIds = new Set(path.flatMap((l) => [l.a, l.b]))
  return (
    <>
      {data.nodes.filter((n) => n.world === world).map((n) => {
        const isSel = sel?.id === n.id
        const related = sel && (n.parent === sel.id || sel.parent === n.id || sel.parent === n.parent)
        if (n.kind !== 'local' && !deep && !isSel && !related) return null
        const sub = n.kind !== 'local'
        return (
          <button
            key={n.id}
            type="button"
            className={`pin ${sub ? 'sub' : ''} ${isSel ? 'on' : ''} ${pathIds.has(n.id) ? 'route' : ''} risk${layers.risk ? n.risk || 0 : 0}`}
            style={{ left: `${n.x}%`, top: `${n.y}%` }}
            onClick={() => onPick(n)}
            aria-label={`${n.name}${n.lord && layers.lords ? `, ${n.lord}` : ''}`}
            aria-pressed={isSel}
          >
            <i className="pin-dot" />
            <span className="pin-label">
              <b>{n.name}</b>
              {layers.lords && n.lord && <em>{n.lord}</em>}
              {layers.risk && n.risk ? <small>R{n.risk}</small> : null}
            </span>
          </button>
        )
      })}
    </>
  )
}

function Info({ data, g, node, onPick, onFrom, onTo }) {
  if (!node) {
    return (
      <div className="atlas-info">
        <h3>Atlas</h3>
        <p className="muted">Toque num local do mapa ou use a busca. Arraste para mover e use a pinça ou a roda do mouse para ampliar. Toque duas vezes para dar zoom.</p>
      </div>
    )
  }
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

function Planner({ data, g, a, b, setA, setB, boats, setBoats, result }) {
  const opts = data.worlds.map((w) => (
    <optgroup key={w.id} label={w.name}>
      {data.nodes.filter((n) => n.world === w.id).sort((x, y) => x.name.localeCompare(y.name, 'pt')).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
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
          <strong>{result.km} km · {duration(result.min)}</strong>
          <ol>
            {result.legs.map((l, i) => (
              <li key={i}>
                <span className="chip">{l.mode}</span>{' '}
                {l.local ? l.text : `${g.byId.get(l.a).name} → ${g.byId.get(l.b).name}`}
                {!l.local && <small className="muted"> · {l.km} km · {duration(l.min)}</small>}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  )
}

export default function AtlasPage({ world: worldParam, node: nodeParam }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [layers, setLayers] = useState({ rail: true, sea: false, lords: true, risk: false })
  const [deep, setDeep] = useState(false)
  const [full, setFull] = useState(false)
  const [q, setQ] = useState('')
  const [ra, setRa] = useState('')
  const [rb, setRb] = useState('')
  const [boats, setBoats] = useState(false)
  const [ready, setReady] = useState(false)
  const vp = useRef(null)

  useEffect(() => { loadAtlas().then(setData).catch((e) => setErr(e.message)) }, [])
  const g = useMemo(() => (data ? buildGraph(data) : null), [data])

  const world = data ? (data.worlds.find((w) => w.id === worldParam) || data.worlds[0]).id : null
  const node = g && nodeParam && g.byId.get(nodeParam)?.world === world ? g.byId.get(nodeParam) : null
  const result = useMemo(() => (g && ra && rb && ra !== rb ? route(g, ra, rb, boats) : undefined), [g, ra, rb, boats])
  const path = useMemo(() => (result ? result.legs.filter((l) => !l.local) : []), [result])

  // ao trocar de mundo/local: reinicia o zoom ou centraliza no local
  useEffect(() => {
    setReady(false)
  }, [world])
  useEffect(() => {
    if (!ready || !vp.current) return
    if (node) vp.current.focus(node.x, node.y, node.kind === 'local' ? 2 : 2.8)
    else vp.current.reset()
  }, [ready, world, node?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!full) return undefined
    const k = (e) => { if (e.key === 'Escape') setFull(false) }
    addEventListener('keydown', k)
    document.body.classList.add('atlas-lock')
    return () => { removeEventListener('keydown', k); document.body.classList.remove('atlas-lock') }
  }, [full])

  const onZoom = useCallback((k) => setDeep((d) => (d === k >= 1.8 ? d : k >= 1.8)), [])

  const found = useMemo(() => {
    const s = norm(q.trim())
    if (!data || s.length < 2) return []
    return data.nodes
      .filter((n) => norm(`${n.name} ${n.keywords} ${n.lord} ${(n.spots || []).join(' ')}`).includes(s))
      .sort((a, b) => Number(norm(b.name).startsWith(s)) - Number(norm(a.name).startsWith(s)) || a.name.localeCompare(b.name, 'pt'))
      .slice(0, 8)
  }, [data, q])

  if (err) return <p className="notice">{err}</p>
  if (!data) return <p className="muted">Carregando o atlas…</p>

  const w = data.worlds.find((x) => x.id === world)
  const pick = (n) => { setQ(''); goAtlas(n.world, n.id) }
  const toggle = (k) => setLayers((l) => ({ ...l, [k]: !l[k] }))

  return (
    <div className={`atlas${full ? ' atlas-full' : ''}`}>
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
        <div className="atlas-worlds" role="tablist" aria-label="Mundos">
          {data.worlds.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={x.id === world} className={x.id === world ? 'on' : ''}
              onMouseEnter={() => { new Image().src = x.image }} onFocus={() => { new Image().src = x.image }} onClick={() => goAtlas(x.id)}>{x.name}</button>
          ))}
        </div>
      </div>

      <div className="atlas-main">
        <div className="atlas-map">
          <Viewport key={world} ref={vp} onZoom={onZoom} className="atlas-vp">
            <img src={w.image} alt={`Mapa ilustrado: ${w.name}`} width="1774" height="887" draggable="false" onLoad={() => setReady(true)} className="atlas-img" />
            <Layers data={data} g={g} world={world} layers={layers} sel={node} deep={deep} path={path} />
            <Pins data={data} world={world} layers={layers} sel={node} onPick={pick} deep={deep} path={path} />
          </Viewport>
          <div className="atlas-tools" role="group" aria-label="Controles do mapa">
            <button type="button" className="btn small" onClick={() => vp.current?.zoomBy(1.5)} aria-label="Aproximar">＋</button>
            <button type="button" className="btn small" onClick={() => vp.current?.zoomBy(1 / 1.5)} aria-label="Afastar">－</button>
            <button type="button" className="btn small" onClick={() => vp.current?.reset()} aria-label="Ver o mapa inteiro">⤢</button>
            <button type="button" className="btn small" onClick={() => setFull((f) => !f)} aria-label={full ? 'Sair da tela cheia' : 'Tela cheia'}>{full ? '✕' : '⛶'}</button>
          </div>
          <div className="atlas-layers">
            {[['rail', 'Trilhos'], ['sea', 'Mar'], ['lords', 'Domínios'], ['risk', 'Risco']].map(([k, l]) => (
              <label key={k} className={layers[k] ? 'on' : ''}><input type="checkbox" checked={layers[k]} onChange={() => toggle(k)} />{l}</label>
            ))}
          </div>
        </div>

        <aside className="atlas-side">
          <Info data={data} g={g} node={node} onPick={pick} onFrom={(n) => setRa(n.id)} onTo={(n) => setRb(n.id)} />
          <Planner data={data} g={g} a={ra} b={rb} setA={setRa} setB={setRb} boats={boats} setBoats={setBoats} result={result} />
        </aside>
      </div>
    </div>
  )
}
