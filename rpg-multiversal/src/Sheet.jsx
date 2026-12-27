import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { cacheGet, cacheSet, defaultData, useInstall, classText, NPC_TYPES, npcLabel, npcType } from './lib'
import { exportSheet, parseImport } from './sheetfile'
import { formatRoll, roll } from './dice'
import { effectiveAttrs } from './bars'
import { Modal, NpcBadge } from './ui'
import GeralTab from './tabs/GeralTab'
import FichaTab from './tabs/FichaTab'
import SistemaTab from './tabs/SistemaTab'
import SkillsTab from './tabs/SkillsTab'
import LojaTab from './tabs/LojaTab'
import ItensTab from './tabs/ItensTab'
import DadosTab, { RollResult } from './tabs/DadosTab'
import CartaoTab from './tabs/CartaoTab'
import HistoriaTab from './tabs/HistoriaTab'

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
/** Mescla 3 vias: aplica sobre "theirs" só o que mudou de "base" para "mine". */
export function merge3(base, mine, theirs) {
  if (same(mine, base)) return theirs
  if (!isObj(mine) || !isObj(base) || !isObj(theirs)) return mine
  const out = { ...theirs }
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (same(mine[k], base[k])) continue
    if (!(k in mine)) delete out[k]
    else out[k] = merge3(base[k], mine[k], theirs[k])
  }
  return out
}

const SECTIONS = [
  ['geral', 'Visão geral', 's-geral'],
  ['ficha', 'Ficha', 's-info'],
  ['historia', 'História', 's-historico'],
  ['sistema', 'Sistema', 's-sistema'],
  ['skills', 'Skills', 's-skills'],
  ['loja', 'Loja', 's-loja'],
  ['itens', 'Itens', 'm-inventario'],
  ['dados', 'Dados', 's-dados'],
  ['cartao', 'Cartão', 's-cartao']
]

function ShareModal({ char, onClose }) {
  const url = `${location.origin}${location.pathname}#/ler/${char.share_token}`
  const [ok, setOk] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setOk(true) } catch { setOk(false) }
  }
  return (
    <Modal onClose={onClose}>
      <h3>Link de leitura</h3>
      <p className="muted">Qualquer pessoa com o link vê a ficha, sem entrar e sem poder editar.</p>
      <div className="row">
        <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Link de leitura" />
        <button className="btn primary" onClick={copy}>{ok ? 'Copiado ✓' : 'Copiar'}</button>
      </div>
    </Modal>
  )
}

function InstallModal({ install, onClose }) {
  return (
    <Modal onClose={onClose}>
      <h3>Instalar app</h3>
      {install.isIOS ? (
        <ol>
          <li>Abra este site no <b>Safari</b>.</li>
          <li>Toque em <b>Compartilhar</b> (quadrado com seta).</li>
          <li>Escolha <b>Adicionar à Tela de Início</b>.</li>
        </ol>
      ) : install.canPrompt ? (
        <>
          <p>Instale para abrir em tela cheia, usar mais rápido e ler a ficha offline.</p>
          <button className="btn primary" onClick={async () => { await install.prompt(); onClose() }}>Instalar agora</button>
        </>
      ) : <p>Use o menu do navegador e escolha “Instalar app” ou “Adicionar à tela inicial”.</p>}
    </Modal>
  )
}

