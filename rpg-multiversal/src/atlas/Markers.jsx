import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'

export const MARKER_KINDS = [
  ['tesouro', 'Tesouro', '💰'],
  ['caverna', 'Caverna', '🕳️'],
  ['masmorra', 'Masmorra', '🏰'],
  ['perigo', 'Perigo', '⚠️'],
  ['missao', 'Missão', '❗'],
  ['acampamento', 'Acampamento', '⛺'],
  ['portal', 'Portal', '🌀'],
  ['nota', 'Nota', '📌']
]
const kindOf = (k) => MARKER_KINDS.find(([id]) => id === k) || MARKER_KINDS[MARKER_KINDS.length - 1]

/** Marcadores de um mundo, em tempo real. */
export function useMarkers(world) {
  const [list, setList] = useState([])
  const [err, setErr] = useState('')
  const load = useCallback(() => {
    if (!world) return
    supabase.from('map_markers').select('*').eq('world', world).order('created_at').then(({ data, error }) => {
      if (error) setErr(/map_markers/.test(error.message) ? 'Rode sql/migracao-mapa.sql no Supabase para ativar os marcadores.' : error.message)
      else { setErr(''); setList(data || []) }
    })
  }, [world])
  useEffect(() => {
    load()
    const ch = supabase.channel('markers-' + world)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'map_markers' }, () => load())
      // entrar/sair de uma party muda quem aparece no mapa
      .on('postgres_changes', { event: '*', schema: 'public', table: 'party_members' }, () => load())
      .subscribe((s) => { if (s === 'SUBSCRIBED') load() })
    const wake = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', wake)
    return () => { document.removeEventListener('visibilitychange', wake); supabase.removeChannel(ch) }
  }, [world, load])
  return { list, setList, err, setErr, load }
}

/** Camada desenhada dentro do mapa (acompanha o zoom). */
export function MarkerLayer({ list, selId, onSelect, placing, onPlace }) {
  const click = (e) => {
    if (!placing) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))
    const y = Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100))
    onPlace(Math.round(x * 100) / 100, Math.round(y * 100) / 100)
  }
  return (
    <div className={'mk-layer' + (placing ? ' placing' : '')} onClick={click}>
      {list.map((m) => {
        const [, name, icon] = kindOf(m.kind)
        const isPlayer = m.kind === 'player'
        return (
          <button key={m.id} type="button"
            className={`mk ${isPlayer ? 'mk-player' : 'mk-' + m.kind}${selId === m.id ? ' on' : ''}${m.visible ? '' : ' hidden-mk'}`}
            style={{ left: `${m.x}%`, top: `${m.y}%` }}
            onClick={(e) => { e.stopPropagation(); onSelect(m) }}
            aria-label={`${isPlayer ? 'Personagem' : name}: ${m.label || name}${m.visible ? '' : ' (oculto)'}`}>
            {isPlayer
              ? <span className="mk-face" style={m.photo_url ? { backgroundImage: `url(${m.photo_url})` } : null}>{!m.photo_url && (m.label || '?').slice(0, 1).toUpperCase()}</span>
              : <span className="mk-ico">{icon}</span>}
            <span className="mk-label">{m.label || name}{m.visible ? '' : ' 👁‍🗨'}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Detalhe de um marcador (todos veem; o mestre edita). */
export function MarkerInfo({ m, master, onChange, onDelete, onMove, moving, onClose }) {
  const [, name, icon] = kindOf(m.kind)
  const isPlayer = m.kind === 'player'
  return (
    <div className="atlas-info mk-info">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3>{isPlayer ? '🧭' : icon} {m.label || name}</h3>
        <button type="button" className="btn small" onClick={onClose} aria-label="Fechar">✕</button>
      </div>
      <span className="chip">{isPlayer ? 'Personagem' : name}</span>{' '}
      {!m.visible && <span className="chip">Oculto dos players</span>}
      {master ? (
        <div className="stack" style={{ marginTop: 10 }}>
          {!isPlayer && (
            <label className="field"><span>Tipo</span>
              <select value={m.kind} onChange={(e) => onChange({ kind: e.target.value })}>
                {MARKER_KINDS.map(([k, l, i]) => <option key={k} value={k}>{i} {l}</option>)}
              </select>
            </label>
          )}
          <label className="field"><span>Nome</span>
            <input defaultValue={m.label} key={m.id + 'l'} onBlur={(e) => e.target.value !== m.label && onChange({ label: e.target.value })} />
          </label>
          <label className="field"><span>Anotação</span>
            <textarea rows={3} defaultValue={m.note} key={m.id + 'n'} onBlur={(e) => e.target.value !== m.note && onChange({ note: e.target.value })} />
          </label>
          <label className="check"><input type="checkbox" checked={m.visible} onChange={(e) => onChange({ visible: e.target.checked })} /><span>Visível para os players</span></label>
          <div className="row wrap">
            <button type="button" className={'btn small' + (moving ? ' primary' : '')} onClick={onMove}>{moving ? 'Toque no novo lugar…' : 'Mover'}</button>
            <button type="button" className="btn small danger" onClick={onDelete}>Remover</button>
          </div>
        </div>
      ) : (m.note ? <p>{m.note}</p> : null)}
    </div>
  )
}

/** Barra de ferramentas do mestre: escolher o que colocar no mapa. */
export function MarkerTools({ tool, setTool, chars }) {
  return (
    <div className="atlas-info mk-tools">
      <h4 style={{ marginTop: 0 }}>Marcar no mapa</h4>
      <p className="muted small">Escolha o que colocar e toque no mapa. Personagem já colocado em outro lugar é movido.</p>
      <div className="mk-grid">
        {MARKER_KINDS.map(([k, l, i]) => (
          <button key={k} type="button" className={'btn small' + (tool?.kind === k ? ' primary' : '')} onClick={() => setTool(tool?.kind === k ? null : { kind: k })}>{i} {l}</button>
        ))}
      </div>
      <label className="field" style={{ marginTop: 10 }}><span>Ícone de personagem</span>
        <select value={tool?.kind === 'player' ? tool.char.id : ''} onChange={(e) => {
          const c = chars.find((x) => x.id === e.target.value)
          setTool(c ? { kind: 'player', char: c } : null)
        }}>
          <option value="">Escolher personagem…</option>
          {chars.map((c) => <option key={c.id} value={c.id}>{c.data?.name || 'Sem nome'}{c.is_npc ? ' (NPC)' : ''}</option>)}
        </select>
      </label>
      {tool && <p className="notice small" style={{ marginTop: 8 }}>Toque no mapa para colocar <b>{tool.kind === 'player' ? tool.char.data?.name : kindOf(tool.kind)[1]}</b>. <button type="button" className="btn small" onClick={() => setTool(null)}>Cancelar</button></p>}
    </div>
  )
}
