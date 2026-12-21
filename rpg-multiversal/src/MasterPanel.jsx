import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { charName, defaultData, uid, classText, npcType, NPC_TYPES, ATTR_GROUPS } from './lib'
import { Empty, Modal, NpcBadge, Section } from './ui'
import { BARS, attrBonus, effectiveBars } from './bars'
import CardEditor from './CardEditor'
import MasterShop from './MasterShop'
import MasterStatus from './MasterStatus'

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

  const createNpc = async (type = 'npc') => {
    const label = NPC_TYPES.find(([k]) => k === type)?.[1] || 'NPC'
    const { data, error } = await supabase
      .from('characters')
      .insert({ owner_id: null, is_npc: true, data: { ...defaultData(''), name: `Novo ${label}` }, master_data: { npc_type: type } })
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

  const shown = list.filter((c) => (filter === 'todas' ? true : filter === 'players' ? !c.is_npc : npcType(c) === filter))

  return (
    <Section title="Todas as fichas" right={(
      <div className="row wrap">
        <button className="btn primary" onClick={() => createNpc('npc')}>+ NPC</button>
        <button className="btn npc-btn-monstro" onClick={() => createNpc('monstro')}>+ Monstro</button>
        <button className="btn npc-btn-boss" onClick={() => createNpc('boss')}>+ Boss</button>
      </div>
    )}>
      {err && <p className="notice">{err}</p>}
      <div className="tabs sub">
        {[['todas', 'Todas'], ['players', 'Players'], ['npc', 'NPCs'], ['monstro', 'Monstros'], ['boss', 'Bosses']].map(([k, l]) => (
          <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      {shown.length === 0 && <Empty>Nenhuma ficha.</Empty>}
      {shown.map((c) => (
        <div key={c.id} className="skill">
          <div className="avatar" style={c.photo_url ? { backgroundImage: `url(${c.photo_url})` } : null}>{!c.photo_url && '🛡'}</div>
          <div className="grow">
            <b>{charName(c)}</b><NpcBadge c={c} />
            <div className="muted small">
              {[c.data?.race, classText(c.data, c.master_data)].filter(Boolean).join(' · ') || '—'} · Nv {c.master_data?.level ?? 1}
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
          <span className="small">{r.detail?.text || (r.detail?.dice ? `[${r.detail.dice.join(', ')}]` : '')}</span>{r.detail?.crit && <em> {r.detail.crit === 'crit' ? 'CRÍTICO' : 'FALHA CRÍTICA'}</em>}
          {r.label && <em> — {r.label}</em>}
          <span className="muted small right">{new Date(r.created_at).toLocaleString('pt-BR')}</span>
        </div>
      ))}
    </Section>
  )
}

const bar = (c, k) => ({ cur: Number(c?.bars?.[k]?.cur) || 0, max: Number(c?.bars?.[k]?.max) || 100 })

/* ---------- Combate ---------- */
/** Status e substatus de um combatente (só o mestre vê o painel de combate). */
function CombatStats({ c, effects }) {
  const attrs = c.data?.attrs || {}
  const bonus = attrBonus(effects)
  const totals = c.data?.totals || {}
  const m = c.master_data || {}
  const fx = effects.filter((e) => e.name)
  return (
    <div className="cstats">
      <div className="cstats-top">
        <span className="chip">Nv {m.level ?? 1}</span>
        {m.class_level ? <span className="chip">Classe {m.class_level}</span> : null}
        {m.guild_rank ? <span className="chip">Guilda {m.guild_rank}</span> : null}
        {fx.map((e) => <span key={e.id} className={`chip fx-chip ${e.kind === 'debuff' ? 'down' : 'up'}`} title={e.description || ''}>{e.kind === 'debuff' ? '▼' : '▲'} {e.name}</span>)}
      </div>
      <div className="cstats-groups">
        {ATTR_GROUPS.map((g) => {
          const sum = g.fields.reduce((a, [k]) => a + (Number(attrs[k]) || 0) + (bonus[k] || 0), 0)
          return (
            <div key={g.icon} className="cgroup">
              <div className="cgroup-head">
                <img className="attr-ico" src={`/attrs/${g.icon}.webp`} alt="" width="18" height="18" />
                <b>{g.title}</b>
                <span className="muted small">{totals[g.icon] ? `total ${totals[g.icon]} · ` : ''}soma {sum}</span>
              </div>
              {g.fields.map(([k, l]) => {
                const base = Number(attrs[k]) || 0
                const b = bonus[k] || 0
                return (
                  <div key={k} className="cattr">
                    <span>{l}</span>
                    <strong>{base + b}</strong>
                    {b ? <small className={b > 0 ? 'up' : 'down'}>{base}{b > 0 ? ' +' : ' '}{b}</small> : null}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Combate({ profile }) {
  const [st, setSt] = useState(null)
  const [all, setAll] = useState([])
  const saveT = useRef(null)
  const [err, setErr] = useState('')
  const [fx, setFx] = useState([])
  const [showStats, setShowStats] = useState(() => { try { return localStorage.getItem('rpgm:combat-stats') !== '0' } catch { return true } })
  useEffect(() => { try { localStorage.setItem('rpgm:combat-stats', showStats ? '1' : '0') } catch { /* ignora */ } }, [showStats])

  const loadChars = useCallback(() => {
    supabase.from('characters').select('id,data,bars,is_npc,master_data').then(({ data }) => setAll(data || []))
  }, [])
  useEffect(() => {
    loadChars()
    // mantém as barras iguais ao que está nas fichas (mudanças feitas na ficha ou por outro aparelho)
    const ch = supabase
      .channel('combat-chars')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'characters' }, (p) => {
        // o aviso pode vir incompleto: busca a linha de novo
        supabase.from('characters').select('id,data,bars,is_npc,master_data').eq('id', p.new.id).maybeSingle().then(({ data }) => {
          if (data) setAll((l) => l.map((x) => (x.id === data.id ? data : x)))
        })
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'characters' }, loadChars)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'characters' }, loadChars)
      .subscribe((s) => { if (s === 'SUBSCRIBED') loadChars() })
    const wake = () => { if (document.visibilityState === 'visible') loadChars() }
    document.addEventListener('visibilitychange', wake)
    return () => { document.removeEventListener('visibilitychange', wake); supabase.removeChannel(ch) }
  }, [loadChars])

  useEffect(() => {
    supabase.from('combat_state').select('*').eq('owner_id', profile.id).maybeSingle().then(({ data }) =>
      setSt(data ? { round: data.round, turn: data.turn, entries: data.entries || [] } : { round: 1, turn: 0, entries: [] }))
  }, [profile.id])

  const change = (fn) => setSt((s) => {
    const n = fn(s)
    clearTimeout(saveT.current)
    saveT.current = setTimeout(() => supabase.from('combat_state').upsert({ owner_id: profile.id, round: n.round, turn: n.turn, entries: n.entries, updated_at: new Date().toISOString() }), 600)
    return n
  })

  // soma/subtrai no servidor (atômico: não apaga outras mudanças e respeita o máximo com buffs)
  const adjust = async (c, key, delta) => {
    setAll((l) => l.map((x) => {
      if (x.id !== c.id) return x
      const b = bar(x, key)
      return { ...x, bars: { ...(x.bars || {}), [key]: { ...b, cur: b.cur + delta } } }
    }))
    const { data, error } = await supabase.rpc('master_bar', { p_char: c.id, p_key: key, p_delta: delta })
    if (error) {
      setErr(/master_bar/.test(error.message) ? 'Rode o arquivo sql/migracao-mestre.sql no Supabase para ativar estes botões.' : error.message)
      loadChars()
      return
    }
    setErr('')
    setAll((l) => l.map((x) => (x.id === c.id ? { ...x, bars: data } : x)))
  }

  const ids = (st?.entries || []).map((e) => e.character_id).sort().join()
  useEffect(() => {
    if (!ids) { setFx([]); return undefined }
    const load = () => supabase.from('effects').select('*').in('character_id', ids.split(',')).then(({ data }) => setFx(data || []))
    load()
    const ch = supabase.channel('combat-fx').on('postgres_changes', { event: '*', schema: 'public', table: 'effects' }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [ids])

  if (!st) return <p className="muted">Carregando…</p>
  const byId = new Map(all.map((c) => [c.id, c]))
  const inCombat = new Set(st.entries.map((e) => e.character_id))
  const next = (dir) => change((s) => {
    const n = s.entries.length
    if (!n) return s
    let turn = s.turn + dir
    let round = s.round
    if (turn >= n) { turn = 0; round += 1 } else if (turn < 0) { turn = n - 1; round = Math.max(1, round - 1) }
    return { ...s, turn, round }
  })

  return (
    <div className="stack">
      <div className="panel row wrap">
        <div className="round"><small>Rodada</small><strong>{st.round}</strong></div>
        <button className="btn" onClick={() => next(-1)}>◀ Turno</button>
        <button className="btn primary" onClick={() => next(1)}>Próximo turno ▶</button>
        <button className="btn" onClick={() => change((s) => ({ ...s, turn: 0, entries: s.entries.slice().sort((a, b) => (b.init || 0) - (a.init || 0)) }))}>Ordenar por iniciativa</button>
        <label className="inline combat-toggle"><input type="checkbox" checked={showStats} onChange={(e) => setShowStats(e.target.checked)} /> Status e substatus</label>
        <button className="btn danger" onClick={() => { if (confirm('Zerar o combate?')) change(() => ({ round: 1, turn: 0, entries: [] })) }}>Zerar</button>
        <select value="" style={{ width: 'auto' }} onChange={(e) => { const id = e.target.value; const c = all.find((x) => x.id === id); if (id) change((s) => ({ ...s, entries: [...s.entries, { character_id: id, init: 0, name: c?.data?.name || '' }] })) }} aria-label="Adicionar ao combate">
          <option value="">+ Adicionar ao combate…</option>
          {all.filter((c) => !inCombat.has(c.id)).map((c) => <option key={c.id} value={c.id}>{charName(c)}{c.is_npc ? ` (${NPC_TYPES.find(([k]) => k === npcType(c))?.[1]})` : ''}</option>)}
        </select>
      </div>
      {err && <p className="notice">{err}</p>}
      {st.entries.length === 0 && <Empty>Adicione personagens e NPCs ao combate para controlar iniciativa e barras.</Empty>}
      {st.entries.map((e, i) => {
        const c = byId.get(e.character_id)
        if (!c) return <div key={e.character_id} className="panel muted">Ficha removida</div>
        return (
          <div key={e.character_id} className={`panel combat-row${i === st.turn ? ' active' : ''}${npcType(c) === 'boss' ? ' is-boss' : ''}`}>
            <div className="combat-head">
              <label className="mini"><span>Iniciativa</span>
                <input type="number" value={e.init ?? 0} onChange={(ev) => change((s) => ({ ...s, entries: s.entries.map((x, k) => (k === i ? { ...x, init: Number(ev.target.value) || 0 } : x)) }))} />
              </label>
              <div className="grow"><strong>{c.data?.name || e.name || charName(c)}</strong><NpcBadge c={c} />{!c.data?.name && <small className="muted"> (ficha sem nome — abra e confira)</small>}</div>
              <a className="btn small" href={'#/ficha/' + c.id}>Abrir</a>
              <button className="btn small" aria-label="Remover do combate" onClick={() => change((s) => ({ ...s, turn: Math.min(s.turn, Math.max(0, s.entries.length - 2)), entries: s.entries.filter((_, k) => k !== i) }))}>✕</button>
            </div>
            <div className="combat-bars">
              {BARS.map((b) => (
                <div key={b.key} className={`cbar tone-${b.tone}`}>
                  <span>{b.label}</span>
                  <div className="cbar-ctl">
                    <button className="btn small" onClick={() => adjust(c, b.key, -5)}>−5</button>
                    <button className="btn small" onClick={() => adjust(c, b.key, -1)}>−1</button>
                    <strong>{bar(c, b.key).cur}/{effectiveBars({ [b.key]: bar(c, b.key) }, fx.filter((x) => x.character_id === c.id))[b.key]?.max ?? bar(c, b.key).max}</strong>
                    <button className="btn small" onClick={() => adjust(c, b.key, 1)}>+1</button>
                    <button className="btn small" onClick={() => adjust(c, b.key, 5)}>+5</button>
                  </div>
                </div>
              ))}
            </div>
            {showStats && <CombatStats c={c} effects={fx.filter((x) => x.character_id === c.id)} />}
          </div>
        )
      })}
    </div>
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
        {[['fichas', 'Fichas'], ['status', 'Status'], ['combate', 'Combate'], ['rolagens', 'Dados'], ['cartas', 'Cartas'], ['loja', 'Loja'], ['contas', 'Contas']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'fichas' && <Fichas profile={profile} />}
      {tab === 'status' && <MasterStatus />}
      {tab === 'rolagens' && <Rolagens />}
      {tab === 'combate' && <Combate profile={profile} />}
      {tab === 'cartas' && <CardEditor />}
      {tab === 'loja' && <MasterShop />}
      {tab === 'contas' && <Jogadores profile={profile} />}
    </div>
  )
}
