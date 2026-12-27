import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { charName, fmtDate, fmtQty } from './lib'
import { Empty, Section } from './ui'

const KINDS = { tela: 'A tela quebrou', script: 'Erro no site', abrir: 'O site não abriu' }

const pageName = (page, chars) => {
  const [a, b] = page.split('/').filter(Boolean)
  if (!a) return 'Lista de fichas'
  if (a === 'ficha') return `Ficha${chars[b] ? ` de ${chars[b]}` : ''}`
  return { mapa: 'Mapa', party: 'Party', mestre: 'Painel do Mestre', ler: 'Link de leitura' }[a] || page
}

/** Painel do mestre: erros que aconteceram na tela de quem usa o site. */
export default function MasterErrors() {
  const [list, setList] = useState(null)
  const [users, setUsers] = useState({})
  const [chars, setChars] = useState({})
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('client_errors').select('*').order('last_at', { ascending: false }).limit(100)
    if (error) {
      setErr(/client_errors/.test(error.message) ? 'Rode o arquivo sql/migracao-erros.sql no Supabase para ativar esta lista.' : error.message)
      setList([])
      return
    }
    setErr('')
    setList(data || [])
    const { data: ps } = await supabase.from('profiles').select('id,display_name,email')
    setUsers(Object.fromEntries((ps || []).map((p) => [p.id, p.display_name || p.email])))
    const ids = [...new Set((data || []).map((e) => e.page.match(/^\/ficha\/([0-9a-f-]{36})$/)?.[1]).filter(Boolean))]
    if (ids.length) {
      const { data: cs } = await supabase.from('characters').select('id,data').in('id', ids)
      setChars(Object.fromEntries((cs || []).map((c) => [c.id, charName(c)])))
    }
  }, [])
  useEffect(() => { load() }, [load])

  const clear = async () => {
    if (!confirm('Apagar todos os erros desta lista? Isso não mexe nas fichas.')) return
    const { error } = await supabase.from('client_errors').delete().lte('last_at', new Date().toISOString())
    if (error) setErr(error.message)
    else load()
  }

  return (
    <Section title="Erros do site" right={list?.length > 0 && <button type="button" className="btn small" onClick={clear}>Apagar lista</button>}>
      <p className="muted small">Quando algo quebra na tela de alguém, aparece aqui. Só o mestre vê. Some sozinho depois de 30 dias.</p>
      {err && <p className="notice">{err}</p>}
      {!err && list?.length === 0 && <Empty>Nenhum erro registrado.</Empty>}
      {(list || []).map((e) => (
        <div key={e.id} className="skill">
          <div className="grow" style={{ minWidth: 0 }}>
            <b>{KINDS[e.kind] || KINDS.script}</b> <span className="badge">{pageName(e.page, chars)}</span>{e.times > 1 && <> <span className="badge">{fmtQty(e.times)}×</span></>}
            <p className="small" style={{ margin: '4px 0', overflowWrap: 'anywhere' }}>{e.message}</p>
            <span className="muted small">{users[e.user_id] || '…'} · {fmtDate(e.last_at)} · {e.device}{e.version ? ` · versão ${e.version}` : ''}</span>
            {e.stack && (
              <details className="small">
                <summary>Detalhes técnicos</summary>
                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 220, overflow: 'auto' }}>{e.stack}</pre>
              </details>
            )}
          </div>
        </div>
      ))}
    </Section>
  )
}
