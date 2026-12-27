import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { ATTR_GROUPS, charName, fmtQty, npcLabel } from './lib'
import { attrBonus } from './bars'
import { Empty, NumInput, Section } from './ui'

const LAST = 'rpgm:status-char'
const readLast = () => { try { return localStorage.getItem(LAST) || '' } catch { return '' } }

/** Painel do mestre: escolher um personagem e dar/tirar pontos de cada substatus. */
export default function MasterStatus() {
  const [chars, setChars] = useState([])
  const [sel, setSel] = useState(readLast)
  const [effects, setEffects] = useState([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState({})

  const loadChars = useCallback(() => {
    supabase.from('characters').select('id,data,is_npc,master_data').order('created_at').then(({ data, error }) => {
      if (error) return setErr(error.message)
      setChars(data || [])
    })
  }, [])
  const loadEffects = useCallback(() => {
    if (!sel) return setEffects([])
    supabase.from('effects').select('*').eq('character_id', sel).then(({ data }) => setEffects(data || []))
  }, [sel])

  useEffect(() => {
    loadChars()
    const ch = supabase
      .channel('master-status')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'characters' }, (p) => {
        // o aviso pode vir incompleto: busca a linha de novo
        supabase.from('characters').select('id,data,is_npc,master_data').eq('id', p.new.id).maybeSingle().then(({ data }) => {
          if (data) setChars((l) => l.map((x) => (x.id === data.id ? data : x)))
        })
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'characters' }, loadChars)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'characters' }, loadChars)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'effects' }, () => loadEffects())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [loadChars, loadEffects])
  useEffect(() => { loadEffects() }, [loadEffects])
  useEffect(() => {
    if (!chars.length) return
    if (!chars.some((c) => c.id === sel)) setSel(chars[0].id)
  }, [chars, sel])
  useEffect(() => { try { if (sel) localStorage.setItem(LAST, sel) } catch { /* ignora */ } }, [sel])

  const c = chars.find((x) => x.id === sel)
  const attrs = c?.data?.attrs || {}
  const bonus = attrBonus(effects)

  const apply = async (key, fn, optimistic) => {
    setBusy((b) => ({ ...b, [key]: (b[key] || 0) + 1 }))
    setChars((l) => l.map((x) => (x.id === sel ? { ...x, data: { ...x.data, attrs: { ...(x.data?.attrs || {}), [key]: optimistic } } } : x)))
    const { data, error } = await fn()
    setBusy((b) => ({ ...b, [key]: (b[key] || 1) - 1 }))
    if (error) {
      setErr(/master_attr/.test(error.message) ? 'Rode o arquivo sql/migracao-mestre.sql no Supabase para ativar este painel.' : error.message)
      loadChars()
      return
    }
    setErr('')
    setChars((l) => l.map((x) => (x.id === sel ? { ...x, data: { ...x.data, attrs: data } } : x)))
  }
  const add = (key, delta) => apply(key, () => supabase.rpc('master_attr_add', { p_char: sel, p_key: key, p_delta: delta }), (Number(attrs[key]) || 0) + delta)
  const setVal = (key, v) => apply(key, () => supabase.rpc('master_attr', { p_char: sel, p_key: key, p_value: v }), v)

  if (!chars.length) return <Section title="Status"><Empty>{err || 'Nenhuma ficha ainda.'}</Empty></Section>

  return (
    <Section title="Status dos personagens">
      <div className="stack">
        <label className="field"><span>Personagem</span>
          <select value={sel} onChange={(e) => setSel(e.target.value)}>
            {chars.map((x) => <option key={x.id} value={x.id}>{charName(x)}{x.is_npc ? ` (${npcLabel(x)})` : ''}</option>)}
          </select>
        </label>
        {err && <p className="notice">{err}</p>}
        <div className="ms-groups">
          {ATTR_GROUPS.map((g) => {
            const total = g.fields.reduce((a, [k]) => a + (Number(attrs[k]) || 0) + (bonus[k] || 0), 0)
            return (
              <div key={g.title} className="ms-group">
                <h4><img className="attr-ico" src={`/attrs/${g.icon}.webp`} alt="" /> {g.title} <small className="muted">total {fmtQty(total)}</small></h4>
                {g.fields.map(([k, l]) => (
                  <div key={k} className="ms-row">
                    <span className="ms-name">{l}</span>
                    <button type="button" className="btn small" onClick={() => add(k, -1)} aria-label={`Tirar 1 ponto de ${l}`}>−1</button>
                    <NumInput live={false} className={'ms-val' + (busy[k] ? ' saving' : '')} value={Number(attrs[k]) || 0} onCommit={(v) => setVal(k, v)} aria-label={`${l} (valor base)`} />
                    <button type="button" className="btn small primary" onClick={() => add(k, 1)} aria-label={`Dar 1 ponto em ${l}`}>+1</button>
                    <span className={'ms-bonus' + (bonus[k] ? (bonus[k] > 0 ? ' up' : ' down') : '')} title="Bônus de estados (buff/debuff)">
                      {bonus[k] ? `${bonus[k] > 0 ? '+' : ''}${fmtQty(bonus[k])} buff` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
        <p className="muted small">
          Os botões mudam o valor base do substatus (o player não vê esse número). Para dar um bônus que o player enxerga como “+N”,
          use a aba Sistema da ficha → Bônus de substatus.
        </p>
      </div>
    </Section>
  )
}
