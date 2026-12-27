import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { charName, uid } from './lib'
import { Empty, Section } from './ui'
import { EventBadge } from './CoinBar'

const KEY = 'evento-virada-placar'
const blank = { on: {}, dmg: {}, last: {}, support: {}, paid: {} }
const read = () => { try { return { ...blank, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return blank } }
const MINI = 15 // moedas por participante no mini-boss
// gold = rolagens douradas (1d46+54, só equipamento) · rolls = normais (1d100) · egg = ganha o ovo de pet tirando até este número
const PRIZE = [{ medal: '🥇', gold: 2, rolls: 2, egg: 30, coins: 60 }, { medal: '🥈', gold: 1, rolls: 2, egg: 20, coins: 45 }, { medal: '🥉', gold: 0, rolls: 2, egg: 15, coins: 35 }]
const REST = { medal: '', gold: 0, rolls: 1, egg: 10, coins: 25 }
const SUPPORT = { ...PRIZE[1], medal: '🎐' }
/** Texto do prêmio para a ficha do player: tira a linha "DROP • 8% (…)" que só interessa ao mestre. */
export const prizeDesc = (d) => String(d || '').replace(/^(DROP|NO OVO|PRÊMIO À PARTE|CERTO) •[^\n]*\n/, '')
/** Põe 1 unidade na mochila; se já tem o item, soma na quantidade. */
export function addItem(items, it) {
  const same = (x) => String(x.name || '').trim().toLowerCase() === it.name.trim().toLowerCase()
  if (items.some(same)) return items.map((x) => (same(x) ? { ...x, qty: (Number(x.qty) || 0) + 1 } : x))
  const { id, ...rest } = it
  return [...items, { ...rest, id: uid(), qty: 1, desc: prizeDesc(it.desc), source: 'evento' }]
}
const fmt = (n) => n.toLocaleString('pt-BR')
/** "13136 + 2.000" -> 15136 (aceita os pontos de milhar e somas) */
export const sumText = (t) => String(t || '').split('+').reduce((a, x) => a + (Number(x.replace(/\D/g, '')) || 0), 0)

/** Ordena por dano. Apoio fica fora do ranking. Empate divide a mesma posição. */
export function ranking(list, st) {
  const dmg = (c) => st.dmg[c.id] || 0
  const inn = list.filter((c) => st.on[c.id])
  const fight = inn.filter((c) => !st.support[c.id]).sort((a, b) => dmg(b) - dmg(a))
  const rows = fight.map((c) => {
    const pos = dmg(c) > 0 ? fight.filter((o) => dmg(o) > dmg(c)).length : 99
    return { c, dmg: dmg(c), prize: PRIZE[pos] || REST }
  })
  return [...rows, ...inn.filter((c) => st.support[c.id]).map((c) => ({ c, dmg: dmg(c), prize: SUPPORT, support: true }))]
}

/** Painel do mestre: placar de dano do evento, prêmios e loja da Moeda da Virada. */
export default function EventPanel() {
  const [chars, setChars] = useState([])
  const [st, setSt] = useState(read)
  const [draft, setDraft] = useState({})
  const [shop, setShop] = useState([])
  const [drops, setDrops] = useState([]) // fichas dos chefes do evento, com os prêmios na mochila
  const [give, setGive] = useState({ who: '', what: '' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    const [c, s, d] = await Promise.all([
      supabase.from('characters').select('id,data,event_coins').eq('is_npc', false).order('created_at'),
      supabase.from('shop_items').select('id,active').eq('currency', 'virada'),
      supabase.from('characters').select('id,data').eq('is_npc', true).eq('master_data->>event', 'virada').order('created_at')
    ])
    if (c.error || s.error || d.error) return setErr((c.error || s.error || d.error).message)
    setDrops(d.data || [])
    setChars(c.data || [])
    setShop(s.data || [])
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(st)) } catch { /* sem armazenamento: vale só enquanto a tela está aberta */ } }, [st])

  const put = (k, id, v) => setSt((s) => ({ ...s, [k]: { ...s[k], [id]: v } }))
  const add = (id) => {
    const n = sumText(draft[id])
    if (!n) return
    setSt((s) => ({ ...s, dmg: { ...s.dmg, [id]: (s.dmg[id] || 0) + n }, last: { ...s.last, [id]: n } }))
    setDraft({ ...draft, [id]: '' })
  }
  const undo = (id) => setSt((s) => ({ ...s, dmg: { ...s.dmg, [id]: Math.max(0, (s.dmg[id] || 0) - (s.last[id] || 0)) }, last: { ...s.last, [id]: 0 } }))
  const rows = ranking(chars, st)

  // paga um por um e anota quem já recebeu: se um falhar, repetir não paga duas vezes
  const pay = async (stage, amount) => {
    const todo = rows.filter((r) => !st.paid[`${stage}:${r.c.id}`])
    if (!todo.length) return
    if (!confirm(`Dar Moedas da Virada?\n\n${todo.map((r) => `${charName(r.c)}: ${amount(r)}`).join('\n')}`)) return
    setBusy(true); setErr(''); setMsg('')
    let ok = 0
    for (const r of todo) {
      const { error } = await supabase.rpc('adjust_event_coins', { p_char: r.c.id, p_amount: amount(r) })
      if (error) { setErr(`${charName(r.c)}: ${error.message}`); break }
      ok += 1
      put('paid', `${stage}:${r.c.id}`, true)
    }
    setBusy(false)
    setMsg(`Moedas entregues para ${ok} de ${todo.length}.`)
    load()
  }
  const deliver = async () => {
    const [boss, item] = give.what.split(':')
    const it = drops.find((d) => d.id === boss)?.data?.items?.find((x) => x.id === item)
    if (!it || !give.who) return
    setBusy(true); setErr(''); setMsg('')
    // lê a ficha na hora e só grava se ninguém mexeu nela no meio (tenta de novo se mexeu)
    let done = false; let fail = null; let name = ''
    for (let i = 0; i < 3 && !done && !fail; i++) {
      const { data: c, error } = await supabase.from('characters').select('id,data,version').eq('id', give.who).maybeSingle()
      if (error || !c) { fail = error?.message || 'Ficha não encontrada'; break }
      name = charName(c)
      const r = await supabase.from('characters').update({ data: { ...c.data, items: addItem(c.data?.items || [], it) } }).eq('id', c.id).eq('version', c.version).select('id').maybeSingle()
      if (r.error) fail = r.error.message
      else done = !!r.data
    }
    setBusy(false)
    if (!done) return setErr(fail || 'A ficha está sendo editada agora. Tente de novo.')
    setMsg(`${it.name} foi para a mochila de ${name}.`)
    setGive((g) => ({ ...g, what: '' }))
  }
  const paidAll = (stage) => rows.length > 0 && rows.every((r) => st.paid[`${stage}:${r.c.id}`])
  const reset = () => { if (confirm('Zerar o placar para uma nova noite? As moedas já entregues continuam com os players.')) { setSt((s) => ({ ...blank, on: s.on, support: s.support })); setMsg('') } }
  const open = shop.some((s) => s.active)
  const toggleShop = async () => {
    setBusy(true); setErr('')
    const { error } = await supabase.from('shop_items').update({ active: !open }).eq('currency', 'virada')
    setBusy(false)
    if (error) return setErr(error.message)
    load()
  }

  return (
    <div className="stack">
      {err && <p className="notice">{err}</p>}
      {msg && <p className="notice good" role="status">{msg}</p>}
      <Section title="Quem participa">
        <div className="stack tight">
          {chars.map((c) => (
            <div key={c.id} className="row wrap">
              <label className="inline grow"><input type="checkbox" checked={!!st.on[c.id]} onChange={(e) => put('on', c.id, e.target.checked)} style={{ width: 'auto' }} /> {charName(c)}</label>
              {st.on[c.id] && <label className="inline small"><input type="checkbox" checked={!!st.support[c.id]} onChange={(e) => put('support', c.id, e.target.checked)} style={{ width: 'auto' }} /> só apoio</label>}
              <EventBadge n={c.event_coins} />
            </div>
          ))}
        </div>
      </Section>
      <Section title="Placar de dano" right={<button type="button" className="btn small" onClick={reset}>Zerar placar</button>}>
        {rows.length === 0 ? <Empty>Marque acima quem está na luta.</Empty> : (
          <ul className="master-list">
            {rows.map(({ c, dmg, prize, support }) => (
              <li key={c.id} className="skill">
                <div className="grow">
                  <b>{prize.medal} {charName(c)}</b>{' '}
                  <small className="muted">{support ? 'apoio, fora do ranking' : `${fmt(dmg)} de dano`} · {prize.gold > 0 && `${prize.gold}× 1d46+54 (dourada) e `}{prize.rolls}× 1d100 · ovo de pet: 1 a {prize.egg} no 1d100 · {prize.coins} moedas</small>
                </div>
                {!support && (
                  <form className="row wrap" onSubmit={(e) => { e.preventDefault(); add(c.id) }}>
                    <input inputMode="text" placeholder="Dano (pode somar com +)" value={draft[c.id] || ''} onChange={(e) => setDraft({ ...draft, [c.id]: e.target.value })} style={{ width: 190 }} aria-label={`Dano de ${charName(c)}`} />
                    <button type="submit" className="btn small primary">+ Somar</button>
                    <button type="button" className="btn small" disabled={!st.last[c.id]} onClick={() => undo(c.id)}>Desfazer</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="row wrap" style={{ marginTop: 12 }}>
          <button type="button" className="btn small" disabled={busy || !rows.length || paidAll('mini')} onClick={() => pay('mini', () => MINI)}>{paidAll('mini') ? 'Mini-boss: já entregue' : `Mini-boss: dar ${MINI} moedas a cada um`}</button>
          <button type="button" className="btn small primary" disabled={busy || !rows.length || paidAll('final')} onClick={() => pay('final', (r) => r.prize.coins)}>{paidAll('final') ? 'Boss final: já entregue' : 'Boss final: dar moedas do Top 3'}</button>
        </div>
        <p className="muted small">O placar fica guardado só neste aparelho.</p>
      </Section>
      <Section title="Entregar prêmio">
        {drops.length === 0 ? <Empty>Nenhum chefe de evento com prêmios.</Empty> : (
          <form className="row wrap" onSubmit={(e) => { e.preventDefault(); deliver() }}>
            <select value={give.what} onChange={(e) => setGive({ ...give, what: e.target.value })} aria-label="Prêmio" style={{ flex: '1 1 240px', width: 'auto', minWidth: 0 }}>
              <option value="">Escolha o prêmio…</option>
              {drops.map((d) => (
                <optgroup key={d.id} label={charName(d)}>
                  {(d.data?.items || []).map((x) => { const n = /\(([\d a]+)\)/.exec(String(x.desc).split('\n')[0]); return <option key={x.id} value={`${d.id}:${x.id}`}>{n ? `${n[1]} · ` : ''}{x.name}{/^NO OVO/.test(x.desc) ? ' (pet)' : ''}</option> })}
                </optgroup>
              ))}
            </select>
            <select value={give.who} onChange={(e) => setGive({ ...give, who: e.target.value })} aria-label="Quem recebe" style={{ flex: '1 1 160px', width: 'auto', minWidth: 0 }}>
              <option value="">Quem recebe…</option>
              {chars.map((c) => <option key={c.id} value={c.id}>{charName(c)}</option>)}
            </select>
            <button type="submit" className="btn small primary" disabled={busy || !give.what || !give.who}>Entregar</button>
          </form>
        )}
        <p className="muted small">O número é o que saiu no dado. O item aparece na mochila do jogador na hora, com o texto pronto.</p>
      </Section>
      <Section title="Loja da Virada">
        <div className="row wrap">
          <span className="chip">{open ? 'Aberta para os players' : 'Fechada'} · {shop.length} itens</span>
          <button type="button" className={'btn small' + (open ? '' : ' primary')} disabled={busy || !shop.length} onClick={toggleShop}>{open ? 'Fechar loja' : 'Abrir loja'}</button>
        </div>
        <p className="muted small">Preços e itens: aba Loja, itens com a Moeda da Virada.</p>
      </Section>
    </div>
  )
}
