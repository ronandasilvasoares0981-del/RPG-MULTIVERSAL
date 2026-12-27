import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { charName } from './lib'
import { Empty, Section } from './ui'
import { EventBadge } from './CoinBar'

const KEY = 'evento-virada-placar'
const blank = { on: {}, dmg: {}, last: {}, support: {}, paid: {} }
const read = () => { try { return { ...blank, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return blank } }
const MINI = 15 // moedas por participante no mini-boss
const PRIZE = [{ medal: '🥇', rolls: 4, coins: 60 }, { medal: '🥈', rolls: 3, coins: 45 }, { medal: '🥉', rolls: 2, coins: 35 }]
const REST = { medal: '', rolls: 1, coins: 25 }
const SUPPORT = { medal: '🎐', rolls: 3, coins: 45 }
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
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    const [c, s] = await Promise.all([
      supabase.from('characters').select('id,data,event_coins').eq('is_npc', false).order('created_at'),
      supabase.from('shop_items').select('id,active').eq('currency', 'virada')
    ])
    if (c.error || s.error) return setErr((c.error || s.error).message)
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
                  <small className="muted">{support ? 'apoio, fora do ranking' : `${fmt(dmg)} de dano`} · rola {prize.rolls}× 1d100 · {prize.coins} moedas</small>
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
