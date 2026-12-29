import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { charName, defaultData, dotText, uid, classText, npcType, NPC_TYPES, softSlash } from './lib'
import { Empty, Modal, NpcBadge, Section } from './ui'
import { BARS, barOf, effectiveBars, setBarrier } from './bars'
import { SheetNumbers, SheetSort, sortSheets, useSheetSort, sheetMatches } from './SheetSort'
import AdaptModal from './AdaptModal'
import { addHit, hitsIn, isBossAdaptive, lifeLimit, limitHit } from './bosses'
import { add, arrange, drop, place, switchMode } from './order'
import { isAdaptive } from './monsters'
import CardEditor from './CardEditor'
import MasterShop from './MasterShop'
import EventPanel from './EventPanel'
import MasterErrors from './MasterErrors'
import MasterStatus from './MasterStatus'
import StatsBlock from './StatsBlock'

/* ---------- Fichas ---------- */
function Fichas({ profile }) {
  const [list, setList] = useState([])
  const [filter, setFilter] = useState('todas')
  const [sort, setSort] = useSheetSort()
  const [q, setQ] = useState('')
  const [players, setPlayers] = useState([])
  const [shareFor, setShareFor] = useState(null)
  const [adapt, setAdapt] = useState(null)
  const [shared, setShared] = useState([])
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from('characters').select('id,owner_id,is_npc,data,master_data,bars,photo_url').order('updated_at', { ascending: false }),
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

  const shown = sortSheets(list.filter((c) => (filter === 'todas' ? true : filter === 'players' ? !c.is_npc : npcType(c) === filter)).filter((c) => sheetMatches(c, q)), sort)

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
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={filter === 'boss' ? 'Pesquisar boss por nome, raça ou classe…' : 'Pesquisar por nome, raça ou classe…'} aria-label="Pesquisar fichas" autoComplete="off" style={{ margin: '4px 0 8px' }} />
      <SheetSort sort={sort} onChange={setSort} />
      {q.trim() && shown.length > 0 && <p className="muted small" style={{ margin: '4px 0' }}>{shown.length} {shown.length > 1 ? 'fichas encontradas' : 'ficha encontrada'}</p>}
      {shown.length === 0 && <Empty>{q.trim() ? `Nada com “${q.trim()}” aqui.` : 'Nenhuma ficha.'}</Empty>}
      {shown.map((c) => (
        <div key={c.id} className="skill">
          <div className="avatar" style={c.photo_url ? { backgroundImage: `url(${c.photo_url})` } : null}>{!c.photo_url && '🛡'}</div>
          <div className="grow">
            <b>{charName(c)}</b><NpcBadge c={c} />
            <div className="muted small">
              {softSlash([c.data?.race, classText(c.data, c.master_data)].filter(Boolean).join(' · ')) || '—'}
              {!c.is_npc && ` · player: ${ownerName(c.owner_id)}`}
            </div>
            <SheetNumbers c={c} by={sort.by} />
          </div>
          <div className="col">
            <a className="btn small" href={'#/ficha/' + c.id}>Abrir</a>
            {c.is_npc && (isAdaptive(c) || isBossAdaptive(c)) && <button className="btn small primary" onClick={() => setAdapt(c)}>Adaptar</button>}
            {c.is_npc && <button className="btn small" onClick={() => openShare(c)}>Compartilhar</button>}
            <button className="btn small danger" onClick={() => del(c)}>Apagar</button>
          </div>
        </div>
      ))}
      {adapt && <AdaptModal monster={adapt} onClose={() => setAdapt(null)} onDone={() => { setAdapt(null); load() }} />}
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
          <b>{names[r.character_id] || '…'}</b> rolou <b>{fmtN(r.total)}</b> <span className="muted">{r.expr}</span>{' '}
          <span className="small">{dotText(r.detail?.text || (r.detail?.dice ? `[${r.detail.dice.join(', ')}]` : ''))}</span>{r.detail?.crit && <em> {r.detail.crit === 'crit' ? 'CRÍTICO' : 'FALHA CRÍTICA'}</em>}
          {r.label && <em> — {r.label}</em>}
          <span className="muted small right">{new Date(r.created_at).toLocaleString('pt-BR')}</span>
        </div>
      ))}
    </Section>
  )
}

