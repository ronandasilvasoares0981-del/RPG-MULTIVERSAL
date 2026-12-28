-- Limite de barreira para todos, e limite da party (28/12/2026). Já está em schema.sql.
create or replace function bar_cap(p_char uuid, p_key text, p_base int) returns int
language sql stable security definer set search_path = public as $$
  -- barreira pode ter máximo 0 (personagem sem barreira)
  select greatest(case when p_key = 'barreira' then 0 else 1 end, round(
    greatest(case when p_key = 'barreira' then 0 else 1 end, coalesce(p_base, case when p_key = 'barreira' then 0 else 1 end))::numeric
      * (1 + coalesce(sum(case when coalesce(m->>'kind', 'pct') <> 'flat' then (m->>'value')::numeric end), 0) / 100)
      + coalesce(sum(case when m->>'kind' = 'flat' then (m->>'value')::numeric end), 0)
  )::int,
    -- limite de barreira que vem da party (ver party_shield)
    case when p_key = 'barreira' then coalesce((select nullif(c.bars#>>'{barreira,party}', '')::numeric::int from characters c where c.id = p_char), 0) else 0 end)
  from effects e
  cross join lateral jsonb_array_elements(case when jsonb_typeof(e.mods) = 'array' then e.mods else '[]'::jsonb end) m
  where e.character_id = p_char and m->>'target' = p_key and (m->>'value') ~ '^-?[0-9]+(\.[0-9]+)?$'
$$;

create or replace function bar_pct_eff(b jsonb, k text, cid uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare p numeric := 0; f numeric := 0; mx numeric; cu numeric;
begin
  select coalesce(sum(case when coalesce(x->>'kind','pct') = 'flat' then 0 else coalesce(nullif(x->>'value','')::numeric, 0) end), 0),
         coalesce(sum(case when coalesce(x->>'kind','pct') = 'flat' then coalesce(nullif(x->>'value','')::numeric, 0) else 0 end), 0)
    into p, f
    from effects e, jsonb_array_elements(coalesce(e.mods, '[]'::jsonb)) x
   where e.character_id = cid and x->>'target' = k;
  mx := greatest(1, round(coalesce((b->>'max')::numeric, case when k = 'barreira' then 0 else 1 end) * (1 + p / 100) + f));
  if k = 'barreira' then mx := greatest(mx, coalesce(nullif(b->>'party', '')::numeric, 0)); end if;
  cu := least(coalesce((b->>'cur')::numeric, 0), mx);
  return least(100, round(cu * 100 / mx))::int;
end $$;

-- Limite de barreira da party: quem tem bars.barreira.share dá o próprio limite para todos da mesma party.
-- O valor recebido fica em bars.barreira.party e é refeito pelo banco; a base (max) de cada um não muda.
create or replace function party_shield(p_char uuid) returns int
language sql stable security definer set search_path = public as $$
  select max(coalesce(nullif(o.bars#>>'{barreira,max}', '')::numeric, 0))::int
  from party_members me
  join party_members pm on pm.party_id = me.party_id and pm.status = 'aceito' and pm.character_id <> me.character_id
  join characters o on o.id = pm.character_id
  where me.character_id = p_char and me.status = 'aceito' and o.bars#>>'{barreira,share}' = 'true'
$$;
revoke all on function party_shield(uuid) from public, anon, authenticated;

create or replace function characters_party_shield() returns trigger
language plpgsql security definer set search_path = public as $$
declare v int; b jsonb;
begin
  if jsonb_typeof(new.bars) is distinct from 'object' then return new; end if;
  -- ficha nova de player já nasce com limite de barreira
  if tg_op = 'INSERT' and not coalesce(new.is_npc, false) and not (new.bars ? 'barreira') then
    new.bars := new.bars || '{"barreira":{"cur":0,"max":100000}}'::jsonb;
  end if;
  v := party_shield(new.id);
  b := case when jsonb_typeof(new.bars->'barreira') = 'object' then new.bars->'barreira' end;
  if v is null then
    if b ? 'party' then new.bars := jsonb_set(new.bars, '{barreira}', b - 'party'); end if;
  else
    new.bars := new.bars || jsonb_build_object('barreira', coalesce(b, '{"cur":0,"max":0}'::jsonb) || jsonb_build_object('party', v));
  end if;
  return new;
end $$;

-- roda depois das regras de permissão (ordem alfabética dos nomes)
drop trigger if exists trg_characters_party_shield on characters;
create trigger trg_characters_party_shield before insert or update on characters
  for each row execute function characters_party_shield();

-- refaz só as fichas em que o limite recebido mudou
create or replace function party_shield_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare who uuid; pts uuid[];
begin
  if tg_table_name = 'characters' then
    who := new.id;
    pts := array(select party_id from party_members where character_id = who and status = 'aceito');
  else
    if tg_op = 'DELETE' then who := old.character_id; pts := array[old.party_id];
    else who := new.character_id; pts := array[new.party_id]; end if;
  end if;
  update characters c set bars = c.bars
   where (c.id = who or c.id in (select character_id from party_members where party_id = any(pts)))
     and nullif(c.bars#>>'{barreira,party}', '')::numeric::int is distinct from party_shield(c.id);
  return null;
end $$;
revoke all on function party_shield_sync() from public, anon, authenticated;

drop trigger if exists trg_party_members_shield on party_members;
create trigger trg_party_members_shield after insert or delete or update of status on party_members
  for each row execute function party_shield_sync();
drop trigger if exists trg_characters_shield_sync on characters;
create trigger trg_characters_shield_sync after update on characters
  for each row when (old.bars#>'{barreira,max}' is distinct from new.bars#>'{barreira,max}'
                  or old.bars#>'{barreira,share}' is distinct from new.bars#>'{barreira,share}')
  execute function party_shield_sync();

