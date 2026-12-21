import { useId, useState } from 'react'
import { FX_BUFF, FX_DEBUFF, fxLabel, npcLabel, npcType } from './lib'

const INT = /^\s*-?\d+\s*$/
/**
 * Campo numérico que aceita apagar e digitar negativo sem "pular" para 0.
 * live: envia a cada número válido digitado; senão só ao sair do campo / Enter.
 */
export function NumInput({ value, onCommit, live = true, disabled, ...rest }) {
  const [draft, setDraft] = useState(null)
  const commit = (s) => { if (INT.test(s)) { const n = parseInt(s, 10); if (n !== Number(value)) onCommit(n) } }
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      disabled={disabled}
      value={draft ?? String(value ?? 0)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => { const s = e.target.value.replace(/[^\d-]/g, ''); setDraft(s); if (live) commit(s) }}
      onBlur={() => { if (draft !== null) { if (!live) commit(draft); setDraft(null) } }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur() } }}
    />
  )
}

export function Field({ label, value, onChange, locked, textarea, type = 'text', placeholder, rows = 3, lockNote }) {
  return (
    <label className={'field' + (locked ? ' locked' : '')}>
      <span>
        {label}
        {lockNote && <em title="Só o mestre edita"> 🔒</em>}
      </span>
      {textarea ? (
        <textarea rows={rows} value={value ?? ''} disabled={locked} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input type={type} value={value ?? ''} disabled={locked} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  )
}

export function Num({ label, value, onChange, locked, lockNote }) {
  const id = useId()
  // <div> e não <label>: dentro de um <label>, qualquer clique no rótulo ou no espaço vazio aciona o primeiro botão (o "−")
  return (
    <div className={'field' + (locked ? ' locked' : '')}>
      <span>
        <label htmlFor={id}>{label}</label>
        {lockNote && <em title="Só o mestre edita"> 🔒</em>}
      </span>
      {locked ? (
        <input id={id} type="text" value={value ?? 0} disabled />
      ) : (
        <span className="num-step">
          <button type="button" className="btn small" onClick={() => onChange((Number(value) || 0) - 1)} aria-label={`${label} menos 1`}>−</button>
          <NumInput id={id} value={value ?? 0} onCommit={onChange} />
          <button type="button" className="btn small" onClick={() => onChange((Number(value) || 0) + 1)} aria-label={`${label} mais 1`}>+</button>
        </span>
      )}
    </div>
  )
}

export function Section({ title, children, right }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>{title}</h3>
        {right}
      </div>
      {children}
    </section>
  )
}

export function Meter({ label, value, color, text, img }) {
  return (
    <div className="meter">
      {img && <img className="orb" src={img} alt="" />}
      <div className="meter-body">
      <div className="meter-top">
        <span>{label}</span>
        <b>{text ?? value + '%'}</b>
      </div>
      <div className="meter-track">
        <div className="meter-fill" style={{ width: value + '%', background: color }} />
      </div>
      </div>
    </div>
  )
}

export function Modal({ children, onClose, wide, hideClose }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className={'modal' + (wide ? ' wide' : '')} onClick={(e) => e.stopPropagation()}>
        {children}
        {!hideClose && (
          <div style={{ textAlign: 'right', marginTop: 12 }}>
            <button className="btn" onClick={onClose}>Fechar</button>
          </div>
        )}
      </div>
    </div>
  )
}

export const Empty = ({ children }) => <p className="muted">{children}</p>

export function Fx({ icon, kind, size = 38 }) {
  if (icon && icon.includes('/')) return <img className="fx" src={`/fx/${icon}.webp`} alt="" width={size} height={size} />
  return <span className="eicon">{icon || (kind === 'buff' ? '▲' : '▼')}</span>
}

export function IconPicker({ kind, value, onChange }) {
  const folder = kind === 'debuff' ? 'debuff' : 'buff'
  const list = folder === 'debuff' ? FX_DEBUFF : FX_BUFF
  return (
    <div className="icon-picker">
      <button type="button" className={'ico' + (!value ? ' on' : '')} onClick={() => onChange('')} title="Sem ícone">∅</button>
      {list.map((slug) => {
        const v = folder + '/' + slug
        return (
          <button type="button" key={v} className={'ico' + (value === v ? ' on' : '')} onClick={() => onChange(v)} title={fxLabel(slug)}>
            <img src={`/fx/${v}.webp`} alt={fxLabel(slug)} width="32" height="32" loading="lazy" />
          </button>
        )
      })}
    </div>
  )
}

/** Selo do NPC: NPC, Monstro ou Boss. */
export function NpcBadge({ c }) {
  const t = npcType(c)
  if (!t) return null
  return <span className={`badge npc-${t}`}>{t === 'boss' ? '☠ ' : t === 'monstro' ? '🐾 ' : ''}{npcLabel(c)}</span>
}

