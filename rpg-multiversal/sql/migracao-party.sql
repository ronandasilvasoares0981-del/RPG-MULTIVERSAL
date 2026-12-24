-- ============================================================
-- Party: membros veem SÓ o status (barras) e os substatus de quem está na party
-- (players e NPCs). Nada mais da ficha é enviado.
-- Cada player pode esconder o próprio status dos outros membros (o mestre sempre vê). Pode rodar mais de uma vez.
-- ============================================================
-- cada player pode esconder o próprio status da party (o mestre continua vendo)
alter table party_members add column if not exists hide_status boolean not null default false;

create or replace function party_set_hide(p_member uuid, p_hide boolean) returns void
language plpgsql security definer set search_path = public as $$
declare m party_members; ch characters;
begin
  select * into m from party_members where id = p_member;
  if not found then raise exception 'Membro não encontrado'; end if;
  select * into ch from characters where id = m.character_id;
  if not (is_master() or (not ch.is_npc and ch.owner_id = auth.uid())) then raise exception 'Só o dono do personagem pode esconder o status'; end if;
  update party_members set hide_status = coalesce(p_hide, false) where id = p_member;
end $$;
revoke all on function party_set_hide(uuid, boolean) from public, anon;
grant execute on function party_set_hide(uuid, boolean) to authenticated;

-- a função ganhou colunas novas: apaga a versão anterior antes de recriar
drop function if exists party_npc_status(uuid);
create or replace function party_npc_status(p_party uuid)
returns table (character_id uuid, name text, npc_type text, photo_url text, hidden boolean, bars jsonb, attrs jsonb, totals jsonb, effects jsonb, info jsonb)
language sql stable security definer set search_path = public as $$
  select c.id,
         coalesce(nullif(c.data->>'name', ''), 'Sem nome'),
         coalesce(c.master_data->>'npc_type', 'npc'),
         c.photo_url,
         pm.hide_status,
         case when v.pode then coalesce(c.bars, '{}'::jsonb) end,
         case when v.pode then coalesce(c.data->'attrs', '{}'::jsonb) end,
         case when v.pode then coalesce(c.data->'totals', '{}'::jsonb) end,
         case when v.pode then coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'name', e.name, 'icon', e.icon, 'mods', e.mods) order by e.created_at)
                   from effects e where e.character_id = c.id), '[]'::jsonb) end,
         -- level, classe, elementos e subclasses (também somem quando o status está escondido)
         case when v.pode then jsonb_build_object(
           'level', c.master_data->'level', 'class_level', c.master_data->'class_level',
           'class', c.data->>'class', 'race', c.data->>'race', 'elements', c.master_data->>'elements',
           'subclasses', c.master_data->'subclasses',
           'subclass', c.data->>'subclass', 'subclass_level', c.master_data->'subclass_level') end
  from party_members pm
  join characters c on c.id = pm.character_id
  -- escondido: só o mestre e o dono do personagem veem os números
  cross join lateral (select (not pm.hide_status) or is_master() or c.owner_id = auth.uid() as pode) v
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

-- Party: cartões dos membros aceitos (só dados do cartão: nome, foto, raça, classe, player, local e guilda).
-- Moedas e o resto da ficha não são enviados.
create or replace function party_cards(p_party uuid)
returns table (character_id uuid, is_npc boolean, npc_type text, name text, card_title text, race text, class text,
               player_name text, place text, photo_url text, guild text, guild_rank text)
language sql stable security definer set search_path = public as $$
  select c.id, c.is_npc,
         coalesce(c.master_data->>'npc_type', 'npc'),
         coalesce(nullif(c.data->>'name', ''), 'Sem nome'),
         c.data->>'card_title', c.data->>'race', c.data->>'class',
         c.data->>'player_name', c.data->>'place', c.photo_url,
         c.master_data->>'guild', c.master_data->>'guild_rank'
  from party_members pm
  join characters c on c.id = pm.character_id
  where pm.party_id = p_party
    and pm.status = 'aceito'
    and auth.uid() is not null
    and (
      is_master()
      or exists (select 1 from parties p where p.id = p_party and p.owner_id = auth.uid())
      or exists (select 1 from party_members me join characters mc on mc.id = me.character_id
                 where me.party_id = p_party and me.status = 'aceito' and mc.owner_id = auth.uid())
    )
  order by pm.created_at
$$;
revoke all on function party_cards(uuid) from public, anon;
grant execute on function party_cards(uuid) to authenticated;