const bar = (c, k) => barOf(c?.bars, k)
const fmtN = (n) => Number(n || 0).toLocaleString('pt-BR')
const MAX_DELTA = 2000000000 // limite do banco por operação
/** "1.500.000", "1500000", "1,5 mi", "750k" → número inteiro (ou 0) */
export function parseAmount(s) {
  const t = String(s || '').toLowerCase().replace(/\s+/g, '')
  const m = t.match(/^(\d+(?:[.,]\d+)*)(k|mil|mi|m|b|bi)?$/)
  if (!m) return 0
  let num = m[1]
  const mult = { k: 1e3, mil: 1e3, m: 1e6, mi: 1e6, b: 1e9, bi: 1e9 }[m[2]] || 1
  if (mult > 1) num = num.replace(',', '.').replace(/\.(?=.*\.)/g, '') // "1,5mi" → 1.5
  else num = num.replace(/[.,]/g, '') // "1.500.000" → 1500000
  return Math.min(MAX_DELTA, Math.max(0, Math.round(parseFloat(num) * mult) || 0))
}
/**
 * Custo em Magicula escrito na skill: "75", "1.500 Magículas", "1,5 mi", "3% das Magículas máximas".
 * Outros recursos ("1 munição", "2 turnos") não contam. `extra`: há mais custo além do primeiro ("25% + …").
 */
export function skillCost(cost, max) {
  const t = String(cost || '').trim()
  // "1 munição + 100 de Magículas": o custo em Magicula não é o primeiro
  const parts = t.split('+')
  const at = parts.findIndex((p) => /mag[ií]c|stamina/i.test(p))
  if (at > 0) return { ...skillCost(parts[at], max), extra: true }
  const m = t.match(/^(\d+(?:[.,]\d+)*)\s*(%|(?:k|mil|mi|m|bi|b)(?![a-zà-ú]))?\s*(.*)$/is)
  if (!m) return { n: 0, extra: false }
  const rest = m[3].toLowerCase()
  // depois do número só pode vir nada, pontuação ou palavras de Magicula
  if (/^[a-zà-ú]/.test(rest) && !/^(?:(?:d[aeo]s?|em|por)\s+)?(?:mag[ií]c|mana|energia|stamina|mp\b|total|m[aá]xim|turno|uso|rodada)/.test(rest)) return { n: 0, extra: false }
  if (/^(?:turno|uso|rodada)/.test(rest)) return { n: 0, extra: false }
  const n = m[2] === '%'
    ? Math.round(((Number(max) || 0) * parseFloat(m[1].replace(',', '.'))) / 100)
    : parseAmount(m[1] + (m[2] || ''))
  return { n, pct: m[2] === '%' ? m[1] + '%' : '', extra: rest.includes('+') }
}

/** Campo para tirar (dano/gasto) ou somar (cura) um valor qualquer numa barra. */
function BarAmount({ label, onApply }) {
  const [v, setV] = useState('')
  const n = parseAmount(v)
  const go = (sign) => { if (n > 0) { onApply(sign * n); setV('') } }
  return (
    <div className="cbar-amount">
      <input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(-1) }}
        inputMode="decimal" placeholder="Valor" aria-label={`Valor para ${label}`} />
      <button type="button" className="btn small danger" disabled={!n} onClick={() => go(-1)} title={`Tirar ${n ? fmtN(n) : ''} de ${label} (Enter)`}>− Tirar</button>
      <button type="button" className="btn small" disabled={!n} onClick={() => go(1)} title={`Somar ${n ? fmtN(n) : ''} em ${label}`}>+ Somar</button>
    </div>
  )
}

/**
 * Dano normal: gasta a Barreira primeiro e o resto sai da Vida.
 * Boss com limite por player na ficha: o mestre diz quem bateu e o que passar do limite da rodada é perdido.
 */
