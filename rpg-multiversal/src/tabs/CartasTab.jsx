import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { fmtDate } from '../lib'
import { CoinBadge } from '../CoinBar'
import { Empty, Modal } from '../ui'
import {
  HIDDEN_ODDS, HIGH_RARITIES, MAX_SPINS, PART_KINDS, RARITIES, allNotes, clampSpins, fmtChance, guaranteedText,
  oddsRows, partDetail, rarityInfo, rarityRank, revealOrder, rewardScore, roman
} from '../tarot'

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function TarotFace({ card, spins, price, onClick, disabled, label }) {
  return (
    <button type="button" className="tarot" onClick={onClick} disabled={disabled} aria-label={label || card.name}>
      <div className="tarot-art" style={card.image ? { backgroundImage: `url(${card.image})` } : undefined}>
        {!card.image && <span className="tarot-num">{roman(card.position)}</span>}
      </div>
      <div className="tarot-info">
        <small>{roman(card.position)}</small>
        <strong>{card.name}</strong>
        {price != null
          ? <span className="chip">{price > 0 ? `${price} moeda${price === 1 ? '' : 's'}` : 'Grátis'} / giro</span>
          : <span className="chip">🎴 {spins} giro{spins === 1 ? '' : 's'}</span>}
      </div>
    </button>
  )
}

function Notices({ notes, guaranteed }) {
  const g = (Array.isArray(guaranteed) ? guaranteed : [guaranteed]).filter(Boolean).map(guaranteedText)
  if (!notes.length && !g.length) return null
  return (
    <ul className="notices">
      {g.map((t) => <li key={t} className="good">✨ {t}</li>)}
      {notes.map((t) => <li key={t}>ℹ️ {t}</li>)}
    </ul>
  )
}

export function PityLine({ pity }) {
  if (!pity || (!pity.limit && !pity.limit_mitico)) return null
  const line = (nome, pulls, limit) => {
    if (!limit) return null
    const left = Math.max(0, limit - pulls)
    return <p key={nome} className="muted small pity-line">🎯 Garantia de {nome}: <strong>{pulls}/{limit}</strong> giros sem {nome}{left <= 1 ? ' — o próximo giro é garantido!' : ` — faltam ${left}`}.</p>
  }
  return <>{line('Lendário', pity.pulls, pity.limit)}{line('Mítico', pity.pulls_mitico || 0, pity.limit_mitico)}</>
}

function Parts({ r }) {
  if (r.kind === 'combo') {
    return (
      <ul className="plain-list reveal-parts">
        {(r.payload?.parts || []).map((x, i) => (
          <li key={i}><strong>{x.name || r.name}</strong> <small className="muted">{PART_KINDS.find((k) => k.id === x.kind)?.label.replace(/ \(.*\)/, '') || x.kind}{partDetail(x.kind, x.payload) ? ` · ${partDetail(x.kind, x.payload)}` : ''}</small></li>
        ))}
      </ul>
    )
  }
  const det = partDetail(r.kind, r.payload)
  return det ? <p className="chip big">{det}</p> : null
}

function DrawResult({ res, onClose }) {
  const r = res.rewards[0]
  const rar = rarityInfo(r.rarity)
  const [up, setUp] = useState(reduced())
  useEffect(() => { if (up) return undefined; const t = setTimeout(() => setUp(true), 750); return () => clearTimeout(t) }, [up])
  return (
    <Modal hideClose onClose={onClose}>
      <h3>{roman(res.card.number)} · {res.card.name}</h3>
      {!up ? (
        <div className="reveal-back" role="status" aria-label="Revelando…"><span>🎴</span><small>Revelando…</small></div>
      ) : (
        <div className={`reveal rar-${r.kind === 'nada' ? 'nada' : rar.id} pop`}>
          <small className="rar-label">{r.kind === 'nada' ? 'Azar' : rar.label}</small>
          <h2>{r.name}</h2>
          {r.description && <p>{r.description}</p>}
          <Parts r={r} />
          <Notices notes={allNotes([r])} guaranteed={r.guaranteed} />
        </div>
      )}
      <div className="row end">{!up ? <button className="btn" onClick={() => setUp(true)}>Pular</button> : <button className="btn primary" onClick={onClose}>Ok</button>}</div>
    </Modal>
  )
}

