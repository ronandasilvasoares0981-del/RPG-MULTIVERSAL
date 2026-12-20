import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { charName, defaultData, uid } from './lib'
import { Empty, IconPicker, Modal, Section } from './ui'

/* ---------- Fichas ---------- */
function Fichas({ profile }) {
  const [list, setList] = useState([])
  const [filter, setFilter] = useState('todas')
  const [players, setPlayers] = useState([])
  const [shareFor, setShareFor] = useState(null)
  const [shared, setShared] = useState([])
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from('characters').select('id,owner_id,is_npc,data,master_data,photo_url').order('updated_at', { ascending: false }),
      supabase.from('profiles').select('id,display_name,email,role')
    ])
    setList(c.data || [])
    setPlayers(p.data || [])
  }, [])
  useEffect(() => { load() }, [load])

  const ownerName = (id) => players.find((p) => p.id === id)?.display_name || '—'

  const createNpc = async () => {
    const { data, error } = await supabase
      .from('characters')
      .insert({ owner_id: null, is_npc: true, data: { ...defaultData(''), name: 'Novo NPC' } })
      .select('id').single()
    if (error) return setErr(error.message)
    location.hash = '#/ficha/' + data.id
  }

  const del = async (c) => {
    if (!confirm(`Apagar a ficha de ${charName(c)}? Isso não tem volta.`)) return
    const { error } = await supabase.from('characters').delete().eq('id', c.id)
    if (error) return setErr(error.message)
    load()
  }

  const openShare = async (c) => {
    setShareFor(c)
    const { data } = await supabase.from('character_shares').select('user_id').eq('character_id', c.id)
    setShared((data || []).map((r) => r.user_id))
  }
  const toggleShare = async (userId) => {
    if (shared.includes(userId)) {
      await supabase.from('character_shares').delete().eq('character_id', shareFor.id).eq('user_id', userId)
      setShared(shared.filter((x) => x !== userId))
    } else {
      await supabase.from('character_shares').insert({ character_id: shareFor.id, user_id: userId })
      setShared([...shared, userId])
    }
  }

  const shown = list.filter((c) => (filter === 'todas' ? true : filter === 'npcs' ? c.is_npc : !c.is_npc))

  return (
    <Section title="Todas as fichas" right={<button className="btn primary" onClick={createNpc}>+ Novo NPC</button>}>
      {err && <p className="notice">{err}</p>}
      <div className="tabs sub">
        {[['todas', 'Todas'], ['players', 'Players'], ['npcs', 'NPCs']].map(([k, l]) => (
          <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      {shown.length === 0 && <Empty>Nenhuma ficha.</Empty>}
      {shown.map((c) => (
        <div key={c.id} className="skill">
          <div className="avatar" style={c.photo_url ? { backgroundImage: `url(${c.photo_url})` } : null}>{!c.photo_url && '🛡'}</div>
          <div className="grow">
            <b>{charName(c)}</b>{c.is_npc && <span className="badge">NPC</span>}
            <div className="muted small">
              {[c.data?.race, c.data?.class].filter(Boolean).join(' · ') || '—'} · Nv {c.master_data?.level ?? 1}
              {!c.is_npc && ` · player: ${ownerName(c.owner_id)}`}
            </div>
          </div>
          <div className="col">
            <a className="btn small" href={'#/ficha/' + c.id}>Abrir</a>
            {c.is_npc && <button className="btn small" onClick={() => openShare(c)}>Compartilhar</button>}
            <button className="btn small danger" onClick={() => del(c)}>Apagar</button>
          </div>
        </div>
      ))}
      {shareFor && (
        <Modal onClose={() => setShareFor(null)}>
          <h3>Compartilhar {charName(shareFor)}</h3>
          <p className="muted small">Os marcados enxergam o NPC (só leitura). Só você edita.</p>
          {players.filter((p) => p.id !== profile.id).length === 0 && <Empty>Nenhum player cadastrado.</Empty>}
          {players.filter((p) => p.id !== profile.id).map((p) => (
            <label key={p.id} className="check">
              <input type="checkbox" checked={shared.includes(p.id)} onChange={() => toggleShare(p.id)} />
              {p.display_name || p.email}
            </label>
          ))}
        </Modal>
      )}
    </Section>
  )
}

/* ---------- Rolagens ---------- */
function Rolagens() {
  const [rolls, setRolls] = useState([])
  const [names, setNames] = useState({})
  const load = useCallback(async () => {
    const { data } = await supabase.from('rolls').select('*').order('created_at', { ascending: false }).limit(100)
    setRolls(data || [])
    const ids = [...new Set((data || []).map((r) => r.character_id))]
    if (ids.length) {
      const { data: cs } = await supabase.from('characters').select('id,data').in('id', ids)
      setNames(Object.fromEntries((cs || []).map((c) => [c.id, charName(c)])))
    }
  }, [])
  useEffect(() => {
    load()
    const ch = supabase.channel('rolls-all').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rolls' }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load])

  return (
    <Section title="Histórico de dados (ao vivo)">
      {rolls.length === 0 && <Empty>Ninguém rolou ainda.</Empty>}
      {rolls.map((r) => (
        <div key={r.id} className="roll">
          <b>{names[r.character_id] || '…'}</b> rolou <b>{r.total}</b> <span className="muted">{r.expr}</span>{' '}
          <span className="small">[{(r.detail?.dice || []).join(', ')}]</span>
          {r.label && <em> — {r.label}</em>}
          <span className="muted small right">{new Date(r.created_at).toLocaleString('pt-BR')}</span>
        </div>
      ))}
    </Section>
  )
}

/* ---------- Cartas ---------- */
const TYPES = [['nada', 'Nada'], ['buff', 'Buff'], ['debuff', 'Debuff'], ['magia', 'Magia'], ['passiva', 'Passiva'], ['estilo', 'Estilo de luta']]

function OutcomeRow({ o, onChange, onRemove }) {
  const set = (k, v) => onChange({ ...o, [k]: v })
  const isSkill = ['magia', 'passiva', 'estilo'].includes(o.type)
  const hasName = o.type !== 'nada'
  return (
    <div className="outcome">
      <div className="row wrap">
        <select value={o.type} onChange={(e) => onChange({ ...o, type: e.target.value, icon: '' })}>
          {TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input placeholder="Texto do resultado" value={o.label || ''} onChange={(e) => set('label', e.target.value)} />
        <label className="inline">peso
          <input type="number" min="0" style={{ width: 70 }} value={o.weight ?? 1} onChange={(e) => set('weight', Math.max(0, Number(e.target.value) || 0))} />
        </label>
        <button className="btn small danger" onClick={onRemove}>✕</button>
      </div>
      {hasName && (
        <div className="stack tight">
          <input placeholder={isSkill ? 'Nome da skill' : 'Nome do efeito'} value={o.name || ''} onChange={(e) => set('name', e.target.value)} />
          {(o.type === 'buff' || o.type === 'debuff') && <IconPicker kind={o.type} value={o.icon || ''} onChange={(v) => set('icon', v)} />}
          <textarea rows={2} placeholder="Descrição" value={o.description || ''} onChange={(e) => set('description', e.target.value)} />
          {isSkill && (
            <div className="row wrap">
              {o.type !== 'passiva' && <input placeholder="Custo de Stamina" value={o.cost || ''} onChange={(e) => set('cost', e.target.value)} />}
              {o.type !== 'passiva' && <input placeholder="Dano" value={o.damage || ''} onChange={(e) => set('damage', e.target.value)} />}
              {o.type === 'magia' && <input placeholder="Alcance" value={o.range || ''} onChange={(e) => set('range', e.target.value)} />}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Cartas() {
  const [cards, setCards] = useState([])
  const [edit, setEdit] = useState(null)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    const { data } = await supabase.from('cards').select('*').order('position')
    setCards(data || [])
  }, [])
  useEffect(() => { load() }, [load])

  const save = async () => {
    const row = { name: edit.name.trim() || 'Carta sem nome', description: edit.description, position: edit.position ?? cards.length + 1, outcomes: edit.outcomes }
    const q = edit.id ? supabase.from('cards').update(row).eq('id', edit.id) : supabase.from('cards').insert(row)
    const { error } = await q
    if (error) return setErr(error.message)
    setEdit(null); setErr(''); load()
  }
  const del = async (c) => {
    if (!confirm('Apagar a carta ' + c.name + '? Os sorteios dela também somem.')) return
    await supabase.from('cards').delete().eq('id', c.id)
    load()
  }
  const totalW = (edit?.outcomes || []).reduce((a, o) => a + (o.weight ?? 1), 0)

  if (edit) {
    return (
      <Section title={edit.id ? 'Editar carta' : 'Nova carta'}>
        <div className="stack">
          <input placeholder="Nome da carta" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <textarea rows={2} placeholder="Descrição" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
          <h4>Possibilidades do sorteio</h4>
          {edit.outcomes.map((o, i) => (
            <div key={i}>
              <OutcomeRow o={o} onChange={(n) => setEdit({ ...edit, outcomes: edit.outcomes.map((x, j) => (j === i ? n : x)) })}
                onRemove={() => setEdit({ ...edit, outcomes: edit.outcomes.filter((_, j) => j !== i) })} />
              <div className="muted small">chance ≈ {totalW > 0 ? Math.round(((o.weight ?? 1) * 100) / totalW) : 0}%</div>
            </div>
          ))}
          <button className="btn" onClick={() => setEdit({ ...edit, outcomes: [...edit.outcomes, { type: 'nada', label: '', weight: 1 }] })}>+ Possibilidade</button>
          {err && <p className="notice">{err}</p>}
          <div className="row">
            <button className="btn primary" onClick={save}>Salvar carta</button>
            <button className="btn" onClick={() => { setEdit(null); setErr('') }}>Cancelar</button>
          </div>
        </div>
      </Section>
    )
  }

  return (
    <Section title="Cartas" right={<button className="btn primary" onClick={() => setEdit({ name: '', description: '', outcomes: [{ type: 'nada', label: 'Nada acontece', weight: 1 }] })}>+ Nova carta</button>}>
      {cards.length === 0 && <Empty>Nenhuma carta criada.</Empty>}
      {cards.map((c) => (
        <div key={c.id} className="skill">
          <div className="grow">
            <b>{c.name}</b>
            <div className="muted small">{c.outcomes.length} possibilidade(s): {[...new Set(c.outcomes.map((o) => o.type))].join(', ')}</div>
          </div>
          <div className="col">
            <button className="btn small" onClick={() => setEdit({ ...c, outcomes: c.outcomes.map((o) => ({ ...o })) })}>Editar</button>
            <button className="btn small danger" onClick={() => del(c)}>Apagar</button>
          </div>
        </div>
      ))}
      <p className="muted small">Para dar um sorteio a um player, abra a ficha dele → Skills → Cartas → Liberar sorteio.</p>
    </Section>
  )
}

/* ---------- Jogadores ---------- */
function Jogadores({ profile }) {
  const [list, setList] = useState([])
  const load = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('*').order('created_at')
    setList(data || [])
  }, [])
  useEffect(() => { load() }, [load])
  const setRole = async (p, role) => {
    if (!confirm(`Tornar ${p.display_name || p.email} ${role === 'master' ? 'MESTRE' : 'player'}?`)) return
    await supabase.from('profiles').update({ role }).eq('id', p.id)
    load()
  }
  return (
    <Section title="Contas">
      {list.map((p) => (
        <div key={p.id} className="skill">
          <div className="grow"><b>{p.display_name}</b> <span className="muted small">{p.email}</span></div>
          <span className="badge">{p.role}</span>
          {p.id !== profile.id && (
            <button className="btn small" onClick={() => setRole(p, p.role === 'master' ? 'player' : 'master')}>
              {p.role === 'master' ? 'Tirar mestre' : 'Tornar mestre'}
            </button>
          )}
        </div>
      ))}
    </Section>
  )
}

export default function MasterPanel({ profile, online }) {
  const [tab, setTab] = useState('fichas')
  if (!online) return <p className="notice">O painel do mestre precisa de internet.</p>
  return (
    <div>
      <h2>Painel do Mestre</h2>
      <div className="tabs">
        {[['fichas', 'Fichas'], ['rolagens', 'Dados'], ['cartas', 'Cartas'], ['contas', 'Contas']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'fichas' && <Fichas profile={profile} />}
      {tab === 'rolagens' && <Rolagens />}
      {tab === 'cartas' && <Cartas />}
      {tab === 'contas' && <Jogadores profile={profile} />}
    </div>
  )
}
