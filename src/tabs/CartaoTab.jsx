import { classText } from '../lib'
import { useMemo, useRef, useState } from 'react'
import { coinsText } from '../CoinBar'
import { Field, Section } from '../ui'

export function barcode(seed) {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const bars = []
  for (let i = 0; i < 44; i++) {
    h = (h * 1664525 + 1013904223) >>> 0
    bars.push(1 + (h >>> 28) % 4)
  }
  return bars
}

export default function CartaoTab({ ctx }) {
  const { char, setCol, canEdit } = ctx
  const d = char.data || {}
  const ref = useRef(null)
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState(false)
  const bars = useMemo(() => barcode(char.id), [char.id])
  const link = `${location.origin}${location.pathname}#/ler/${char.share_token}`

  const exportPng = async () => {
    setBusy('png')
    try {
      const { toPng } = await import('html-to-image')
      const url = await toPng(ref.current, { cacheBust: true, pixelRatio: 2 })
      const a = document.createElement('a')
      a.href = url
      a.download = `${d.name || 'ficha'}.png`
      a.click()
    } catch (e) { alert('Não foi possível gerar a imagem: ' + e.message) }
    setBusy('')
  }

  const exportPdf = async () => {
    setBusy('pdf')
    try {
      const [{ toPng }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')])
      const url = await toPng(ref.current, { cacheBust: true, pixelRatio: 2 })
      const pdf = new jsPDF({ unit: 'px', format: [360, 560], orientation: 'portrait' })
      pdf.addImage(url, 'PNG', 0, 0, 360, 560)
      pdf.save(`${d.name || 'ficha'}.pdf`)
    } catch (e) { alert('Não foi possível gerar o PDF: ' + e.message) }
    setBusy('')
  }

  return (
    <div className="stack">
      <Section title="Cartão de personagem">
        <Field label="Título da faixa do topo (opcional)" value={d.card_title} locked={!canEdit}
          onChange={(v) => setCol('data', (cur) => ({ ...cur, card_title: v }))} placeholder="Ex.: Herdeira do Crepúsculo" />
        <div className="card-stage">
          <div className="idcard" ref={ref}>
            <div className="idcard-banner">{d.card_title || 'RPG Multiversal'}</div>
            <div className="idcard-photo">
              {char.photo_url
                ? <img src={char.photo_url} alt="" crossOrigin="anonymous" />
                : <div className="idcard-noimg">🛡</div>}
            </div>
            <div className="idcard-name">{d.name || 'Sem nome'}</div>
            <div className="idcard-rank">{[d.race, classText(d, char.master_data)].filter(Boolean).join(' · ') || '—'}</div>
            <div className="idcard-lines">
              <div><span>Player</span><b>{d.player_name || '—'}</b></div>
              <div><span>Level</span><b>{char.master_data?.level ?? 1} / Classe {char.master_data?.class_level ?? 1}</b></div>
              <div><span>Guilda</span><b>{char.master_data?.guild_rank ? `Rank ${char.master_data.guild_rank}` : '—'}{char.master_data?.guild ? ` · ${char.master_data.guild}` : ''}</b></div>
              <div><span>Idade</span><b>{d.age || '—'}</b></div>
              <div><span>Local</span><b>{d.place || '—'}</b></div>
              <div><span>Moedas</span><b>{coinsText(char.coins)}</b></div>
            </div>
            <div className="barcode">{bars.map((w, i) => <i key={i} style={{ width: w * 2 }} />)}</div>
          </div>
        </div>
        <div className="row wrap center">
          <button className="btn primary" disabled={!!busy} onClick={exportPng}>{busy === 'png' ? 'Gerando…' : 'Baixar PNG'}</button>
          <button className="btn" disabled={!!busy} onClick={exportPdf}>{busy === 'pdf' ? 'Gerando…' : 'Baixar PDF'}</button>
        </div>
      </Section>

      <Section title="Link de leitura">
        <p className="muted small">Quem tiver o link vê a ficha sem login (só leitura, barras em porcentagem).</p>
        <div className="row wrap">
          <input readOnly value={link} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 200 }} />
          <button className="btn" onClick={() => navigator.clipboard.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}>
            {copied ? 'Copiado ✓' : 'Copiar'}
          </button>
        </div>
      </Section>
    </div>
  )
}