function MultiResult({ res, onClose }) {
  const sorted = useMemo(() => revealOrder(res.rewards || []), [res])
  const [n, setN] = useState(reduced() ? sorted.length : 0)
  useEffect(() => {
    if (n >= sorted.length) return undefined
    const big = rewardScore(sorted[n]) >= rarityRank('epico')
    const t = setTimeout(() => setN(n + 1), n === 0 ? 600 : big ? 1250 : 520)
    return () => clearTimeout(t)
  }, [n, sorted])
  const done = n >= sorted.length
  const best = sorted[sorted.length - 1]
  const bestRar = rarityInfo(best?.rarity)
  return (
    <Modal wide hideClose onClose={onClose}>
      <h3>{roman(res.card.number)} · {res.card.name} — {sorted.length} giros</h3>
      <ul className="tiles">
        {sorted.map((r, i) => {
          const up = i < n
          const big = up && rewardScore(r) >= rarityRank('epico')
          return (
            <li key={i} className={`tile ${up ? `up rar-${r.kind === 'nada' ? 'nada' : r.rarity}` : 'down'}${big ? ' big' : ''}`}>
              {up ? <><small>{r.kind === 'nada' ? 'Azar' : rarityInfo(r.rarity).label}</small><strong>{r.name}</strong>{r.kind === 'combo' ? <em>{(r.payload?.parts || []).length} juntas</em> : null}</> : <span aria-hidden="true">🎴</span>}
            </li>
          )
        })}
      </ul>
      {!done ? <div className="row end"><button className="btn" onClick={() => setN(sorted.length)}>Pular</button></div> : (
        <>
          {best && best.kind !== 'nada' && <div className={`reveal rar-${bestRar.id} best-prize pop`}><small className="rar-label">Melhor prêmio · {bestRar.label}</small><br /><strong>{best.name}</strong></div>}
          <Notices notes={allNotes(sorted)} guaranteed={[...new Set(sorted.map((r) => r.guaranteed).filter(Boolean))]} />
          <PityLine pity={res.pity} />
          <div className="row end"><button className="btn primary" onClick={onClose}>Ok</button></div>
        </>
      )}
    </Modal>
  )
}

function OddsBox({ cardId, charId, spins }) {
  const [info, setInfo] = useState(null)
  useEffect(() => {
    let off = false
    supabase.rpc('card_odds', { p_card: cardId, p_char: charId }).then(({ data }) => { if (!off) setInfo(data || { odds: [], pity: null }) })
    return () => { off = true }
  }, [cardId, charId])
  const odds = info?.odds
  return (
    <>
      <details className="odds-box">
        <summary>Chances desta carta (por raridade)</summary>
        {odds == null ? <p className="muted">Carregando…</p> : odds.length ? (
          <>
            <ul className="odds-list">
              {oddsRows(odds).map((o) => (
                <li key={o.rarity} className={`rar-${o.rarity}`}>
                  <span className="odds-name">{o.rarity === 'nada' ? 'Azar (nada)' : rarityInfo(o.rarity).label}</span>
                  <span className="odds-bar">{o.chance != null && <i style={{ width: `${Math.min(100, o.chance)}%` }} />}</span>
                  <b>{o.chance == null ? '???' : fmtChance(o.chance)}</b>
                </li>
              ))}
            </ul>
            <p className="muted small">Cada giro é independente. Quais recompensas existem em cada raridade é segredo. A chance das raridades ??? é desconhecida.{spins === 10 ? ' Com 10 giros, pelo menos 1 é Épico (ou melhor).' : ''}</p>
          </>
        ) : <p className="muted">Sem informação de chances.</p>}
      </details>
      <PityLine pity={info?.pity} />
    </>
  )
}

function SpinModal({ draw, charId, busy, onClose, onPlay }) {
  const card = draw.cards || {}
  return (
    <Modal onClose={onClose}>
      <h3>Sortear nesta carta?</h3>
      <p><strong>{roman(card.position)} · {card.name}</strong> — o mestre liberou <strong>{draw.spins} giro{draw.spins === 1 ? '' : 's'}</strong>. O resultado é sorteado no servidor e não dá para desfazer.</p>
      {card.description && <p className="muted">{card.description}</p>}
      <OddsBox cardId={draw.card_id} charId={charId} spins={draw.spins} />
      <div className="row end wrap">
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={busy} onClick={onPlay}>{busy ? 'Sorteando…' : `Sortear ${draw.spins}x`}</button>
      </div>
    </Modal>
  )
}

