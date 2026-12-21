import { ATTR_TARGETS, MOD_TARGETS, isAttrTarget } from './bars'

/** "Afetados": barras (muda o máximo, em % ou pontos) e substatus (bônus em pontos). */
export default function ModsEditor({ value, onChange, allowAttrs = true }) {
  const rows = value || []
  const set = (i, patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const used = new Set(rows.map((r) => r.target))
  const add = (list) => {
    const free = list.find((t) => !used.has(t.key)) || list[0]
    onChange([...rows, { target: free.key, kind: isAttrTarget(free.key) ? 'flat' : 'pct', value: '' }])
  }
  return (
    <div className="stack tight">
      {rows.map((r, i) => (
        <div key={i} className="mods-row">
          <select value={r.target} onChange={(e) => set(i, { target: e.target.value, kind: isAttrTarget(e.target.value) ? 'flat' : r.kind })} aria-label="O que é afetado">
            <optgroup label="Barras (máximo)">
              {MOD_TARGETS.map((t) => <option key={t.key} value={t.key}>{t.label} (máximo)</option>)}
            </optgroup>
            {(allowAttrs || isAttrTarget(r.target)) && (
              <optgroup label="Substatus (bônus)">
                {ATTR_TARGETS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </optgroup>
            )}
          </select>
          <input type="number" step="any" value={r.value} onChange={(e) => set(i, { value: e.target.value })} placeholder="+10 ou -5" aria-label="Valor (use - para diminuir)" />
          {isAttrTarget(r.target)
            ? <span className="muted small">pontos</span>
            : (
              <select value={r.kind} onChange={(e) => set(i, { kind: e.target.value })} aria-label="Unidade">
                <option value="pct">%</option>
                <option value="flat">pontos</option>
              </select>
            )}
          <button type="button" className="btn small danger" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remover">✕</button>
        </div>
      ))}
      <div className="row wrap">
        <button type="button" className="btn small" onClick={() => add(MOD_TARGETS)}>+ Barra afetada</button>
        {allowAttrs && <button type="button" className="btn small" onClick={() => add(ATTR_TARGETS)}>+ Substatus</button>}
      </div>
    </div>
  )
}
