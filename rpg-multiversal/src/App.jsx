import { useEffect, useState } from 'react'
import { supabase, configured } from './supabase'
import { cacheGet, cacheSet, useOnline } from './lib'
import Auth from './Auth'
import Dashboard from './Dashboard'
import Sheet from './Sheet'
import MasterPanel from './MasterPanel'
import Party from './Party'
import ReadOnly from './ReadOnly'
import AtlasPage from './atlas/AtlasPage'

function useHash() {
  const [h, setH] = useState(location.hash.slice(1) || '/')
  useEffect(() => {
    const f = () => setH(location.hash.slice(1) || '/')
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return h
}

export default function App() {
  const hash = useHash()
  const online = useOnline()
  const [session, setSession] = useState(undefined)
  const [profile, setProfile] = useState(() => cacheGet('profile'))

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) return
    if (!navigator.onLine) return
    supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle().then(({ data }) => {
      if (data) { setProfile(data); cacheSet('profile', data) }
    })
  }, [session])

  if (hash.startsWith('/ler/')) return <ReadOnly token={hash.split('/')[2]} />

  if (!configured) {
    return (
      <div className="auth-wrap">
        <div className="panel auth">
          <h1 className="brand">⚔ RPG Multiversal</h1>
          <p className="notice">
            Faltam as variáveis <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code>.
            Veja o README para configurar.
          </p>
        </div>
      </div>
    )
  }

  const offlineWithCache = !online && profile
  if (session === undefined && !offlineWithCache) return <div className="center-screen">Carregando…</div>
  if (!session && !offlineWithCache) return <Auth />
  if (!profile) return <div className="center-screen">Carregando perfil…</div>

  const isMaster = profile.role === 'master'
  const parts = hash.split('/').filter(Boolean)
  let page
  if (parts[0] === 'ficha' && parts[1]) page = <Sheet key={parts[1]} id={parts[1]} profile={profile} online={online} />
  else if (parts[0] === 'mapa') page = <AtlasPage world={parts[1]} node={parts[2]} />
  else if (parts[0] === 'party') page = <Party profile={profile} online={online} />
  else if (parts[0] === 'mestre' && isMaster) page = <MasterPanel profile={profile} online={online} />
  else page = <Dashboard profile={profile} online={online} />

  return (
    <div className="app">
      <header className="top">
        <a href="#/" className="brand">⚔ RPG Multiversal</a>
        <nav>
          <a href="#/" className={parts.length === 0 || parts[0] === 'ficha' ? 'on' : ''}>Fichas</a>
          <a href="#/mapa" className={'nav-ic' + (parts[0] === 'mapa' ? ' on' : '')}><img src="/ui/s-mapa.webp" alt="" width="18" height="18" />Mapa</a>
          <a href="#/party" className={parts[0] === 'party' ? 'on' : ''}>Party</a>
          {isMaster && <a href="#/mestre" className={parts[0] === 'mestre' ? 'on' : ''}>Mestre</a>}
        </nav>
        <div className="who">
          {!online && <span className="badge warn">offline · só leitura</span>}
          <small>{profile.display_name || profile.email}{isMaster ? ' · mestre' : ''}</small>
          <button className="btn small" onClick={() => supabase.auth.signOut().then(() => { localStorage.removeItem('rpgm:profile'); setProfile(null) })}>Sair</button>
        </div>
      </header>
      <main>{page}</main>
    </div>
  )
}