// aposta: o player paga (preço x giros) e o servidor cobra e sorteia na mesma operação
function BetModal({ card, charId, coins, busy, onClose, onPlay }) {
  const [spins, setSpins] = useState(1)
  const n = clampSpins(spins)
  const cost = (card.price || 0) * n
  const poor = coins < cost
  return (
    <Modal onClose={onClose}>
      <h3>Apostar nesta carta?</h3>
      <p><strong>{roman(card.position)} · {card.name}</strong> — {card.price > 0 ? `${card.price} moeda${card.price === 1 ? '' : 's'} por giro` : 'grátis'}. O resultado é sorteado no servidor e não dá para desfazer.</p>
      {card.description && <p className="muted">{card.description}</p>}
      <label className="spin-box">
        <strong>Giros: <span className="chip big">{n}x</span></strong>
        <input type="range" min="1" max={MAX_SPINS} value={n} onChange={(e) => setSpins(clampSpins(e.target.value))} className="spin-range" aria-label="Quantidade de giros" />
      </label>
      <OddsBox cardId={card.id} charId={charId} spins={n} />
      <p className="bet-cost">Custo <CoinBadge coins={cost} /> · seu saldo <CoinBadge coins={coins} /></p>
      {poor && <p className="notice">Moedas insuficientes para {n} giro{n === 1 ? '' : 's'}.</p>}
      <div className="row end wrap">
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={busy || poor} onClick={() => onPlay(card, n)}>{busy ? 'Sorteando…' : cost > 0 ? `Apostar ${cost}` : `Sortear ${n}x`}</button>
      </div>
    </Modal>
  )
}

