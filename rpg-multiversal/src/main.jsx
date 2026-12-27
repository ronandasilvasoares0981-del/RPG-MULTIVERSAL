import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { registerSW } from 'virtual:pwa-register'
import { logError, watchErrors } from './errlog'

watchErrors()

// Atualização do site: quando a Vercel publica uma versão nova, mostra um aviso para recarregar.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() { window.__rpgmUpdate = true; window.dispatchEvent(new Event('rpgm:update')) },
  onRegisteredSW(_url, reg) {
    if (!reg) return
    setInterval(() => reg.update().catch(() => {}), 5 * 60 * 1000) // confere a cada 5 minutos
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}) })
  }
})

function UpdateBanner() {
  const [show, setShow] = React.useState(!!window.__rpgmUpdate)
  React.useEffect(() => {
    const f = () => setShow(true)
    window.addEventListener('rpgm:update', f)
    return () => window.removeEventListener('rpgm:update', f)
  }, [])
  if (!show) return null
  return (
    <div className="update-banner" role="status">
      <span>Nova versão do site disponível.</span>
      <button type="button" className="btn small primary" onClick={() => updateSW(true)}>Atualizar agora</button>
      <button type="button" className="btn small" onClick={() => setShow(false)} aria-label="Depois">Depois</button>
    </div>
  )
}

// Depois de uma atualização do site, um arquivo antigo pode não existir mais: recarrega uma vez.
addEventListener('vite:preloadError', () => {
  if (!sessionStorage.getItem('rpgm:reloaded')) { sessionStorage.setItem('rpgm:reloaded', '1'); location.reload() }
})

async function clearAppCache() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) || []
    await Promise.all(regs.map((r) => r.unregister()))
    const keys = (await caches?.keys?.()) || []
    await Promise.all(keys.map((k) => caches.delete(k)))
  } catch { /* ignora */ }
  location.reload()
}

/** Se algo quebrar, mostra o erro e como sair dele (em vez de uma tela vazia). */
class Guard extends React.Component {
  state = { err: null }
  static getDerivedStateFromError(err) { return { err } }
  componentDidCatch(err, info) { console.error(err); logError('tela', err, info?.componentStack) }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="auth-wrap">
        <div className="panel auth">
          <h1 className="brand">⚔ RPG Multiversal</h1>
          <p className="notice">Algo deu errado nesta tela.</p>
          <small className="muted" style={{ wordBreak: 'break-word' }}>{String(this.state.err?.message || this.state.err)}</small>
          <button className="btn primary" onClick={() => location.reload()}>Recarregar</button>
          <button className="btn" onClick={() => { location.hash = '#/'; location.reload() }}>Voltar ao início</button>
          <button className="btn" onClick={clearAppCache}>Limpar cache do app e recarregar</button>
        </div>
      </div>
    )
  }
}

setTimeout(() => { try { sessionStorage.removeItem('rpgm:reloaded') } catch { /* ignora */ } }, 10000)
// versões antigas guardavam o mapa para sempre (cache "atlas"): limpa para baixar o mapa novo
try { caches?.delete?.('atlas') } catch { /* ignora */ }
// o site abriu: cancela o aviso de "não carregou" do index.html
window.__rpgmMounted = true
clearTimeout(window.__rpgmBoot)

createRoot(document.getElementById('root')).render(
  <>
    <div className="bg-layer" aria-hidden="true" />
    <Guard><App /></Guard>
    <UpdateBanner />
  </>
)
