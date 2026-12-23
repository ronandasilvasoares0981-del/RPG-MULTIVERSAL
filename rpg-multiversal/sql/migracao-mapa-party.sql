-- ============================================================
-- Mapa + Party: o ícone de um PLAYER no mapa só aparece para
--   • o dono do personagem,
--   • quem tem um personagem aceito na MESMA party,
--   • o mestre.
-- Para os outros players ele fica invisível (o banco nem envia a posição).
-- Tesouros, cavernas etc. e ícones de NPC seguem a regra de antes ("visível" / "oculto").
-- Pode rodar mais de uma vez.
-- ============================================================
create or replace function can_see_map_char(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    is_master()
    or exists (select 1 from characters c where c.id = cid and (c.is_npc or c.owner_id = auth.uid()))
    or exists (
      select 1
      from party_members alvo
      join party_members eu on eu.party_id = alvo.party_id and eu.status = 'aceito'
      join characters mc on mc.id = eu.character_id and mc.owner_id = auth.uid()
      where alvo.character_id = cid and alvo.status = 'aceito'
    )
  )
$$;
revoke all on function can_see_map_char(uuid) from public, anon;
grant execute on function can_see_map_char(uuid) to authenticated;

drop policy if exists map_markers_read on map_markers;
create policy map_markers_read on map_markers for select to authenticated
  using (is_master() or (visible and (character_id is null or can_see_map_char(character_id))));