function Grimoire({ charId, refreshKey }) {
  const [rows, setRows] = useState(null)
  useEffect(() => { supabase.rpc('card_grimoire', { p_char: charId }).then(({ data }) => setRows(data || [])) }, [charId, refreshKey])
  if (rows === null) return <p className="muted">Carregando…</p>
  if (!rows.length) return <Empty>Nenhuma carta liberada ainda.</Empty>
  return (
    <ul className="grimoire">
      {rows.map((c) => (
        <li key={c.card_id} className="skill grim-card">
          <span className="grim-art ph">{roman(c.number)}</span>
          <div className="grim-body">
            <strong>{roman(c.number)} · {c.name}</strong>
            <small className="muted">{c.draws} giro{c.draws === 1 ? '' : 's'}</small>
            <div className="grim-rar">
              {RARITIES.map((r) => {
                const n = c.rarities?.[r.id] || 0
                return <span key={r.id} className={`chip grim-chip ${n ? `rar-${r.id} got` : 'miss'}`} title={n ? `${r.label}: ${n}x` : `${r.label}: ainda não saiu`}>{n ? `${r.label} ×${n}` : (HIDDEN_ODDS.includes(r.id) ? '???' : r.label)}</span>
              })}
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}

export default function CartasTab({ ctx }) {
  const { char, canEdit, master, draws, reloadLists, reload } = ctx
  const [cards, setCards] = useState([])
  const [pick, setPick] = useState('')
  const [spinsN, setSpinsN] = useState(1)
  const [view, setView] = useState('sorteios')
  const [open, setOpen] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState([])
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const [forSale, setForSale] = useState([])
  const [betCard, setBetCard] = useState(null)

  useEffect(() => {
    if (!master) return
    supabase.from('cards').select('id,name,position,active').order('position').then(({ data }) => {
      const list = (data || []).filter((c) => c.active)
      setCards(list)
      if (list[0]) setPick((p) => p || list[0].id)
    })
  }, [master])

  useEffect(() => {
    supabase.rpc('cards_for_bet', { p_char: char.id }).then(({ data }) => setForSale(Array.isArray(data) ? data : []))
  }, [char.id, tick])

  useEffect(() => {
    if (view !== 'historico') return
    supabase.from('card_log').select('*').eq('character_id', char.id).order('created_at', { ascending: false }).limit(40).then(({ data }) => setLog(data || []))
  }, [view, char.id, tick])

  const release = async () => {
    if (!pick) return
    const { error } = await supabase.from('card_draws').insert({ character_id: char.id, card_id: pick, spins: clampSpins(spinsN) })
    if (error) return setErr(error.message)
    setErr('')
    reloadLists()
  }
  const cancel = async (d) => {
    if (!confirm('Cancelar este sorteio liberado?')) return
    await supabase.from('card_draws').delete().eq('id', d.id)
    reloadLists()
  }

  const play = async () => {
    setBusy(true)
    setErr('')
    const { data, error } = await supabase.rpc('draw_card', { p_draw: open.id })
    setBusy(false)
    if (error) { setErr(error.message); setOpen(null); return }
    setOpen(null)
    setResult(data)
    setTick((n) => n + 1)
    await reload()
  }

  const bet = async (card, n) => {
    setBusy(true)
    setErr('')
    const { data, error } = await supabase.rpc('bet_card', { p_char: char.id, p_card: card.id, p_spins: n })
    setBusy(false)
    setBetCard(null)
    if (error) return setErr(error.message)
    setResult(data)
    setTick((x) => x + 1)
    await reload()
  }

  const liberados = draws.filter((d) => d.status === 'liberado')

  return (
    <div className="stack">
      {err && <p className="notice">{err}</p>}
      <div className="row seg" role="group" aria-label="Cartas">
        {[['sorteios', 'Cartas'], ['grimorio', 'Grimório'], ['historico', 'Apostas e sorteios']].map(([k, l]) => (
          <button key={k} className={'btn small' + (view === k ? ' primary' : '')} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>

      {view === 'sorteios' && (
        <>
          <h4>Cartas à venda</h4>
          {forSale.length === 0 && <Empty>Nenhuma carta à venda agora. O mestre define o preço de cada carta.</Empty>}
          <div className="tarot-grid">
            {forSale.map((c) => (
              <div key={c.id} className="tarot-wrap">
                <TarotFace card={c} price={c.price} disabled={!canEdit} onClick={() => setBetCard(c)} label={`Apostar na carta ${c.name}`} />
              </div>
            ))}
          </div>
          <h4>Sorteios liberados pelo mestre</h4>
          {liberados.length === 0 && <Empty>Nenhum sorteio liberado. O mestre libera quando for a hora.</Empty>}
          <div className="tarot-grid">
            {liberados.map((d) => (
              <div key={d.id} className="tarot-wrap">
                <TarotFace card={{ ...(d.cards || {}), name: d.cards?.name || 'Carta' }} spins={d.spins || 1} disabled={!canEdit} onClick={() => setOpen(d)} label={`Sortear a carta ${d.cards?.name}`} />
                {master && <button className="btn small danger" onClick={() => cancel(d)}>Cancelar</button>}
              </div>
            ))}
          </div>
          {master && (
            <div className="add-form">
              <h4>Liberar um sorteio para esta ficha</h4>
              {cards.length === 0 ? <Empty>Crie cartas no Painel do Mestre.</Empty> : (
                <>
                  <div className="row wrap">
                    <select value={pick} onChange={(e) => setPick(e.target.value)}>
                      {cards.map((c) => <option key={c.id} value={c.id}>{roman(c.position)} · {c.name}</option>)}
                    </select>
                    <button className="btn primary" onClick={release}>Liberar</button>
                  </div>
                  <label className="spin-box">
                    <strong>Giros neste sorteio: <span className="chip big">{clampSpins(spinsN)}x</span></strong>
                    <input type="range" min="1" max={MAX_SPINS} value={spinsN} onChange={(e) => setSpinsN(clampSpins(e.target.value))} className="spin-range" />
                    <span className="muted small">Com 10 giros o player tem ao menos 1 Épico (ou melhor) garantido.</span>
                  </label>
                </>
              )}
            </div>
          )}
        </>
      )}

      {view === 'grimorio' && <Grimoire charId={char.id} refreshKey={tick} />}

      {view === 'historico' && (
        log.length === 0 ? <Empty>Nenhuma carta sorteada.</Empty> : (
          <ul className="history">
            {log.map((x) => (
              <li key={x.id} className={x.kind === 'nada' ? 'fail' : HIGH_RARITIES.includes(x.rarity) ? 'crit' : ''}>
                <span className="when">{fmtDate(x.created_at)}</span><b>{x.card_name}</b><span>{x.reward_name}</span><em>{x.kind === 'nada' ? 'azar' : rarityInfo(x.rarity).label}</em>
              </li>
            ))}
          </ul>
        )
      )}

      {betCard && <BetModal card={betCard} charId={char.id} coins={char.coins || 0} busy={busy} onClose={() => setBetCard(null)} onPlay={bet} />}
      {open && <SpinModal draw={open} charId={char.id} busy={busy} onClose={() => setOpen(null)} onPlay={play} />}
      {result && ((result.rewards || []).length > 1 ? <MultiResult res={result} onClose={() => setResult(null)} /> : <DrawResult res={result} onClose={() => setResult(null)} />)}
    </div>
  )
}