function DamageRow({ shield, onDamage, limit = 0, players = [], turnId = '', hits = {}, onReset }) {
  const [v, setV] = useState('')
  const [pick, setPick] = useState({ turn: '', id: '' })
  const [pierce, setPierce] = useState(false)
  const [busy, setBusy] = useState(false)
  const n = parseAmount(v)
  // na vez de um player, é ele quem bateu; a escolha à mão vale até a vez passar
  const chosen = pick.turn === turnId ? pick.id : turnId
  const who = chosen === 'livre' || players.some((x) => x.id === chosen) ? chosen : ''
  const capped = limit > 0 && who !== 'livre'
  const used = hits[who] || 0
  const cut = limitHit({ limit: capped ? limit : 0, used, shield, amount: n, pierce: limit > 0 && pierce })
  const ready = n > 0 && !busy && (!limit || !!who)
  const go = async () => {
    if (!ready) return
    setBusy(true)
    const ok = await onDamage(n, { who: capped ? who : '', pierce: limit > 0 && pierce })
    setBusy(false)
    if (ok) { setV(''); setPierce(false) }
  }
  return (
    <div className="damage-row">
      <label>Dano
        <input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go() }}
          inputMode="decimal" placeholder="Valor" aria-label="Dano recebido" />
      </label>
      {limit > 0 && (
        <select value={who} style={{ width: 'auto' }} onChange={(e) => setPick({ turn: turnId, id: e.target.value })} aria-label="Quem bateu">
          <option value="">Quem bateu?</option>
          {players.map((x) => <option key={x.id} value={x.id}>{charName(x)}</option>)}
          <option value="livre">Outro (sem limite)</option>
        </select>
      )}
      {limit > 0 && <label className="inline small"><input type="checkbox" checked={pierce} onChange={(e) => setPierce(e.target.checked)} style={{ width: 'auto' }} /> Atravessa a Barreira</label>}
      <button type="button" className="btn danger" disabled={!ready} onClick={go}>Aplicar dano</button>
      <small className="muted">
        {n > 0
          ? [cut.onShield > 0 && `Barreira −${fmtN(cut.onShield)}`, cut.vida > 0 && `Vida −${fmtN(cut.vida)}`, cut.lost > 0 && `${fmtN(cut.lost)} perdidos no limite`].filter(Boolean).join(' · ')
          : limit > 0 ? `Cada player tira no máximo ${fmtN(limit)} de Vida por rodada. O que passar é perdido.`
            : 'Tira da Barreira primeiro e o resto da Vida. Se o golpe atravessa barreiras, use “Tirar” na Vida.'}
        {capped && used > 0 && <> · Já tirou {fmtN(used)} de {fmtN(limit)} nesta rodada <button type="button" className="btn small" onClick={() => onReset(who)}>Zerar conta</button></>}
      </small>
    </div>
  )
}

/** Escolhe uma magia ou estilo da ficha e desconta o custo da Magicula. */
function UseSkill({ c, max, onUse }) {
  const list = ['magias', 'estilos'].flatMap((k) => (c.skills?.[k] || []).map((s) => ({ ...s, kind: k, ...skillCost(s.cost, max) }))).filter((s) => s.n > 0)
  if (!list.length) return null
  return (
    <select className="use-skill" value="" onChange={(e) => { const s = list.find((x) => x.id === e.target.value); if (s) onUse(s) }} aria-label="Usar skill e descontar o custo da Magicula">
      <option value="">✨ Usar skill (desconta Magicula)…</option>
      {['magias', 'estilos'].map((k) => (
        <optgroup key={k} label={k === 'magias' ? 'Magias' : 'Estilos de luta'}>
          {list.filter((s) => s.kind === k).map((s) => <option key={s.id} value={s.id}>{s.name} — {fmtN(s.n)}{s.pct ? ` (${s.pct})` : ''}{s.extra ? ' + extra' : ''}{s.rank ? ` · ${s.rank}` : ''}</option>)}
        </optgroup>
      ))}
    </select>
  )
}

