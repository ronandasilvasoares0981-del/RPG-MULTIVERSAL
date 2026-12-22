import { useEffect, useMemo, useState } from 'react'

// Planta local gerada (porte do atlas original: mesma semente, mesmo desenho)
const seed = (n) => () => { n = (n * 16807) % 2147483647; return n / 2147483647 }
const COORDS = [[90, 220], [295, 192], [174, 95], [410, 88], [501, 210], [374, 311], [166, 320], [285, 64], [493, 311], [290, 344], [76, 60], [536, 112], [67, 310], [226, 240]]
const TONES = { astral: '#442b63', gelo: '#437e9b', mata: '#205f4d', ilha: '#297777', mar: '#134465', ceu: '#4b6599', monte: '#485a59', cidade: '#5b6250', areia: '#9b633a', rocha: '#524459' }
const RISK = ['', 'Baixo', 'Moderado', 'Alto', 'Severo', 'Extremo']

function build(node, secret) {
  const rand = seed(405 + (node.sid >= 57 ? node.sid + 1 : node.sid) * 712)
  const names = [...(node.stops || [])]
  if (secret) names.push(secret.title)
  const n = Math.min(names.length, COORDS.length)
  const points = COORDS.slice(0, n).map(([x, y]) => [Math.round(x + (rand() - 0.5) * 39), Math.round(y + (rand() - 0.5) * 36)])
  if (node.name === 'Dwargon' && n >= 8) { points[3] = [296, 310]; points[4] = [515, 195]; points[5] = [90, 104]; points[7] = [300, 58]; points[6] = [155, 330] }
  const deco = []
  for (let k = 0; k < 138; k++) deco.push([Math.floor(rand() * 520 + 33), Math.floor(rand() * 300 + 48), Math.round(rand() * 21 - 10)])
  const edges = []
  for (let j = 1; j < n; j++) {
    const [x, y] = points[j]
    const d = points.slice(0, j).map(([a, b]) => Math.hypot(x - a, y - b))
    edges.push([d.indexOf(Math.min(...d)), j])
  }
  if ((node.stops || []).length >= 6) edges.push([2, 3], [1, 5])
  const curves = edges.map(([a, b]) => {
    const [x, y] = points[a]; const [X, Y] = points[b]
    return { a, b, d: `M${x} ${y} Q${(x + X) / 2 + rand() * 35 - 15} ${(y + Y) / 2 + rand() * 44 - 22} ${X} ${Y}` }
  })
  return { names: names.slice(0, n), points, deco, edges, curves, secretIdx: secret ? n - 1 : -1 }
}

function Deco({ style, x, y, r }) {
  const sea = ['mar', 'ceu', 'ilha', 'astral'].includes(style)
  return (
    <g transform={`translate(${x} ${y}) rotate(${r})`} opacity=".46">
      {style === 'mata' ? <path d="M0 -16L-10 6H10Z" fill="#a6ca87" stroke="#0a3230" />
        : sea ? <path d="M-10 0Q0 -6 10 0" stroke="#8adadd" fill="none" />
        : ['monte', 'rocha', 'gelo', 'areia'].includes(style) ? <path d="M-12 8L0 -10L13 8L0 1Z" fill="#d7cbad" />
        : <rect width="15" height="10" rx="2" fill="#debe86" stroke="#332f28" />}
    </g>
  )
}

export function Floors({ master, start = 1, onBack }) {
  const [k, setK] = useState(start)
  const plan = useMemo(() => {
    const rng = seed(999 + k * 5323)
    const cells = [[0, 1]]; const paths = []
    for (let x = 1; x < 7; x++) { const y = Math.floor(rng() * 4); cells.push([x, y]); paths.push([x - 1, x]) }
    for (let j = 0; j < 3; j++) { const x = j * 2 + 1; const y = (cells[x][1] + 1 + Math.floor(rng() * 3)) % 4; paths.push([x, cells.length]); cells.push([x, y]) }
    const points = cells.map(([x, y]) => [55 + x * 82, 53 + y * 88])
    return { points, paths }
  }, [k])
  const theme = ['Raízes', 'Névoa', 'Pedra', 'Areia', 'Cinzas', 'Cristal', 'Gelo', 'Sombras', 'Estrelas', 'Dragão'][Math.floor((k - 1) / 10)]
  const boss = k % 10 === 0
  const labels = ['Entrada', '1', '2', '3', '4', '5', boss ? 'Chefe' : k === 100 ? 'Fim' : 'Saída', 'A', 'B', 'C']
  return (
    <div className="local-body">
      <div className="local-svg">
        <svg viewBox="0 0 600 370" width="100%" role="img" aria-label={`Andar ${k} do Labirinto de Ramiris`}>
          <rect width="600" height="370" fill="#101929" />
          {plan.paths.map(([a, b], i) => { const [x, y] = plan.points[a]; const [X, Y] = plan.points[b]; return <path key={i} d={`M${x} ${y} H${(x + X) / 2} V${Y} H${X}`} fill="none" stroke={b >= 7 ? '#679aaf' : '#eac681'} strokeWidth="7" /> })}
          {plan.points.map(([x, y], j) => (
            <g key={j}>
              <rect x={x - 36} y={y - 24} width="72" height="48" rx="9" fill={j === 6 && boss ? '#8e3742' : j >= 7 ? '#20405c' : '#524533'} stroke="#f6dda7" />
              <text x={x} y={y + 5} textAnchor="middle" fontSize="15" fill="white">{labels[j]}</text>
            </g>
          ))}
        </svg>
      </div>
      <div className="atlas-info">
        <h4 style={{ marginTop: 0 }}>Andar {k} de 100 · {theme}{boss ? ' · Guardião' : ''}</h4>
        <div className="row">
          <button type="button" className="btn small" disabled={k === 1} onClick={() => setK(k - 1)}>◀</button>
          <select value={k} onChange={(e) => setK(+e.target.value)} aria-label="Andar">{Array.from({ length: 100 }, (_, i) => <option key={i} value={i + 1}>Andar {i + 1}</option>)}</select>
          <button type="button" className="btn small" disabled={k === 100} onClick={() => setK(k + 1)}>▶</button>
        </div>
        <p>Siga o corredor dourado da entrada até {boss ? 'o guardião.' : 'a saída.'} A, B e C são salas opcionais.</p>
        {master && <p className="secret">◆ Mestre · A sala {['A', 'B', 'C'][k % 3]} guarda a pista. {['Há uma chave sob a soleira.', 'Um batedor oferece passagem em troca de água.', 'Pegadas revelam um alçapão.', 'O espelho indica uma passagem lateral.'][k % 4]}</p>}
        {onBack && <button type="button" className="btn small" onClick={onBack}>Voltar à planta de Tempest</button>}
      </div>
    </div>
  )
}