export default function Sheet({ id, profile, online }) {
  const [char, setChar] = useState(null)
  const [effects, setEffects] = useState([])
  const [draws, setDraws] = useState([])
  const [tab, setTab] = useState('geral')
  const [skillSub, setSkillSub] = useState(null) // null = tela de escolha do caminho
  const [shopSub, setShopSub] = useState('loja') // 'loja' | 'cartas'
  const [menu, setMenu] = useState(false)
  const [modal, setModal] = useState('')
  const [last, setLast] = useState(null)
  const [rollTick, setRollTick] = useState(0)
  const install = useInstall()
  const fileRef = useRef(null)
  const [status, setStatus] = useState('')
  const [notFound, setNotFound] = useState(false)
  const pending = useRef({})
  const timer = useRef(null)
  const ver = useRef(0)
  const charRef = useRef(null)
  const base = useRef({}) // valor de cada coluna no servidor antes das edições pendentes
  const saving = useRef(false)

  const isMaster = profile.role === 'master'
  const isOwner = !!char && char.owner_id === profile.id
  const canEdit = online && !!char && (isMaster || (isOwner && !char.is_npc))
  const master = online && isMaster

  const reloadLists = useCallback(async () => {
    const [e, d] = await Promise.all([
      supabase.from('effects').select('*').eq('character_id', id).order('created_at'),
      supabase.from('card_draws').select('*, cards(name,position,image,description)').eq('character_id', id).order('created_at', { ascending: false })
    ])
    setEffects(e.data || [])
    setDraws(d.data || [])
  }, [id])

  const load = useCallback(async () => {
    if (!navigator.onLine) {
      const c = cacheGet('sheet:' + id)
      if (!c) return setNotFound(true)
      charRef.current = c.char
      ver.current = c.char.version
      setChar(c.char); setEffects(c.effects); setDraws(c.draws)
      return
    }
    const [c, e, d] = await Promise.all([
      supabase.from('characters').select('*').eq('id', id).maybeSingle(),
      supabase.from('effects').select('*').eq('character_id', id).order('created_at'),
      supabase.from('card_draws').select('*, cards(name,position,image,description)').eq('character_id', id).order('created_at', { ascending: false })
    ])
    if (!c.data) return setNotFound(true)
    charRef.current = c.data
    ver.current = c.data.version
    pending.current = {}
    base.current = {}
    setChar(c.data); setEffects(e.data || []); setDraws(d.data || [])
  }, [id])

  useEffect(() => { load() }, [load])

  // guarda uma cópia para o modo offline (só leitura)
  useEffect(() => {
    if (char && online) cacheSet('sheet:' + id, { char, effects, draws })
  }, [char, effects, draws, online, id])

  // tempo real: o aviso do Supabase é só um SINAL de que a ficha mudou. Ele pode chegar incompleto
  // (fichas grandes vêm sem algumas colunas), então sempre buscamos a ficha inteira de novo.
  const refreshT = useRef(null)
  const busy = () => Object.keys(pending.current).length > 0 || !!timer.current || saving.current
  const refresh = useCallback(async () => {
    clearTimeout(refreshT.current)
    // editando ou salvando agora: tenta daqui a pouco (o salvamento já mescla com a versão nova)
    if (busy()) { refreshT.current = setTimeout(refresh, 800); return }
    const { data } = await supabase.from('characters').select('*').eq('id', id).maybeSingle()
    if (!data || data.version <= ver.current) return
    if (busy()) { refreshT.current = setTimeout(refresh, 800); return }
    charRef.current = data
    ver.current = data.version
    setChar(data)
  }, [id])

  useEffect(() => {
    if (!online) return
    const ch = supabase
      .channel('sheet-' + id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'characters', filter: 'id=eq.' + id }, (p) => {
        if (p.new?.version && p.new.version <= ver.current) return // é o eco do nosso próprio salvamento
        clearTimeout(refreshT.current)
        refreshT.current = setTimeout(refresh, 250) // junta vários avisos seguidos numa busca só
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'effects', filter: 'character_id=eq.' + id }, reloadLists)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'card_draws', filter: 'character_id=eq.' + id }, reloadLists)
      .subscribe((st) => { if (st === 'SUBSCRIBED') refresh() }) // reconectou: pode ter perdido avisos
    // voltou para a aba / o celular acordou: confere se mudou algo
    const wake = () => { if (document.visibilityState === 'visible') { refresh(); reloadLists() } }
    document.addEventListener('visibilitychange', wake)
    return () => { clearTimeout(refreshT.current); document.removeEventListener('visibilitychange', wake); supabase.removeChannel(ch) }
  }, [id, online, reloadLists, refresh])

  // salvamento automático com bloqueio otimista (coluna "version").
  // Se o mestre e o player mexerem na ficha ao mesmo tempo, as mudanças são
  // mescladas campo a campo (em vez de descartar a edição de quem salvou depois).
  const save = useCallback(async () => {
    timer.current = null
    if (saving.current) { timer.current = setTimeout(save, 300); return }
    const cols = pending.current
    if (!Object.keys(cols).length) return
    const bases = {}
    for (const k of Object.keys(cols)) { bases[k] = base.current[k]; delete base.current[k] }
    pending.current = {}
    saving.current = true
    setStatus('Salvando…')
    let send = cols
    let version = ver.current
    let row = null
    let err = null
    for (let i = 0; i < 4 && !row && !err; i++) {
      const { data, error } = await supabase.from('characters').update(send).eq('id', id).eq('version', version).select().maybeSingle()
      if (error) { err = error; break }
      if (data) { row = data; break }
      // outra pessoa salvou antes: pega a versão nova e reaplica só o que mudou aqui
      const { data: fresh, error: e2 } = await supabase.from('characters').select('*').eq('id', id).maybeSingle()
      if (e2 || !fresh) { err = e2 || { message: 'Ficha não encontrada' }; break }
      send = {}
      for (const k of Object.keys(cols)) send[k] = merge3(bases[k], cols[k], fresh[k])
      version = fresh.version
    }
    saving.current = false
    if (err || !row) {
      setStatus('⚠ ' + (err ? err.message : 'A ficha mudou em outro lugar — recarregada'))
      await load()
      return
    }
    ver.current = row.version
    const next = { ...row }
    for (const k of Object.keys(pending.current)) {
      next[k] = merge3(base.current[k], charRef.current[k], row[k])
      pending.current[k] = next[k]
      base.current[k] = row[k]
    }
    charRef.current = next
    setChar(next)
    if (Object.keys(pending.current).length) { clearTimeout(timer.current); timer.current = setTimeout(save, 300) }
    else setStatus('Salvo ✓')
  }, [id, load])

  useEffect(() => () => { clearTimeout(timer.current); save() }, [save])

  const setCol = (col, val) => {
    const cur = charRef.current
    // proteção: se a coluna não veio do servidor, recarrega em vez de salvar algo pela metade
    if (typeof val === 'function' && ['data', 'master_data', 'skills', 'bars'].includes(col) && (cur[col] == null || typeof cur[col] !== 'object')) {
      setStatus('⚠ Ficha incompleta — recarregando')
      load()
      return
    }
    const next = { ...cur, [col]: typeof val === 'function' ? val(cur[col]) : val }
    if (!(col in base.current)) base.current[col] = cur[col]
    charRef.current = next
    setChar(next)
    pending.current[col] = next[col]
    clearTimeout(timer.current)
    timer.current = setTimeout(save, 700)
    setStatus('Editando…')
  }

  const goto = (to) => {
    let [t, sub] = String(to).split(':')
    if (t === 'skills' && sub === 'cartas') t = 'loja' // o sorteio mora na aba Loja
    setTab(t)
    if (t === 'loja') setShopSub(sub === 'cartas' ? 'cartas' : 'loja')
    else if (sub) setSkillSub(sub)
    else if (t === 'skills') setSkillSub(null)
    setMenu(false)
  }

  const doRoll = (expr, label = '') => {
    const c = charRef.current
    if (!c) return { error: 'Ficha não carregada' }
    let res
    try {
      // confere a expressão aqui (erro aparece na hora); a conta usa substatus + bônus de estados
      res = roll(expr, effectiveAttrs(c.data?.attrs, effects))
    } catch (e) {
      return { error: e.message }
    }
    if (!online) {
      // sem internet: rola só nesta tela (não entra no histórico)
      setLast({ ...res, text: formatRoll(res), label })
      return res
    }
    // com internet: o SERVIDOR sorteia e grava no histórico (ninguém consegue forjar o resultado)
    setLast({ expression: res.expression, total: '…', text: 'Rolando…', label, rolling: true })
    supabase.rpc('roll_dice', { p_char: id, p_expr: expr, p_label: label }).then(({ data, error }) => {
      if (!error && data) { setLast({ ...data, label }); setRollTick((n) => n + 1); return }
      if (error && /roll_dice/.test(error.message || '')) {
        // banco ainda sem sql/migracao-dados.sql: jeito antigo
        const text = formatRoll(res)
        setLast({ ...res, text, label })
        supabase.from('rolls').insert({
          character_id: id, user_id: profile.id, label, expr: res.expression, total: res.total,
          detail: { parts: res.parts, crit: res.crit, text, text_public: formatRoll(res, true) }
        }).then(() => setRollTick((n) => n + 1))
        return
      }
      setLast({ expression: res.expression, total: '—', text: error?.message || 'Falha ao rolar', label })
    })
    return res
  }

  const exportJson = () => {
    const blob = new Blob([exportSheet(charRef.current)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `ficha-${((charRef.current.data?.name || 'personagem').toLowerCase().replace(/[^a-z0-9]+/g, '-'))}.json`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 3000)
    setMenu(false)
  }
  const importJson = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try {
      const o = parseImport(await f.text(), charRef.current)
      const resumo = master
        ? [o.summary, o.warnings.length > 0 && `Avisos:\n${o.warnings.slice(0, 8).map((w) => `• ${w}`).join('\n')}${o.warnings.length > 8 ? `\n• e mais ${o.warnings.length - 8}` : ''}`]
        : ['Entram só os dados da ficha, a história e os itens. Barras, levels, substatus e skills são do mestre.']
      if (!confirm([`Substituir os dados desta ficha pelos de "${o.data.name || 'Sem nome'}"?`, ...resumo].filter(Boolean).join('\n\n'))) return
      setCol('data', { ...o.data, ...(master ? {} : { attrs: charRef.current.data?.attrs || defaultData().attrs }) })
      if (master) {
        // as anotações de pontos da ficha não voltam no tempo com um arquivo antigo
        if (o.master_data) setCol('master_data', { ...o.master_data, notes: charRef.current.master_data?.notes ?? o.master_data.notes })
        if (o.bars) setCol('bars', o.bars)
        if (o.skills) setCol('skills', o.skills)
      }
    } catch (err) { alert(err.message) }
    setMenu(false)
  }

  if (notFound) return <p className="notice">Ficha não encontrada (ou você não tem acesso a ela).</p>
  if (!char) return <p className="muted">Carregando ficha…</p>

  const ctx = { char, setCol, canEdit, master, isMaster, isOwner, online, effects, draws, profile, reload: load, reloadLists, goto, doRoll, last, rollTick, skillSub, setSkillSub, shopSub, setShopSub }
  const d = char.data || {}
  const statusTxt = !online ? 'Somente leitura (offline)' : !canEdit ? 'Somente leitura' : status || 'Salvo ✓'
  const cur = SECTIONS.find((x) => x[0] === tab)

  return (
    <div>
      <div className="subbar">
        <button type="button" className="btn small menu-btn" onClick={() => setMenu(true)} aria-label="Abrir menu da ficha" aria-expanded={menu}>☰</button>
        <div className="subbar-title">
          <strong>{d.name || 'Sem nome'}<NpcBadge c={char} /></strong>
          <span>{[d.race, classText(d, char.master_data)].filter(Boolean).join(' · ') || 'Preencha raça e classe'} · {cur?.[1]}</span>
        </div>
        <span className="save-state">{statusTxt}</span>
      </div>

      {menu && (
        <div className="drawer-back" onMouseDown={(e) => { if (e.target === e.currentTarget) setMenu(false) }}>
          <aside className="drawer" aria-label="Menu da ficha">
            <div className="drawer-head"><strong>Ficha</strong><button type="button" className="btn small" onClick={() => setMenu(false)} aria-label="Fechar menu">✕</button></div>
            <nav className="drawer-nav">
              {SECTIONS.map(([k, l, ico]) => (
                <button type="button" key={k} className={tab === k ? 'on' : ''} onClick={() => goto(k)}>
                  <img src={`/ui/${ico}.webp`} alt="" width="32" height="32" /><span>{l}</span>
                </button>
              ))}
            </nav>
            <div className="drawer-actions">
              <small>Ações</small>
              <button type="button" onClick={exportJson}><img src="/ui/s-exportar.webp" alt="" width="26" height="26" /><span>Exportar (JSON)</span></button>
              {canEdit && <button type="button" onClick={() => fileRef.current?.click()}><img src="/ui/s-importar.webp" alt="" width="26" height="26" /><span>Importar (JSON)</span></button>}
              <button type="button" onClick={() => { setModal('share'); setMenu(false) }}><img src="/ui/s-link.webp" alt="" width="26" height="26" /><span>Link de leitura</span></button>
              {!install.installed && <button type="button" onClick={() => { setModal('install'); setMenu(false) }}><img src="/ui/s-instalar.webp" alt="" width="26" height="26" /><span>Instalar app</span></button>}
              <button type="button" onClick={() => { location.hash = '#/mapa' }}><img src="/ui/s-mapa.webp" alt="" width="26" height="26" /><span>Mapa</span></button>
              <button type="button" onClick={() => { location.hash = '#/' }}><img src="/ui/s-voltar.webp" alt="" width="26" height="26" /><span>Voltar às fichas</span></button>
            </div>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={importJson} />
          </aside>
        </div>
      )}

      <div className="sheet-body">
        {char.is_npc && (
          <div className="notice npc-bar">
            <span>{npcLabel(char)} — {isMaster ? 'só você (mestre) edita.' : 'compartilhado pelo mestre, somente leitura.'}</span>
            {master && (
              <label className="inline">Tipo
                <select value={npcType(char)} onChange={(e) => setCol('master_data', (cur) => ({ ...(cur || {}), npc_type: e.target.value }))} style={{ width: 'auto' }}>
                  {NPC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        {tab === 'geral' && <GeralTab ctx={ctx} />}
        {tab === 'ficha' && <FichaTab ctx={ctx} />}
        {tab === 'historia' && <HistoriaTab ctx={ctx} />}
        {tab === 'sistema' && <SistemaTab ctx={ctx} />}
        {tab === 'skills' && <SkillsTab ctx={ctx} />}
        {tab === 'loja' && <LojaTab ctx={ctx} />}
        {tab === 'itens' && <ItensTab ctx={ctx} />}
        {tab === 'dados' && <DadosTab ctx={ctx} />}
        {tab === 'cartao' && <CartaoTab ctx={ctx} />}
      </div>

      {last && tab !== 'dados' && <div className="roll-dock"><RollResult r={last} onClose={() => setLast(null)} /></div>}
      {modal === 'share' && <ShareModal char={char} onClose={() => setModal('')} />}
      {modal === 'install' && <InstallModal install={install} onClose={() => setModal('')} />}
    </div>
  )
}
