import { useState } from 'react'
import { Section } from '../ui'

const words = (t) => (String(t || '').trim().match(/\S+/g) || []).length

/** História do personagem: o player escreve; quem só lê vê o texto formatado. */
export default function HistoriaTab({ ctx }) {
  const { char, setCol, canEdit } = ctx
  const d = char.data || {}
  const story = d.story || ''
  const [editing, setEditing] = useState(canEdit && !story.trim())
  const set = (k, v) => setCol('data', (cur) => ({ ...cur, [k]: v }))
  const n = words(story)

  return (
    <Section
      title="História"
      right={canEdit && (story.trim() || editing) ? (
        <button type="button" className="btn small" onClick={() => setEditing((e) => !e)}>{editing ? 'Ler' : 'Editar'}</button>
      ) : null}
    >
      {editing && canEdit ? (
        <div className="stack">
          <label className="field"><span>Resumo (uma frase sobre quem é seu personagem)</span>
            <input value={d.story_tagline || ''} onChange={(e) => set('story_tagline', e.target.value)} placeholder="Ex.: Paladino exilado que busca o deus que o abandonou" maxLength={200} />
          </label>
          <label className="field"><span>História</span>
            <textarea className="story-input" value={story} onChange={(e) => set('story', e.target.value)}
              placeholder={'Origem, família, o que aconteceu antes da aventura, objetivos, medos, segredos...\n\nDeixe uma linha em branco para separar parágrafos.'} />
          </label>
          <small className="muted">{n} {n === 1 ? 'palavra' : 'palavras'} · salva automaticamente</small>
        </div>
      ) : story.trim() || d.story_tagline ? (
        <article className="story">
          {d.story_tagline && <p className="story-tagline">{d.story_tagline}</p>}
          {story.split(/\n\s*\n/).filter((p) => p.trim()).map((p, i) => <p key={i}>{p.trim()}</p>)}
        </article>
      ) : (
        <p className="muted">{canEdit ? 'Ainda sem história.' : 'Este personagem ainda não tem história.'}</p>
      )}
    </Section>
  )
}
