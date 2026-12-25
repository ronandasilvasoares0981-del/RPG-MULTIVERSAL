import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { Empty, Section } from './ui'
import { BARS, effectiveBars } from './bars'
import { BarMeter } from './BarUI'
import StatsBlock from './StatsBlock'
import IdMini from './IdMini'
import { NPC_TYPES, isElement, rankClass, subclassesOf } from './lib'
import LoreNote from './LoreNote'

/** Cartões dos membros aceitos da party (com rank de guilda). */
function PartyCards({ partyId, sig }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let off = false
    supabase.rpc('party_cards', { p_party: partyId }).then(({ data, error }) => {
      if (off) return
      if (error) { setErr(/party_cards/.test(error.message) ? 'Rode sql/migracao-party.sql no Supabase para ver os cartões da party.' : error.message); return }
      setErr(''); setRows(data || [])
    })
    return () => { off = true }
  }, [partyId, sig])
  if (err) return <p className="notice small">{err}</p>
  if (!rows) return <p className="muted small">Carregando cartões…</p>
  if (!rows.length) return <p className="muted small">Nenhum membro aceito ainda.</p>
  return (
    <div className="party-cards">
      {rows.map((r) => (
        <IdMini key={r.character_id} id={r.character_id} name={r.name} card_title={r.card_title} race={r.race} klass={r.class}
          player_name={r.player_name} place={r.place} photo_url={r.photo_url} guild={r.guild} guild_rank={r.guild_rank}
          badge={r.is_npc ? <span className="badge">{NPC_TYPES.find(([k]) => k === r.npc_type)?.[1] || 'NPC'}</span> : null} />
      ))}
    </div>
  )
}

/** Status e substatus de um membro da party (o banco só envia isso, não a ficha). */
function MemberStatus({ partyId, characterId }) {
  const [row, setRow] = useState(undefined)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('party_npc_status', { p_party: partyId })
    if (error) { setErr(/party_npc_status/.test(error.message) ? 'Rode sql/migracao-party.sql no Supabase para ativar o status da party.' : error.message); return }
    setErr('')
    setRow((data || []).find((r) => r.character_id === characterId) || null)
  }, [partyId, characterId])
  useEffect(() => {
    load()
    const t = setInterval(load, 20000) // atualiza sozinho durante a sessão
    const wake = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', wake)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', wake) }
  }, [load])
  if (err) return <p className="notice small">{err}</p>
  if (row === undefined) return <p className="muted small">Carregando…</p>
  if (row === null) return <p className="muted small">Status indisponível.</p>
  if (row.hidden && !row.bars) return <p className="muted small">🔒 Este personagem escondeu o status da party.</p>
  const fx = row.effects || []
  const eb = effectiveBars(Object.fromEntries(BARS.map((b) => [b.key, { cur: Number(row.bars?.[b.key]?.cur) || 0, max: Number(row.bars?.[b.key]?.max) || 100 }])), fx)
  const inf = row.info || {}
  const subs = subclassesOf({ subclass: inf.subclass }, { subclasses: inf.subclasses, subclass_level: inf.subclass_level }).filter((s) => s.name || s.level)
  return (
    <div className="npc-status">
      {row.info && (
        <div className="member-info">
          <div className="member-chips">
            <span className="badge">Nv {inf.level ?? 1}</span>
            <span className="badge">Classe {inf.class ? `${inf.class} · ` : ''}Nv {inf.class_level ?? 1}</span>
            {inf.race && <span className="badge">{inf.race}</span>}
          </div>
          {[['Subclasses', subs.filter((s) => !isElement(s.name))], ['Elementos', subs.filter((s) => isElement(s.name))]].map(([title, group]) => group.length > 0 && (
            <div key={title} className="member-subs">
              <small className="muted">{title}</small>
              <div className="member-chips">
                {group.map((s, i) => (
                  <span key={s.id || i} className="badge sub-badge">
                    {s.name || 'Subclasse'} · Nv {s.level ?? 0}
                    {s.rank && <span className={rankClass(s.rank)}>{s.rank}</span>}
                  </span>
                ))}
              </div>
            </div>
          ))}
          {inf.elements && (inf.elements.length <= 60 && !inf.elements.includes('\n')
            ? <div className="member-chips"><span className="chip">✦ {inf.elements}</span></div>
            : <LoreNote icon="✦" title="Elementos" text={inf.elements} lines={2} />)}
        </div>
      )}
      <div className="grid three npc-bars">
        {BARS.map((b) => <BarMeter key={b.key} def={b} bar={eb[b.key]} compact veil effects={fx} />)}
      </div>
      <StatsBlock c={{ data: { attrs: row.attrs || {}, totals: row.totals || {} }, master_data: {} }} effects={fx} />
      <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn small" onClick={load}>Atualizar</button></div>
    </div>
  )
}