/* ---------- Combate ---------- */
/** Número da fila: vale com Enter, ao sair do campo ou um instante depois de digitar. */
function OrderInput({ value, onCommit, label }) {
  const [v, setV] = useState(null)
  const t = useRef(null)
  const now = useRef(null)
  const commit = () => { clearTimeout(t.current); if (now.current != null && now.current !== '') onCommit(now.current); now.current = null; setV(null) }
  const last = useRef(commit)
  last.current = commit
  useEffect(() => () => clearTimeout(t.current), [])
  return (
    <input type="text" inputMode="numeric" aria-label={label} value={v ?? value}
      onFocus={(e) => e.target.select()}
      onChange={(e) => { const x = e.target.value.replace(/\D/g, '').slice(0, 7); now.current = x; setV(x); clearTimeout(t.current); t.current = setTimeout(() => last.current(), 900) }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } }}
      onBlur={commit} />
  )
}

const ORDER_KEY = 'rpgm:combat-order'
function Combate({ profile }) {
  const [order, setOrder] = useState(() => { try { return localStorage.getItem(ORDER_KEY) === 'rolagem' ? 'rolagem' : 'posicao' } catch { return 'posicao' } })
  const orderRef = useRef(order)
  const [st, setSt] = useState(null)
  const [all, setAll] = useState([])
  const saveT = useRef(null)
  const [err, setErr] = useState('')
  const [fx, setFx] = useState([])
  const [showStats, setShowStats] = useState(() => { try { return localStorage.getItem('rpgm:combat-stats') !== '0' } catch { return true } })
  useEffect(() => { try { localStorage.setItem('rpgm:combat-stats', showStats ? '1' : '0') } catch { /* ignora */ } }, [showStats])
  // quem aparece na lista de adicionar: todos, players, npc, monstro ou boss
  const [find, setFind] = useState('')
  const [who, setWho] = useState(() => { try { return localStorage.getItem('rpgm:combat-who') || 'todos' } catch { return 'todos' } })
  useEffect(() => { try { localStorage.setItem('rpgm:combat-who', who) } catch { /* ignora */ } }, [who])

  const loadChars = useCallback(() => {
    supabase.from('characters').select('id,data,bars,is_npc,master_data,skills').then(({ data }) => setAll(data || []))
  }, [])
  useEffect(() => {
    loadChars()
    // mantém as barras iguais ao que está nas fichas (mudanças feitas na ficha ou por outro aparelho)
    const ch = supabase
      .channel('combat-chars')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'characters' }, (p) => {
        // o aviso pode vir incompleto: busca a linha de novo
        supabase.from('characters').select('id,data,bars,is_npc,master_data,skills').eq('id', p.new.id).maybeSingle().then(({ data }) => {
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

  // Combate salvo: na hora neste aparelho e, logo depois, no servidor (vale em qualquer aparelho).
  const pending = useRef(null)
  const flush = useCallback(async () => {
    clearTimeout(saveT.current)
    const n = pending.current
    if (!n) return
    pending.current = null
    // o supabase só envia o pedido quando alguém espera por ele (await/then)
    const { error } = await supabase.from('combat_state').upsert({ owner_id: profile.id, round: n.round, turn: n.turn, entries: n.entries, updated_at: n.at })
    if (error) { setErr(`O combate está salvo só neste aparelho. O servidor respondeu: ${error.message}`); if (!pending.current) pending.current = n }
  }, [profile.id])
  const keep = useCallback((n) => {
    const row = { round: n.round, turn: n.turn, entries: n.entries, at: new Date().toISOString() }
    try { localStorage.setItem(`rpgm:combat:${profile.id}`, JSON.stringify(row)) } catch { /* sem armazenamento: fica só no servidor */ }
    pending.current = row
    clearTimeout(saveT.current)
    saveT.current = setTimeout(flush, 500)
  }, [profile.id, flush])

  useEffect(() => {
    let alive = true
    let local = null
    try { local = JSON.parse(localStorage.getItem(`rpgm:combat:${profile.id}`)) } catch { /* ignora */ }
    if (!Array.isArray(local?.entries)) local = null
    const use = (x) => setSt(arrange({ round: x?.round || 1, turn: x?.turn || 0, entries: x?.entries || [] }, orderRef.current))
    supabase.from('combat_state').select('*').eq('owner_id', profile.id).maybeSingle().then(({ data, error }) => {
      if (!alive) return
      if (error) setErr(`Não deu para buscar o combate no servidor: ${error.message}`)
      // vale o mais novo entre o servidor e este aparelho
      const localNewer = local && (!data || Date.parse(local.at) > Date.parse(data.updated_at))
      use(localNewer ? local : data)
      if (localNewer && !error) { pending.current = local; flush() }
    })
    const hide = () => { flush() }
    addEventListener('pagehide', hide)
    return () => { alive = false; removeEventListener('pagehide', hide); flush() }
  }, [profile.id, flush])

  // stRef: dois cliques seguidos somam, em vez de o segundo apagar o primeiro
  const stRef = useRef(null)
  stRef.current = st
  const change = (fn) => {
    const n = fn(stRef.current)
    if (n === stRef.current) return
    stRef.current = n
    setSt(n)
    keep(n)
  }

  // soma/subtrai no servidor (atômico: não apaga outras mudanças e respeita o máximo com buffs)
  const adjust = async (c, key, delta) => {
    setAll((l) => l.map((x) => {
      if (x.id !== c.id) return x
      const b = bar(x, key)
      return { ...x, bars: { ...(x.bars || {}), [key]: key === 'barreira' ? setBarrier(b, b.cur + delta, fx.filter((e) => e.character_id === c.id)) : { ...b, cur: b.cur + delta } } }
    }))
    const { data, error } = await supabase.rpc('master_bar', { p_char: c.id, p_key: key, p_delta: delta })
    if (error) {
      if (/Barra desconhecida/.test(error.message)) { setErr('Rode o arquivo sql/migracao-barreira.sql no Supabase para usar a Barreira no combate.'); loadChars(); return }
      setErr(/master_bar/.test(error.message) ? 'Rode o arquivo sql/migracao-mestre.sql no Supabase para ativar estes botões.' : error.message)
      loadChars()
      return
    }
    setErr('')
    setAll((l) => l.map((x) => (x.id === c.id ? { ...x, bars: data } : x)))
  }

  const [log, setLog] = useState([]) // últimas ações (só nesta tela)
  const apply = (c, key, delta, why) => {
    adjust(c, key, delta)
    const label = BARS.find((b) => b.key === key)?.label || key
    setLog((l) => [{ id: uid(), text: `${charName(c)}: ${delta < 0 ? '−' : '+'}${fmtN(Math.abs(delta))} ${label}${why ? ` (${why})` : ''}` }, ...l].slice(0, 6))
  }

  // dano normal: Barreira primeiro, depois Vida (as duas mudam juntas no servidor)
  // `who`: player que bateu em um boss com limite por rodada; o que passar do limite é perdido
  const damage = async (c, n, { who = '', pierce = false } = {}) => {
    const round = stRef.current.round
    const entry = stRef.current.entries.find((e) => e.character_id === c.id)
    const shield = effectiveBars(c.bars, fx.filter((x) => x.character_id === c.id)).barreira.cur
    const hit = limitHit({ limit: who ? lifeLimit(c) : 0, used: hitsIn(entry, round)[who], shield, amount: n, pierce })
    const go = hit.onShield + hit.vida
    const by = who ? ` de ${charName(all.find((x) => x.id === who))}` : ''
    const lost = hit.lost > 0 ? `, ${fmtN(hit.lost)} perdidos no limite` : ''
    const note = (parts) => setLog((l) => [{ id: uid(), text: `${charName(c)}: ${parts.join(' e ') || 'nada'} (dano ${fmtN(n)}${by}${lost})` }, ...l].slice(0, 6))
    if (!go) { note([]); return true }
    const { data, error } = pierce
      ? await supabase.rpc('master_bar', { p_char: c.id, p_key: 'vida', p_delta: -go })
      : await supabase.rpc('master_damage', { p_char: c.id, p_amount: go })
    if (error) {
      setErr(/master_damage/.test(error.message) ? 'Rode de novo o arquivo sql/migracao-barreira.sql no Supabase para usar o botão de dano.' : error.message)
      return false
    }
    setErr('')
    const res = pierce ? { bars: data, barreira: 0, vida: go } : data
    setAll((l) => l.map((x) => (x.id === c.id ? { ...x, bars: res.bars } : x)))
    if (who && res.vida > 0) change((s) => addHit(s, c.id, round, who, res.vida))
    note([res.barreira > 0 && `−${fmtN(res.barreira)} Barreira`, res.vida > 0 && `−${fmtN(res.vida)} Vida`].filter(Boolean))
    return true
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
  // quem pode ter batido: os players que estão na luta (ou todos, se nenhum foi adicionado)
  const players = all.filter((c) => !c.is_npc)
  const fighters = players.some((c) => inCombat.has(c.id)) ? players.filter((c) => inCombat.has(c.id)) : players
  const turnId = st.entries[st.turn]?.character_id || ''
  const options = all
    .filter((c) => !inCombat.has(c.id) && (who === 'todos' || (who === 'players' ? !c.is_npc : npcType(c) === who)))
    .sort((a, b) => charName(a).localeCompare(charName(b), 'pt-BR'))
  const found = options.filter((c) => sheetMatches(c, find))
  const addAll = (list) => change((s) => {
    const has = new Set(s.entries.map((e) => e.character_id))
    return add(s, list.filter((c) => !has.has(c.id)).map((c) => ({ character_id: c.id, init: 0, name: c.data?.name || '' })), order)
  })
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
        <select value={order} style={{ width: 'auto' }} aria-label="Ordem do combate" onChange={(e) => { const m = e.target.value; setOrder(m); orderRef.current = m; try { localStorage.setItem(ORDER_KEY, m) } catch { /* vale só agora */ } change((s) => switchMode(s, m)) }}>
          <option value="posicao">Ordem: 1°, 2°, 3°…</option>
          <option value="rolagem">Ordem: maior dado primeiro</option>
        </select>
        <label className="inline combat-toggle"><input type="checkbox" checked={showStats} onChange={(e) => setShowStats(e.target.checked)} /> Status e substatus</label>
        <button className="btn danger" onClick={() => { if (confirm('Zerar o combate?')) change(() => ({ round: 1, turn: 0, entries: [] })) }}>Zerar</button>
        <div className="row wrap combat-add">
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Pesquisar…" aria-label="Pesquisar quem adicionar" autoComplete="off" style={{ width: 170 }} />
          <select value="" style={{ width: 'auto' }} onChange={(e) => { const c = all.find((x) => x.id === e.target.value); if (c) { addAll([c]); setFind('') } }} aria-label="Adicionar ao combate">
            <option value="">{find.trim() ? (found.length ? `+ Adicionar… (${found.length})` : 'Nada encontrado') : '+ Adicionar…'}</option>
            {found.map((c) => <option key={c.id} value={c.id}>{charName(c)}{c.is_npc ? ` (${NPC_TYPES.find(([k]) => k === npcType(c))?.[1]})` : ''}</option>)}
          </select>
          <select value={who} style={{ width: 'auto' }} onChange={(e) => setWho(e.target.value)} aria-label="Quem aparece na lista">
            <option value="todos">Todos</option>
            <option value="players">Só players</option>
            <option value="npc">Só NPCs</option>
            <option value="monstro">Só monstros</option>
            <option value="boss">Só bosses</option>
          </select>
          {who === 'players' && <button type="button" className="btn" disabled={!options.length} onClick={() => addAll(options)}>+ Todos os players</button>}
        </div>
      </div>
      {err && <p className="notice">{err}</p>}
      {log.length > 0 && (
        <div className="panel combat-log" aria-live="polite">
          <small className="muted">Últimas ações</small>
          {log.map((x) => <div key={x.id} className="small">{x.text}</div>)}
        </div>
      )}
      {st.entries.length === 0 && <Empty>Adicione personagens e NPCs ao combate para controlar iniciativa e barras.</Empty>}
      {st.entries.map((e, i) => {
        const c = byId.get(e.character_id)
        if (!c) return <div key={e.character_id} className="panel muted">Ficha removida</div>
        return (
          <div key={e.character_id} className={`panel combat-row${i === st.turn ? ' active' : ''}${npcType(c) === 'boss' ? ' is-boss' : ''}`}>
            <div className="combat-head">
              <div className="combat-pos" aria-label={`${i + 1}º a agir`}><b>{i + 1}°</b>{i === st.turn && <small>na vez</small>}</div>
              <label className="mini"><span>{order === 'rolagem' ? 'Dado' : 'Iniciativa'}</span>
                <OrderInput value={order === 'rolagem' ? e.init ?? 0 : i + 1} label={`Iniciativa de ${c.data?.name || e.name || charName(c)}`} onCommit={(v) => change((s) => place(s, e.character_id, v, order))} />
              </label>
              <div className="grow"><strong>{c.data?.name || e.name || charName(c)}</strong><NpcBadge c={c} />{!c.data?.name && <small className="muted"> (ficha sem nome — abra e confira)</small>}</div>
              <a className="btn small" href={'#/ficha/' + c.id}>Abrir</a>
              <button className="btn small" aria-label="Remover do combate" onClick={() => change((s) => drop(s, e.character_id, order))}>✕</button>
            </div>
            <DamageRow shield={effectiveBars(c.bars, fx.filter((x) => x.character_id === c.id)).barreira.cur} onDamage={(n, how) => damage(c, n, how)}
              limit={lifeLimit(c)} players={fighters} turnId={turnId} hits={hitsIn(e, st.round)} onReset={(id) => change((s) => addHit(s, c.id, s.round, id, -Infinity))} />
            <div className="combat-bars">
              {BARS.map((b) => (
                <div key={b.key} className={`cbar tone-${b.tone}`}>
                  <span>{b.icon && <img className="cbar-ico" src={b.icon} alt="" />}{b.label}</span>
                  <div className="cbar-ctl">
                    <button className="btn small" onClick={() => adjust(c, b.key, -5)}>−5</button>
                    <button className="btn small" onClick={() => adjust(c, b.key, -1)}>−1</button>
                    <strong>{fmtN(bar(c, b.key).cur)}/<wbr />{fmtN(effectiveBars({ [b.key]: bar(c, b.key) }, fx.filter((x) => x.character_id === c.id))[b.key]?.max ?? bar(c, b.key).max)}</strong>
                    <button className="btn small" onClick={() => adjust(c, b.key, 1)}>+1</button>
                    <button className="btn small" onClick={() => adjust(c, b.key, 5)}>+5</button>
                  </div>
                  <BarAmount label={b.label} onApply={(d) => apply(c, b.key, d, d < 0 && (b.key === 'vida' || b.key === 'barreira') ? 'dano' : '')} />
                  {b.key === 'stamina' && <UseSkill c={c} max={effectiveBars({ [b.key]: bar(c, b.key) }, fx.filter((x) => x.character_id === c.id))[b.key]?.max ?? bar(c, b.key).max} onUse={(s) => apply(c, 'stamina', -s.n, s.name)} />}
                </div>
              ))}
            </div>
            {showStats && <StatsBlock c={c} effects={fx.filter((x) => x.character_id === c.id)} />}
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
  // volta para a última aba aberta (ex.: abrir uma ficha e voltar para o Combate)
  const [tab, setTab] = useState(() => { try { return sessionStorage.getItem('rpgm:mestre-aba') || 'fichas' } catch { return 'fichas' } })
  useEffect(() => { try { sessionStorage.setItem('rpgm:mestre-aba', tab) } catch { /* ignora */ } }, [tab])
  if (!online) return <p className="notice">O painel do mestre precisa de internet.</p>
  return (
    <div>
      <h2>Painel do Mestre</h2>
      <div className="tabs">
        {[['fichas', 'Fichas'], ['status', 'Status'], ['combate', 'Combate'], ['rolagens', 'Dados'], ['cartas', 'Cartas'], ['loja', 'Loja'], ['evento', 'Evento'], ['contas', 'Contas'], ['erros', 'Erros']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'fichas' && <Fichas profile={profile} />}
      {tab === 'status' && <MasterStatus />}
      {tab === 'rolagens' && <Rolagens />}
      {tab === 'combate' && <Combate profile={profile} />}
      {tab === 'cartas' && <CardEditor />}
      {tab === 'loja' && <MasterShop />}
      {tab === 'evento' && <EventPanel />}
      {tab === 'contas' && <Jogadores profile={profile} />}
      {tab === 'erros' && <MasterErrors />}
    </div>
  )
}
