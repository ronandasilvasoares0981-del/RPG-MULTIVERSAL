-- ============================================================
-- Party: membros veem SÓ o status (barras) e os substatus de quem está na party
-- (players e NPCs). Nada mais da ficha é enviado. Pode rodar mais de uma vez.
-- ============================================================
-- a função ganhou a coluna "totals": apaga a versão anterior antes de recriar
drop function if exists party_npc_status(uuid);
create or replace function party_npc_status(p_party uuid)
returns table (character_id uuid, name text, npc_type text, photo_url text, bars jsonb, attrs jsonb, totals jsonb, effects jsonb)
language sql stable security definer set search_path = public as $$
  select c.id,
         coalesce(nullif(c.data->>'name', ''), 'Sem nome'),
         coalesce(c.master_data->>'npc_type', 'npc'),
         c.photo_url,
         coalesce(c.bars, '{}'::jsonb),
         coalesce(c.data->'attrs', '{}'::jsonb),
         coalesce(c.data->'totals', '{}'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'name', e.name, 'icon', e.icon, 'mods', e.mods) order by e.created_at)
                   from effects e where e.character_id = c.id), '[]'::jsonb)
  from party_members pm
  join characters c on c.id = pm.character_id
  where pm.party_id = p_party
    and pm.status = 'aceito'  -- players e NPCs aceitos
    and auth.uid() is not null
    and (
      is_master()
      or exists (select 1 from parties p where p.id = p_party and p.owner_id = auth.uid())
      -- quem tem um personagem aceito nesta party
      or exists (select 1 from party_members me join characters mc on mc.id = me.character_id
                 where me.party_id = p_party and me.status = 'aceito' and mc.owner_id = auth.uid())
    )
  order by 2
$$;
revoke all on function party_npc_status(uuid) from public, anon;
grant execute on function party_npc_status(uuid) to authenticated;
