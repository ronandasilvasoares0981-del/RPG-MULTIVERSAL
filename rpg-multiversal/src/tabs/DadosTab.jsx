import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { ATTRS, dotText, fmtDate, fmtQty, uid } from '../lib'
import { QUICK_DICE, attrExpr, quickExpr } from '../dice'
import { Empty, Section } from '../ui'

export function RollResult({ r, onClose }) {
  if (!r) return null
  return (
    <div className={`roll-banner ${r.crit || ''}`} role="status">
      <div>
        <small>{r.label ? `${r.label} · ` : ''}{r.expression}</small>
        <div className="roll-total">{fmtQty(r.total)}{r.crit === 'crit' ? ' · CRÍTICO!' : r.crit === 'fail' ? ' · FALHA CRÍTICA' : ''}</div>
        <small>{dotText(r.text)}</small>
      </div>
      {onClose && <button type="button" className="btn small" onClick={onClose} aria-label="Fechar resultado">✕</button>}
    </div>
  )
}

export default function DadosTab({ ctx }) {
  const { char, setCol, canEdit, master, online, doRoll, last, rollTick } = ctx
  const d = char.data || {}
  const shortcuts = d.shortcuts || []
  const [expr, setExpr] = useState('1d20+Força')
  const [label, setLabel] = useState('')
  const [rolls, setRolls] = useState([])
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    if (!online) return
    const { data } = await supabase.from('rolls').select('*').eq('character_id', char.id).order('created_at', { ascending: false }).limit(40)
    setRolls(data || [])
  }, [char.id, online])

  useEffect(() => {
    load()
    if (!online) return
    const ch = supabase
      .channel('rolls-' + char.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rolls', filter: 'character_id=eq.' + char.id }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, char.id, online, rollTick])

  const go = (e, l) => { setErr(''); const r = doRoll(e, l ?? label); if (r?.error) setErr(r.error) }
  const saveShortcut = () => {
    const e = expr.trim()
    if (!e) return
    setCol('data', (cur) => ({ ...cur, shortcuts: [...(cur.shortcuts || []), { id: uid(), label: label.trim() || e, expr: e }] }))
    setLabel('')
  }

  return (
    <div className="stack">
      <Section title="Rolar dados">
        {!canEdit && <p className="muted">Só o dono da ficha e o mestre rolam por ela.</p>}
        <form className="row wrap" onSubmit={(e) => { e.preventDefault(); go(expr) }}>
          <input value={expr} onChange={(e) => setExpr(e.target.value)} aria-label="Expressão de dados" placeholder="1d20+Força+2" spellCheck={false} />
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Para quê? (opcional)" />
          <button className="btn primary" type="submit" disabled={!canEdit}>Rolar</button>
        </form>
        {err && <p className="notice">{err}</p>}
        <p className="muted small">
          Exemplos: <code>1d20+Força+2</code> · <code>2d6+1d4</code> · <code>2d20kh1</code> (vantagem) · <code>2d20kl1</code> (desvantagem).
          Atributos: {ATTRS.map((a) => a.label).join(', ')}.
        </p>
        <div className="chips">
          {QUICK_DICE.map((n) => <button key={n} className="btn small" disabled={!canEdit} onClick={() => go(quickExpr(n), '')}>d{n}</button>)}
          <button className="btn small" disabled={!canEdit} onClick={() => go('2d20kh1', 'Vantagem')}>Vantagem</button>
          <button className="btn small" disabled={!canEdit} onClick={() => go('2d20kl1', 'Desvantagem')}>Desvantagem</button>
        </div>
        <div className="chips">
          {ATTRS.map((a) => (
            <button key={a.key} className="btn small" disabled={!canEdit} onClick={() => go(attrExpr(a.key), a.label)}>
              <img src={`/attrs/${a.group}.webp`} alt="" width="18" height="18" style={{ verticalAlign: 'middle' }} /> {a.label}{master ? ` (${fmtQty(d.attrs?.[a.key])})` : ''}
            </button>
          ))}
        </div>
        <RollResult r={last} />
      </Section>

      <Section title="Atalhos salvos">
        {shortcuts.length === 0 && <Empty>Nenhum atalho ainda.</Empty>}
        <div className="chips">
          {shortcuts.map((s) => (
            <span key={s.id} className="chip">
              <button type="button" disabled={!canEdit} onClick={() => go(s.expr, s.label)} title={s.expr}>{s.label}</button>
              {canEdit && <button type="button" aria-label={`Remover atalho ${s.label}`} onClick={() => setCol('data', (cur) => ({ ...cur, shortcuts: (cur.shortcuts || []).filter((x) => x.id !== s.id) }))}>✕</button>}
            </span>
          ))}
        </div>
        {canEdit && <button className="btn small" onClick={saveShortcut}>Salvar “{expr.trim() || '…'}” como atalho</button>}
      </Section>

      <Section title="Histórico desta ficha">
        {rolls.length === 0 && <Empty>Nenhuma rolagem ainda.</Empty>}
        <ul className="history">
          {rolls.map((r) => (
            <li key={r.id} className={r.detail?.crit || ''}>
              <span className="when">{fmtDate(r.created_at)}</span>
              <code>{r.expr}</code>
              {r.label && <em>{r.label}</em>}
              <span className="muted small">{dotText((master ? r.detail?.text : r.detail?.text_public || r.detail?.text) || (r.detail?.dice ? `[${r.detail.dice.join(', ')}]` : ''))}</span>
              <strong>{fmtQty(r.total)}</strong>
              {r.detail?.crit && <em>{r.detail.crit === 'crit' ? 'crítico' : 'falha crítica'}</em>}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  )
}
