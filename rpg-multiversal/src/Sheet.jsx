import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { cacheGet, cacheSet } from './lib'
import FichaTab from './tabs/FichaTab'
import SistemaTab from './tabs/SistemaTab'
import SkillsTab from './tabs/SkillsTab'
import ItensTab from './tabs/ItensTab'
import DadosTab from './tabs/DadosTab'
import CartaoTab from './tabs/CartaoTab'

const TABS = [
  ['ficha', 'Ficha', 's-geral'],
  ['sistema', 'Sistema', 's-sistema'],
  ['skills', 'Skills', 's-skills'],
  ['itens', 'Itens', 'm-inventario'],
  ['dados', 'Dados', 's-dados'],
  ['cartao', 'Cartão', 's-cartao']
]

export default function Sheet({ id, profile, online }) {
  const [char, setChar] = useState(null)
  const [effects, setEffects] = useState([])
  const [draws, setDraws] = useState([])
  const [tab, setTab] = useState('ficha')
  const [status, setStatus] = useState('')
  const [notFound, setNotFound] = useState(false)
  const pending = useRef({})
  const timer = useRef(null)
  const ver = useRef(0)
  const charRef = useRef(null)

  const isMaster = profile.role === 'master'
  const isOwner = !!char && char.owner_id === profile.id
  const canEdit = online && !!char && (isMaster || (isOwner && !char.is_npc))
  const master = online && isMaster

  const reloadLists = useCallback(async () => {
    const [e, d] = await Promise.all([
      supabase.from('effects').select('*').eq('character_id', id).order('created_at'),
      supabase.from('card_draws').select('*, cards(name)').eq('character_id', id).order('created_at', { ascending: false })
    ])
    setEffects(e.data || [])
    setDraws(d.data || [])
  }, [id])

  const load = useCallback(async () => {
    if (!navigator.onLine) {
      const c = cacheGet('sheet:' + id)
      if (!c) return setNotFound(true)
      charRef.current = c.char
      ver.current = c.char.version
      setChar(c.char); setEffects(c.effects); setDraws(c.draws)
      return
    }
    const [c, e, d] = await Promise.all([
      supabase.from('characters').select('*').eq('id', id).maybeSingle(),
      supabase.from('effects').select('*').eq('character_id', id).order('created_at'),
      supabase.from('card_draws').select('*, cards(name)').eq('character_id', id).order('created_at', { ascending: false })
    ])
    if (!c.data) return setNotFound(true)
    charRef.current = c.data
    ver.current = c.data.version
    pending.current = {}
    setChar(c.data); setEffects(e.data || []); setDraws(d.data || [])
  }, [id])

  useEffect(() => { load() }, [load])

  // guarda uma cópia para o modo offline (só leitura)
  useEffect(() => {
    if (char && online) cacheSet('sheet:' + id, { char, effects, draws })
  }, [char, effects, draws, online, id])

  // tempo real
  useEffect(() => {
    if (!online) return
    const ch = supabase
      .channel('sheet-' + id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'characters', filter: 'id=eq.' + id }, (p) => {
        if (p.new.version > ver.current && !Object.keys(pending.current).length && !timer.current) {
          charRef.current = p.new
          ver.current = p.new.version
          setChar(p.new)
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'effects', filter: 'character_id=eq.' + id }, reloadLists)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'card_draws', filter: 'character_id=eq.' + id }, reloadLists)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [id, online, reloadLists])

  // salvamento automático com bloqueio otimista (coluna "version")
  const save = useCallback(async () => {
    timer.current = null
    const cols = pending.current
    if (!Object.keys(cols).length) return
    pending.current = {}
    setStatus('Salvando…')
    const { data, error } = await supabase
      .from('characters')
      .update(cols)
      .eq('id', id)
      .eq('version', ver.current)
      .select()
      .maybeSingle()
    if (error) {
      setStatus('⚠ ' + error.message)
      await load()
      return
    }
    if (!data) {
      setStatus('⚠ A ficha mudou em outro lugar — recarregada')
      await load()
      return
    }
    ver.current = data.version
    if (!Object.keys(pending.current).length) setStatus('Salvo ✓')
  }, [id, load])

  useEffect(() => () => { clearTimeout(timer.current); save() }, [save])

  const setCol = (col, val) => {
    const cur = charRef.current
    const next = { ...cur, [col]: typeof val === 'function' ? val(cur[col]) : val }
    charRef.current = next
    setChar(next)
    pending.current[col] = next[col]
    clearTimeout(timer.current)
    timer.current = setTimeout(save, 700)
    setStatus('Editando…')
  }

  if (notFound) return <p className="notice">Ficha não encontrada (ou você não tem acesso a ela).</p>
  if (!char) return <p className="muted">Carregando ficha…</p>

  const ctx = { char, setCol, canEdit, master, isMaster, isOwner, online, effects, draws, profile, reload: load, reloadLists }
  const d = char.data || {}

  return (
    <div>
      <div className="sheet-head panel">
        <div className="avatar big" style={char.photo_url ? { backgroundImage: `url(${char.photo_url})` } : null}>{!char.photo_url && '🛡'}</div>
        <div className="grow">
          <h2 style={{ margin: 0 }}>{d.name || 'Sem nome'}{char.is_npc && <span className="badge">NPC</span>}</h2>
          <div className="muted">{[d.race, d.class].filter(Boolean).join(' · ') || 'Preencha raça e classe'} · Nv {char.master_data?.level ?? 1}</div>
          {!canEdit && <div className="muted small">{online ? 'Somente leitura' : 'Offline — somente leitura'}</div>}
        </div>
        <div className="status">{status}</div>
      </div>
      <div className="tabs">
        {TABS.map(([k, l, ico]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            <img className="tab-ico" src={`/ui/${ico}.webp`} alt="" />{l}
          </button>
        ))}
      </div>
      {tab === 'ficha' && <FichaTab ctx={ctx} />}
      {tab === 'sistema' && <SistemaTab ctx={ctx} />}
      {tab === 'skills' && <SkillsTab ctx={ctx} />}
      {tab === 'itens' && <ItensTab ctx={ctx} />}
      {tab === 'dados' && <DadosTab ctx={ctx} />}
      {tab === 'cartao' && <CartaoTab ctx={ctx} />}
    </div>
  )
}
