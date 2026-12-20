import { FX_BUFF, FX_DEBUFF, fxLabel } from './lib'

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
  return (
    <label className={'field' + (locked ? ' locked' : '')}>
      <span>
        {label}
        {lockNote && <em title="Só o mestre edita"> 🔒</em>}
      </span>
      <input
        type="number"
        value={value ?? 0}
        disabled={locked}
        onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
      />
    </label>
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
