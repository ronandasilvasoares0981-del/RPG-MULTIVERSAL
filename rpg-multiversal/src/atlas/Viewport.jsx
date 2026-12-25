import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react'

const MAX_K = 4
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Área com arrastar, pinça, roda do mouse e duplo toque, sem re-render a cada movimento
 * (a transformação vai direto no DOM). Os filhos usam a variável CSS --k (zoom) para manter
 * rótulos e pinos do mesmo tamanho na tela. Coordenadas dos filhos: porcentagem do mapa.
 */
const Viewport = forwardRef(function Viewport({ ratio = 2, children, onZoom, className = '' }, ref) {
  const box = useRef(null)
  const inner = useRef(null)
  const t = useRef({ k: 1, x: 0, y: 0 })
  const ptrs = useRef(new Map())
  const gesture = useRef(null)
  const anim = useRef(0)
  const rest = useRef(0)
  const moved = useRef(false)

  // tamanho da caixa visível e do conteúdo (o mapa). Se a caixa for mais alta que o mapa (celular),
  // o mapa ocupa a altura toda e sobra para os lados: arrasta-se para ver o resto.
  const size = () => {
    const r = box.current.getBoundingClientRect()
    const cw = Math.max(r.width, r.height * ratio)
    return { w: r.width, h: r.height, cw, ch: cw / ratio }
  }
  const lastSize = useRef(null)
  const apply = useCallback(() => {
    const { w, h, cw, ch } = size()
    const el = inner.current
    if (!lastSize.current || lastSize.current.cw !== cw || lastSize.current.ch !== ch) {
      // primeira vez (ou mudou o tamanho): centraliza o mapa que sobra para os lados
      if (!lastSize.current) { t.current.x = (w - cw) / 2; t.current.y = (h - ch) / 2 }
      el.style.width = cw + 'px'
      el.style.height = ch + 'px'
      lastSize.current = { cw, ch }
    }
    const s = t.current
    s.k = clamp(s.k, Math.min(1, w / cw), MAX_K)
    s.x = clamp(s.x, Math.min(0, w - cw * s.k), Math.max(0, w - cw * s.k))
    s.y = clamp(s.y, Math.min(0, h - ch * s.k), Math.max(0, h - ch * s.k))
    el.style.transform = `translate3d(${s.x}px, ${s.y}px, 0) scale(${s.k})`
    el.style.setProperty('--k', s.k.toFixed(3))
    // will-change só durante o movimento: parado, o navegador redesenha nomes e imagem nítidos no zoom atual
    el.style.willChange = 'transform'
    clearTimeout(rest.current)
    rest.current = setTimeout(() => { el.style.willChange = 'auto' }, 160)
    onZoom?.(s.k, cw)
  }, [onZoom, ratio]) // eslint-disable-line react-hooks/exhaustive-deps

  const zoomAt = useCallback((k2, cx, cy) => {
    const s = t.current
    const { w, cw } = size()
    const k = clamp(k2, Math.min(1, w / cw), MAX_K)
    s.x = cx - ((cx - s.x) / s.k) * k
    s.y = cy - ((cy - s.y) / s.k) * k
    s.k = k
    apply()
  }, [apply])

  const animateTo = useCallback((to) => {
    cancelAnimationFrame(anim.current)
    const from = { ...t.current }
    if (reduced()) { t.current = to; apply(); return }
    const t0 = performance.now()
    const D = 380
    const step = (now) => {
      const p = Math.min(1, (now - t0) / D)
      const e = 1 - (1 - p) ** 3
      t.current = { k: from.k + (to.k - from.k) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e }
      apply()
      if (p < 1) anim.current = requestAnimationFrame(step)
    }
    anim.current = requestAnimationFrame(step)
  }, [apply])

  /** Centraliza um ponto (em % do mapa) com o zoom pedido. */
  const focus = useCallback((px, py, k = 2.2) => {
    const { w, h, cw, ch } = size()
    const kk = clamp(k, 1, MAX_K)
    animateTo({ k: kk, x: w / 2 - (px / 100) * cw * kk, y: h / 2 - (py / 100) * ch * kk })
  }, [animateTo]) // eslint-disable-line react-hooks/exhaustive-deps
  // "ver o mapa inteiro": no computador é o tamanho normal; no celular afasta até caber na largura
  const reset = useCallback(() => { const { w, h, cw, ch } = size(); const k = Math.min(1, w / cw); animateTo({ k, x: (w - cw * k) / 2, y: (h - ch * k) / 2 }) }, [animateTo]) // eslint-disable-line react-hooks/exhaustive-deps

  // vista inicial: o mapa ocupa a altura toda, centralizado
  const home = useCallback(() => { const { w, h, cw, ch } = size(); animateTo({ k: 1, x: (w - cw) / 2, y: (h - ch) / 2 }) }, [animateTo]) // eslint-disable-line react-hooks/exhaustive-deps
  /** Enquadra um conjunto de pontos (em % do mapa): usado para mostrar o percurso inteiro. */
  const fit = useCallback((pts) => {
    if (!pts.length) return
    const { w, h, cw, ch } = size()
    const xs = pts.map((p) => p.x)
    const ys = pts.map((p) => p.y)
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    const k = clamp(Math.min((w - Math.min(150, w * 0.35)) / Math.max(1, ((x1 - x0) / 100) * cw), (h - Math.min(130, h * 0.35)) / Math.max(1, ((y1 - y0) / 100) * ch)), Math.min(1, w / cw), 2)
    animateTo({ k, x: w / 2 - ((x0 + x1) / 200) * cw * k, y: h / 2 - ((y0 + y1) / 200) * ch * k })
  }, [animateTo]) // eslint-disable-line react-hooks/exhaustive-deps
  useImperativeHandle(ref, () => ({
    focus,
    fit,
    reset,
    home,
    zoomBy: (f) => { const { w, h } = size(); zoomAt(t.current.k * f, w / 2, h / 2) },
    get k() { return t.current.k }
  }), [focus, fit, reset, home, zoomAt])

  useEffect(() => {
    const el = box.current
    const onWheel = (e) => {
      e.preventDefault()
      cancelAnimationFrame(anim.current)
      const r = el.getBoundingClientRect()
      zoomAt(t.current.k * Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false }) // precisa de passive:false para não rolar a página
    const ro = new ResizeObserver(() => apply())
    ro.observe(el)
    apply()
    return () => { el.removeEventListener('wheel', onWheel); ro.disconnect(); cancelAnimationFrame(anim.current); clearTimeout(rest.current) }
  }, [apply, zoomAt])

  const down = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    cancelAnimationFrame(anim.current)
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    moved.current = false
    const pts = [...ptrs.current.values()]
    gesture.current = pts.length === 2
      ? { type: 'pinch', d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, k: t.current.k }
      : { type: 'pan' }
  }
  const move = (e) => {
    const p = ptrs.current.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    p.x = e.clientX
    p.y = e.clientY
    const pts = [...ptrs.current.values()]
    if (pts.length >= 2 && gesture.current?.type === 'pinch') {
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1
      const r = box.current.getBoundingClientRect()
      const cx = (pts[0].x + pts[1].x) / 2 - r.left
      const cy = (pts[0].y + pts[1].y) / 2 - r.top
      moved.current = true
      zoomAt(gesture.current.k * (d / gesture.current.d), cx, cy)
    } else if (pts.length === 1) {
      if (!moved.current && Math.hypot(dx, dy) < 2) return
      if (!moved.current) box.current.setPointerCapture?.(e.pointerId) // só captura ao arrastar de verdade: toques em pinos continuam funcionando
      moved.current = true
      t.current.x += dx
      t.current.y += dy
      apply()
    }
  }
  const up = (e) => {
    ptrs.current.delete(e.pointerId)
    gesture.current = ptrs.current.size ? { type: 'pan' } : null
  }
  const dbl = (e) => {
    if (e.target.closest?.('button')) return
    const r = box.current.getBoundingClientRect()
    if (t.current.k > 1.5) reset()
    else { const k = 2.4; const { cw, ch } = size(); const px = ((e.clientX - r.left - t.current.x) / (cw * t.current.k)) * 100; const py = ((e.clientY - r.top - t.current.y) / (ch * t.current.k)) * 100; focus(px, py, k) }
  }
  // um arrasto não deve virar "clique" no pino sob o dedo
  const clickCapture = (e) => { if (moved.current) { e.stopPropagation(); e.preventDefault(); moved.current = false } }

  return (
    <div ref={box} className={`vp ${className}`} style={{ aspectRatio: String(ratio) }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={dbl} onClickCapture={clickCapture}>
      <div ref={inner} className="vp-inner">{children}</div>
    </div>
  )
})

export default Viewport