export default function Party({ profile, online }) {
  const isMaster = profile.role === 'master'
  const [parties, setParties] = useState([])
  const [members, setMembers] = useState([])
  const [mine, setMine] = useState([])
  const [invitable, setInvitable] = useState([])
  const [name, setName] = useState('')
  const [pick, setPick] = useState({})
  const [err, setErr] = useState('')
  const [open, setOpen] = useState({}) // membros com o status aberto
  const [cardsOff, setCardsOff] = useState(() => { try { return JSON.parse(localStorage.getItem('rpgm:party-cards-off')) || {} } catch { return {} } })
  const toggleCards = (id) => setCardsOff((s) => { const n = { ...s, [id]: !s[id] }; try { localStorage.setItem('rpgm:party-cards-off', JSON.stringify(n)) } catch { /* ignora */ } return n })

  const load = useCallback(async () => {
    if (!online) return
    const [p, m, c, i] = await Promise.all([
      supabase.from('parties').select('*').order('created_at', { ascending: false }),
      supabase.from('party_members').select('*'),
      supabase.from('characters').select('id').eq('owner_id', profile.id),
      supabase.rpc('list_invitable')
    ])
    setParties(p.data || [])
    setMembers(m.data || [])
    setMine((c.data || []).map((x) => x.id))
    setInvitable(i.data || [])
  }, [online, profile.id])

  useEffect(() => {
    load()
    if (!online) return
    const ch = supabase.channel('party').on('postgres_changes', { event: '*', schema: 'public', table: 'party_members' }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, online])

  const run = async (p) => {
    const { error } = await p
    if (error) setErr(error.message); else setErr('')
    load()
  }

  const create = async () => {
    if (!name.trim()) return
    await run(supabase.from('parties').insert({ name: name.trim(), owner_id: profile.id }))
    setName('')
  }

  if (!online) return <p className="notice">Party precisa de internet.</p>

  const visible = parties.filter(
    (p) => isMaster || p.owner_id === profile.id || members.some((m) => m.party_id === p.id && mine.includes(m.character_id))
  )
  const waiting = members.filter(
    (m) => m.status === 'pendente' && (m.is_npc ? isMaster : mine.includes(m.character_id))
  )
  const partyName = (id) => parties.find((p) => p.id === id)?.name || 'Party'

  return (
    <div className="stack">
      <h2>Party</h2>
      {err && <p className="notice">{err}</p>}

      {waiting.length > 0 && (
        <Section title={isMaster ? 'Convites aguardando você' : 'Convites para você'}>
          {waiting.map((m) => (
            <div key={m.id} className="skill">
              <div className="grow">
                <b>{m.character_name}</b>{m.is_npc && <span className="badge">NPC</span>}
                <div className="muted small">convidado para “{partyName(m.party_id)}”</div>
              </div>
              <button className="btn small primary" onClick={() => run(supabase.rpc('respond_invite', { p_member: m.id, p_accept: true }))}>Aceitar</button>
              <button className="btn small danger" onClick={() => run(supabase.rpc('respond_invite', { p_member: m.id, p_accept: false }))}>Recusar</button>
            </div>
          ))}
        </Section>
      )}

      <Section title="Criar party">
        <div className="row wrap">
          <input placeholder="Nome da party" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" onClick={create}>Criar</button>
        </div>
      </Section>

      {visible.length === 0 && <Empty>Você ainda não está em nenhuma party.</Empty>}
      {visible.map((p) => {
        const ms = members.filter((m) => m.party_id === p.id)
        const canManage = isMaster || p.owner_id === profile.id
        const taken = new Set(ms.map((m) => m.character_id))
        const options = invitable.filter((c) => !taken.has(c.id))
        return (
          <Section key={p.id} title={p.name}
            right={<div className="row">
              <button className="btn small" aria-pressed={!cardsOff[p.id]} onClick={() => toggleCards(p.id)}>{cardsOff[p.id] ? '🪪 Ver cartões' : '🪪 Esconder cartões'}</button>
              {canManage && <button className="btn small danger" onClick={() => confirm('Apagar a party?') && run(supabase.from('parties').delete().eq('id', p.id))}>Apagar</button>}
            </div>}>
            {!cardsOff[p.id] && ms.some((m) => m.status === 'aceito') && (
              <PartyCards partyId={p.id} sig={ms.filter((m) => m.status === 'aceito').map((m) => m.character_id).join()} />
            )}
            {ms.length === 0 && <Empty>Sem membros.</Empty>}
            {ms.map((m) => (
              <div key={m.id} className="party-member">
              <div className="skill">
                <div className="grow">
                  <b>{m.character_name}</b>{m.is_npc && <span className="badge">NPC</span>}
                  <span className={'badge ' + (m.status === 'aceito' ? 'ok' : 'warn')}>{m.status === 'aceito' ? 'na party' : 'pendente'}</span>
                  {m.hide_status && <span className="badge">🔒 status escondido</span>}
                </div>
                {m.status === 'aceito' && (
                  <button className={'btn small' + (open[m.id] ? ' primary' : '')} aria-expanded={!!open[m.id]} onClick={() => setOpen({ ...open, [m.id]: !open[m.id] })}>
                    {open[m.id] ? 'Fechar status' : 'Status'}
                  </button>
                )}
                {!m.is_npc && m.status === 'aceito' && (mine.includes(m.character_id) || isMaster) && (
                  <button className="btn small" title="Os outros membros não veem as barras nem os substatus. O mestre sempre vê."
                    onClick={() => run(supabase.rpc('party_set_hide', { p_member: m.id, p_hide: !m.hide_status }))}>
                    {(mine.includes(m.character_id) ? (m.hide_status ? 'Mostrar meu status' : 'Esconder meu status') : (m.hide_status ? 'Mostrar status' : 'Esconder status'))}
                  </button>
                )}
                {(canManage || mine.includes(m.character_id)) && (
                  <button className="btn small danger" onClick={() => run(supabase.from('party_members').delete().eq('id', m.id))}>
                    {mine.includes(m.character_id) && !canManage ? 'Sair' : 'Remover'}
                  </button>
                )}
              </div>
              {open[m.id] && <MemberStatus partyId={p.id} characterId={m.character_id} />}
              </div>
            ))}
            {canManage && (
              <div className="add-form">
                <h4>Convidar</h4>
                <div className="row wrap">
                  <select value={pick[p.id] || ''} onChange={(e) => setPick({ ...pick, [p.id]: e.target.value })}>
                    <option value="">Escolha uma ficha…</option>
                    {options.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}{c.is_npc ? ' (NPC)' : c.owner_name ? ` — ${c.owner_name}` : ''}</option>
                    ))}
                  </select>
                  <button className="btn primary" disabled={!pick[p.id]}
                    onClick={() => run(supabase.rpc('invite_to_party', { p_party: p.id, p_character: pick[p.id] })).then(() => setPick({ ...pick, [p.id]: '' }))}>
                    Convidar
                  </button>
                </div>
                <p className="muted small">NPCs só entram depois que o mestre aceitar. Players precisam aceitar o convite.</p>
              </div>
            )}
          </Section>
        )
      })}
    </div>
  )
}
