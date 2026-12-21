import { useState } from 'react'
import { supabase } from '../supabase'
import { ATTR_GROUPS, GUILD_RANKS, resizeImage } from '../lib'
import AttrTiles from '../AttrTiles'
import XpBar from '../XpBar'
import { Field, Num, Section } from '../ui'

export default function FichaTab({ ctx }) {
  const { char, setCol, canEdit, master } = ctx
  const d = char.data || {}
  const m = char.master_data || {}
  const attrs = d.attrs || {}
  const [upErr, setUpErr] = useState('')

  const setD = (k, v) => setCol('data', (cur) => ({ ...cur, [k]: v }))
  const setM = (k, v) => setCol('master_data', (cur) => ({ ...cur, [k]: v }))
  const setA = (k, v) => setCol('data', (cur) => ({ ...cur, attrs: { ...(cur.attrs || {}), [k]: v } }))

  const upload = async (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    setUpErr('')
    try {
      const blob = await resizeImage(f)
      const path = `${char.id}/${Date.now()}.jpg`
      const { error } = await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' })
      if (error) throw error
      const { data } = supabase.storage.from('photos').getPublicUrl(path)
      setCol('photo_url', data.publicUrl)
    } catch (err) {
      setUpErr(err.message)
    }
  }

  return (
    <div className="stack">
      <Section title="Identidade">
        <div className="photo-row">
          <div className="avatar xl" style={char.photo_url ? { backgroundImage: `url(${char.photo_url})` } : null}>{!char.photo_url && '🛡'}</div>
          {canEdit && (
            <label className="btn">
              Trocar foto
              <input type="file" accept="image/*" hidden onChange={upload} />
            </label>
          )}
          {upErr && <span className="notice">{upErr}</span>}
        </div>
        <div className="grid two">
          <Field label="Nome do player" value={d.player_name} onChange={(v) => setD('player_name', v)} locked={!canEdit} />
          <Field label="Nome" value={d.name} onChange={(v) => setD('name', v)} locked={!canEdit} />
          <Field label="Idade" value={d.age} onChange={(v) => setD('age', v)} locked={!canEdit} />
          <Field label="Raça" value={d.race} onChange={(v) => setD('race', v)} locked={!canEdit} placeholder="Ex.: Semi-Deusa" />
          <Field label="Classe" value={d.class} onChange={(v) => setD('class', v)} locked={!canEdit} />
          <Field label="Subclasse" value={d.subclass} onChange={(v) => setD('subclass', v)} locked={!canEdit} placeholder="Ex.: Cavaleiro Rúnico" />
          <Field label="Local" value={d.place} onChange={(v) => setD('place', v)} locked={!canEdit} />
        </div>
      </Section>

      <Section title="Reservado ao mestre">
        <div className="grid three levels">
          <Num label="Level" value={m.level} onChange={(v) => setM('level', v)} locked={!master} lockNote />
          <Num label="Level da Classe" value={m.class_level} onChange={(v) => setM('class_level', v)} locked={!master} lockNote />
          <Num label="Level da Subclasse" value={m.subclass_level} onChange={(v) => setM('subclass_level', v)} locked={!master} lockNote />
        </div>
        <div className="grid two">
          <Num label="XP atual" value={m.xp} onChange={(v) => setM('xp', Math.max(0, v))} locked={!master} lockNote />
          <Num label="XP para o próximo level" value={m.xp_next} onChange={(v) => setM('xp_next', Math.max(0, v))} locked={!master} lockNote />
        </div>
        <div className="grid two">
          <Field label="Guilda" value={m.guild} onChange={(v) => setM('guild', v)} locked={!master} lockNote placeholder="Ex.: Guilda dos Aventureiros de Blumund" />
          <label className={'field' + (!master ? ' locked' : '')}>
            <span>Rank de guilda<em title="Só o mestre edita"> 🔒</em></span>
            <select value={m.guild_rank || ''} disabled={!master} onChange={(e) => setM('guild_rank', e.target.value)}>
              <option value="">Sem rank</option>
              {GUILD_RANKS.map((r) => <option key={r} value={r}>Rank {r}</option>)}
            </select>
          </label>
        </div>
        <XpBar m={m} master={master} onChange={(patch) => setCol('master_data', (cur) => ({ ...cur, ...patch }))} />
        <div className="grid two">
          <Field label="Benção" value={m.blessing} onChange={(v) => setM('blessing', v)} locked={!master} lockNote textarea rows={2} />
          <Field label="Maldição" value={m.curse} onChange={(v) => setM('curse', v)} locked={!master} lockNote textarea rows={2} />
        </div>
        <Field label="Elementos" value={m.elements} onChange={(v) => setM('elements', v)} locked={!master} lockNote placeholder="Ex.: Fogo, Luz" />
      </Section>

      <Section title="Substatus">
        {master ? (
          <div className="grid three">
            {ATTR_GROUPS.map((g) => (
              <div key={g.title} className="attr-group">
                <h4><img className="attr-ico" src={`/attrs/${g.icon}.webp`} alt="" /> {g.title}</h4>
                <Num label={`Total de ${g.title} (o player também edita)`} value={Number(d.totals?.[g.icon]) || 0} onChange={(v) => setCol('data', (cur) => ({ ...cur, totals: { ...(cur.totals || {}), [g.icon]: v } }))} />
                {g.fields.map(([k, l]) => (
                  <Num key={k} label={l} value={attrs[k]} onChange={(v) => setA(k, v)} />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <>
            <p className="muted small">Só o mestre define os valores dos substatus. Aqui aparece apenas o bônus (+) de buff que ele der a você.</p>
            <AttrTiles ctx={ctx} />
          </>
        )}
      </Section>
    </div>
  )
}
