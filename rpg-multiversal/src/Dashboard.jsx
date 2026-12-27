import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { SheetNumbers, SheetSort, sortSheets, useSheetSort } from './SheetSort'
import { cacheGet, cacheSet, defaultData, classText, npcLabel, softSlash } from './lib'

export default function Dashboard({ profile, online }) {
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')
  const [sort, setSort] = useSheetSort()
  const isMaster = profile.role === 'master'

  const load = async () => {
    if (!online) return setList(cacheGet('dash:' + profile.id) || [])
    const { data, error } = await supabase
      .from('characters')
      .select('id,owner_id,is_npc,data,master_data,bars,photo_url,updated_at')
      .order('updated_at', { ascending: false })
    if (error) return setErr(error.message)
    // o mestre enxerga tudo, mas aqui mostramos só as próprias; o resto fica no painel do mestre
    const mine = isMaster ? data.filter((c) => c.owner_id === profile.id) : data
    setList(mine)
    cacheSet('dash:' + profile.id, mine)
  }
  useEffect(() => { load() }, [online])

  const create = async () => {
    const { data, error } = await supabase
      .from('characters')
      .insert({ owner_id: profile.id, data: defaultData(profile.display_name || '') })
      .select('id')
      .single()
    if (error) return setErr(error.message)
    location.hash = '#/ficha/' + data.id
  }

  return (
    <div>
      <div className="row between">
        <h2>Suas fichas</h2>
        {online && <button className="btn primary" onClick={create}>+ Nova ficha</button>}
      </div>
      {err && <p className="notice">{err}</p>}
      {list === null && <p className="muted">Carregando…</p>}
      {list && list.length === 0 && <p className="muted">Nenhuma ficha ainda. Crie a primeira para começar a jornada.</p>}
      {list?.length > 1 && <SheetSort sort={sort} onChange={setSort} />}
      <div className="grid cards-grid">
        {sortSheets(list || [], sort).map((c) => (
          <a key={c.id} href={'#/ficha/' + c.id} className="panel char-card">
            <div className="avatar" style={c.photo_url ? { backgroundImage: `url(${c.photo_url})` } : null}>{!c.photo_url && '🛡'}</div>
            <div>
              <b>{c.data?.name || 'Sem nome'}</b>
              <div className="muted small">
                {softSlash([c.data?.race, classText(c.data, c.master_data)].filter(Boolean).join(' · ')) || 'Sem raça/classe'}
              </div>
              <SheetNumbers c={c} by={sort.by} />
              {c.is_npc && <div className="muted small">{npcLabel(c)}</div>}
            </div>
          </a>
        ))}
      </div>
    </div>
  )
}
