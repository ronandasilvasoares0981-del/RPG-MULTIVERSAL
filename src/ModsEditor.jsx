import { MOD_TARGETS } from './bars'

/** "Status afetados": cada linha = barra + valor (+ ou −) + % ou pontos (altera o máximo da barra). */
export default function ModsEditor({ value, onChange }) {
  const rows = value || []
  const set = (i, patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const used = new Set(rows.map((r) => r.target))
  const add = () => {
    const free = MOD_TARGETS.find((t) => !used.has(t.key)) || MOD_TARGETS[0]
    onChange([...rows, { target: free.key, kind: 'pct', value: '' }])
  }
  return (
    <div className="stack tight">
      {rows.map((r, i) => (
        <div key={i} className="mods-row">
          <select value={r.target} onChange={(e) => set(i, { target: e.target.value })} aria-label="Barra afetada">
            {MOD_TARGETS.map((t) => <option key={t.key} value={t.key}>{t.label} (máximo)</option>)}
          </select>
          <input type="number" step="any" value={r.value} onChange={(e) => set(i, { value: e.target.value })} placeholder="+10 ou -5" aria-label="Valor (use - para diminuir)" />
          <select value={r.kind} onChange={(e) => set(i, { kind: e.target.value })} aria-label="Unidade">
            <option value="pct">%</option>
            <option value="flat">pontos</option>
          </select>
          <button type="button" className="btn small danger" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remover">✕</button>
        </div>
      ))}
      <div className="row"><button type="button" className="btn small" onClick={add}>+ Barra afetada</button></div>
    </div>
  )
}