/** Janela da planta local de uma estação. */
export default function LocalMap({ node, data, g, secret, master, art, onClose, onRoute, focus }) {
  const L = useMemo(() => build(node, secret), [node, secret])
  const [sel, setSel] = useState(() => Math.max(0, L.names.indexOf(focus)))
  const [floor, setFloor] = useState(false)
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', k); document.body.classList.add('atlas-lock')
    return () => { removeEventListener('keydown', k); document.body.classList.remove('atlas-lock') }
  }, [onClose])
  const name = L.names[sel]
  const site = data.nodes.find((n) => n.name === name)
  const nb = (m) => [...(m.get(node.id) || [])].map((id) => g.byId.get(id)?.name).filter(Boolean).join(', ')
  const text = sel === L.secretIdx ? secret.body
    : site ? site.desc
    : sel === 0 ? `Linhas diretas para ${nb(g.rail)}.`
    : name.startsWith('Porto de ') ? `Travessias para ${nb(g.sea)}.`
    : `Ponto da campanha. Acesso por ${L.edges.filter((e) => e.includes(sel)).map((e) => L.names[e[0] === sel ? e[1] : e[0]]).filter((s, i) => L.names.indexOf(s) !== L.secretIdx).join(' ou ')}.`
  return (
    <div className="interior" role="dialog" aria-modal="true" aria-label={`Planta local: ${node.name}`}>
      <div className="interior-head">
        <h3>{floor ? 'Labirinto de Ramiris' : node.name}</h3>
        {!floor && <small className="muted">Risco {node.risk}/5 · {RISK[node.risk]}{node.lord ? ` · ${node.lord}` : ''} · {L.names[0]}</small>}
        <button type="button" className="btn small" onClick={onClose} aria-label="Fechar">✕</button>
      </div>
      {floor ? <Floors master={master} onBack={() => setFloor(false)} /> : (
        <div className="local-body">
          <div className="local-svg">
            <svg viewBox="0 0 600 400" width="100%" role="img" aria-label={`Planta de ${node.name}`}>
              <rect width="600" height="400" fill="#102b40" />
              <path d="M-20 84 Q98 -20 195 30 T400 14 Q600 18 580 220 Q640 411 385 380 T-10 339Z" fill={TONES[node.style] || '#5b6250'} stroke="#f1d094" strokeWidth="2" />
              {L.deco.map(([x, y, r], i) => <Deco key={i} style={node.style} x={x} y={y} r={r} />)}
              {L.curves.map((c, i) => {
                const sec = c.b === L.secretIdx
                return <g key={i}><path d={c.d} fill="none" stroke="#122633" strokeWidth="10" /><path d={c.d} fill="none" stroke={sec ? '#f4a5f7' : '#efd193'} strokeWidth="5" strokeDasharray={sec ? '7 6' : 'none'} /></g>
              })}
            </svg>
            {L.points.map(([x, y], i) => (
              <button key={i} type="button" className={'local-pt' + (i === sel ? ' on' : '') + (i === L.secretIdx ? ' secret-pt' : '')} style={{ left: `${x / 6}%`, top: `${y / 4}%` }} onClick={() => setSel(i)} title={L.names[i]} aria-label={L.names[i]}>{i + 1}</button>
            ))}
          </div>
          <div className="atlas-info">
            <h4 style={{ marginTop: 0 }} className={sel === L.secretIdx ? 'secret' : ''}>{name}</h4>
            <p>{text}</p>
            {name === 'Castelo de Clayman' && art && <img className="atlas-art" src={art} alt="Castelo de Clayman sobre o desfiladeiro de Jistav" />}
            <div className="row wrap">
              {name === 'Labirinto de Ramiris' && <button type="button" className="btn small primary" onClick={() => setFloor(true)}>Explorar os 100 andares</button>}
              {(site || sel === 0) && <button type="button" className="btn small" onClick={() => onRoute(site ? site.id : node.id)}>Traçar rota até aqui</button>}
            </div>
            <ol className="local-list">
              {L.names.map((n, i) => <li key={i}><button type="button" className={'linklike' + (i === sel ? ' on' : '') + (i === L.secretIdx ? ' secret' : '')} onClick={() => setSel(i)}>{n}</button></li>)}
            </ol>
          </div>
        </div>
      )}
    </div>
  )
}
