import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'

export const SKIES = ['Limpo', 'Nublado', 'Chuva', 'Tempestade', 'Neve', 'Neblina', 'Ventania', 'Calor extremo', 'Céu estrelado', 'Eclipse']
const DEFAULT = { day: 1, time: '08:00', sky: 'Limpo', fog: false, seen: [], guests: ['Guy Crimson', 'Milim Nava', 'Ramiris', 'Dagruel', 'Dino', 'Leon Cromwell', 'Rimuru Tempest', 'Luminous Valentine', '', '', '', ''] }

/** Estado da campanha compartilhado por todos (o mestre altera). */
export function useCampaign() {
  const [c, setC] = useState(DEFAULT)
  const [err, setErr] = useState('')
  const load = useCallback(() => {
    supabase.from('atlas_campaign').select('*').eq('id', 1).maybeSingle().then(({ data, error }) => {
      if (error) setErr(/atlas_campaign/.test(error.message) ? 'Rode sql/migracao-campanha.sql no Supabase para ativar a campanha do mapa.' : error.message)
      else if (data) { setErr(''); setC({ ...DEFAULT, ...data, seen: data.seen || [], guests: Array.isArray(data.guests) ? data.guests : DEFAULT.guests }) }
    })
  }, [])
  useEffect(() => {
    load()
    const ch = supabase.channel('atlas-campaign')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'atlas_campaign' }, () => load())
      .subscribe((s) => { if (s === 'SUBSCRIBED') load() })
    const wake = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', wake)
    return () => { document.removeEventListener('visibilitychange', wake); supabase.removeChannel(ch) }
  }, [load])
  const save = useCallback(async (patch) => {
    setC((cur) => ({ ...cur, ...patch }))
    const { error } = await supabase.from('atlas_campaign').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1)
    if (error) { setErr(error.message); load() }
  }, [load])
  return { c, save, err }
}

/** Segredos do mestre (a tabela só responde para o mestre). */
export function useSecrets(master) {
  const [map, setMap] = useState({})
  useEffect(() => {
    if (!master) { setMap({}); return }
    supabase.from('atlas_secrets').select('*').then(({ data }) => setMap(Object.fromEntries((data || []).map((s) => [s.node_id, s]))))
  }, [master])
  return map
}

export const nextHour = ({ day, time }) => {
  const h = (Number(time.slice(0, 2)) + 1) % 24
  return { day: h === 0 ? Math.min(99999, day + 1) : day, time: String(h).padStart(2, '0') + time.slice(2) }
}
