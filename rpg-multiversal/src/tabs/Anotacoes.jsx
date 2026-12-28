import { useState } from 'react'
import { fmtQty, uid } from '../lib'
import { QtyInput, Section } from '../ui'
import CustoRanks from '../CustoRanks'
import { classRows, countPoints, pendingPoints, startNotes } from '../points'

const SHOW = 8
// data local do aparelho (toISOString viraria o dia às 21h no Brasil)
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const br = (iso) => String(iso || '').slice(0, 10).split('-').reverse().join('/')

/** Pontos guardados e histórico, embaixo da história. Só o mestre muda (master_data.notes). */
export default function Anotacoes({ ctx }) {
  const { char, setCol, canEdit, master } = ctx
  const [all, setAll] = useState(false)
  const [editing, setEditing] = useState(false)
  const [line, setLine] = useState('')
  const d = char.data || {}
  const m = char.master_data || {}
  const notes = m.notes
  const edit = master && canEdit
  if (!notes && (!edit || char.is_npc)) return null

  // sempre a partir do estado mais novo da ficha
  const change = (fn) => setCol('master_data', (cur) => ({ ...cur, notes: fn(cur.notes || startNotes(d, cur, today(), uid)) }))
  if (!notes) {
    return (
      <Section title="Anotações">
        <button type="button" className="btn small" onClick={() => change((x) => x)}>Começar a contar os pontos</button>
      </Section>
    )
  }

  const pend = edit ? pendingPoints(d, m) : null
  const count = (each) => setCol('master_data', (cur) => countPoints(d, cur, today(), uid, each))
  const rows = classRows(d, m).map((c) => ({ ...c, pts: Number(notes.classes?.[c.id]?.pts) || 0 }))
  const log = notes.log || []
  const setClass = (c, pts) => change((x) => ({ ...x, classes: { ...x.classes, [c.id]: { name: c.name, level: c.level, ...x.classes?.[c.id], pts } } }))
  const total = (label, hint, k) => (
    <div className="note-tile">
      <span>{label}</span>
      {editing ? <QtyInput live value={notes[k] || 0} onCommit={(v) => change((x) => ({ ...x, [k]: v }))} aria-label={label} /> : <b>{fmtQty(notes[k] || 0)}</b>}
      <small className="muted">{hint}</small>
    </div>
  )
  const shownRows = editing ? rows : rows.filter((r) => r.pts > 0)

  return (
    <Section title="Anotações" right={edit ? <button type="button" className="btn small" onClick={() => setEditing((e) => !e)}>{editing ? 'Pronto' : 'Editar'}</button> : null}>
      <div className="stack">
        {pend && (
          <div className="notice good" role="status">
            <b>Falta contar</b>
            <ul className="note-pend">
              {pend.level && <li>Nível {pend.level.from} → {pend.level.to}: +{pend.level.status + pend.level.bonus}{pend.level.low ? ` a ${pend.level.status + pend.level.bonus + pend.level.low}` : ''} de Status, +{pend.level.upgrade} de Upgrade</li>}
              {pend.classes.map((c) => <li key={c.id}>{c.name} {c.from} → {c.level}: +{c.level - c.from} de classe</li>)}
            </ul>
            <div className="row wrap">
              {pend.level?.low ? [2, 3].map((k) => <button key={k} type="button" className="btn small primary" onClick={() => count(k)}>Somar com {k} por nível</button>) : <button type="button" className="btn small primary" onClick={() => count(2)}>Somar os pontos</button>}
            </div>
          </div>
        )}
        <div className="note-tiles">
          {total('Pontos de Status', 'para distribuir', 'status')}
          {total('Pontos de Upgrade', 'magia, passiva comum ou de raça', 'upgrade')}
        </div>
        <div>
          <h4 style={{ margin: '0 0 6px' }}>Pontos de classe</h4>
          {shownRows.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Nenhum ponto guardado.</p> : (
            <div className="row wrap">
              {shownRows.map((c) => (
                <span key={c.id} className="chip">{c.name} {editing ? <QtyInput live value={c.pts} onCommit={(v) => setClass(c, v)} aria-label={`Pontos de ${c.name}`} /> : <b>{fmtQty(c.pts)}</b>}</span>
              ))}
            </div>
          )}
        </div>
        <CustoRanks open />
        <div>
          <h4 style={{ margin: '0 0 6px' }}>Histórico</h4>
          <ul className="history">
            {(all ? log : log.slice(0, SHOW)).map((x) => (
              <li key={x.id}>
                <span className="when">{br(x.at)}</span>
                <span style={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>{x.text}</span>
                {editing && <button type="button" className="btn small danger" onClick={() => change((n) => ({ ...n, log: n.log.filter((y) => y.id !== x.id) }))} aria-label={`Apagar anotação: ${x.text}`}>Apagar</button>}
              </li>
            ))}
          </ul>
          {log.length > SHOW && <button type="button" className="linkish" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Mostrar menos' : `Ver tudo (${log.length})`}</button>}
          {editing && (
            <form className="row wrap" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); const text = line.trim(); if (!text) return; change((n) => ({ ...n, log: [{ id: uid(), at: today(), text }, ...(n.log || [])] })); setLine('') }}>
              <input value={line} onChange={(e) => setLine(e.target.value)} placeholder="Nova anotação" aria-label="Nova anotação" style={{ flex: '1 1 200px', width: 'auto', minWidth: 0 }} />
              <button type="submit" className="btn small primary">Anotar</button>
            </form>
          )}
        </div>
      </div>
    </Section>
  )
}
