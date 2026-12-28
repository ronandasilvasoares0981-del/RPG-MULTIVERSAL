-- ============================================================
-- Barra de Barreira: libera a barra "barreira" no Combate, nas cartas/estados e no link de leitura.
-- Fichas que já existem ficam sem barreira (0/0) até o mestre dar uma. Pode rodar mais de uma vez.
-- (o schema.sql já inclui tudo isto)
-- ============================================================

create or replace function sys_card_buff(p_char uuid, p_card uuid, nm text, ds text, pl jsonb, rar text) returns void
language plpgsql security definer set search_path = public as $$
declare
  ord text[] := array['comum','incomum','raro','epico','lendario','mitico','secreto','divino'];
  new_rank int := coalesce(array_position(ord, rar), 1);
  keep jsonb := '[]'::jsonb; m jsonb; e effects; old_rank int; sgn numeric;
  blocked boolean; replaced boolean := false; had boolean := false; sub jsonb;
begin
  for m in select value from jsonb_array_elements(pl->'mods') limit 12 loop
    -- barras (máximo, % ou pontos) e substatus (bônus em pontos)
    if (m->>'target') not in ('vida','sanidade','stamina','barreira','forca','defesa','velocidade','inteligencia','sabedoria','pontaria','furtividade','concentracao') then continue; end if;
    if coalesce(nullif(m->>'value', '')::numeric, 0) = 0 then continue; end if;
    sgn := sign((m->>'value')::numeric);
    had := true;
    blocked := false;
    for e in select * from effects
              where character_id = p_char and source = 'carta' and card_id = p_card
                and exists (select 1 from jsonb_array_elements(mods) x
                             where x->>'target' = m->>'target' and sign(coalesce(nullif(x->>'value', '')::numeric, 0)) = sgn) loop
      old_rank := coalesce(array_position(ord, e.rarity), 1);
      if new_rank > old_rank then
        replaced := true;
        sub := coalesce((select jsonb_agg(x) from jsonb_array_elements(e.mods) x
                          where not (x->>'target' = m->>'target' and sign(coalesce(nullif(x->>'value', '')::numeric, 0)) = sgn)), '[]'::jsonb);
        if jsonb_array_length(sub) > 0 then update effects set mods = sub where id = e.id;
        else delete from effects where id = e.id; end if;
      else
        blocked := true;
      end if;
    end loop;
    if not blocked then
      keep := keep || jsonb_build_array(jsonb_build_object('target', m->>'target', 'kind', case when m->>'kind' = 'flat' or (m->>'target') in ('forca','defesa','velocidade','inteligencia','sabedoria','pontaria','furtividade','concentracao') then 'flat' else 'pct' end,
        'value', case when (m->>'target') in ('forca','defesa','velocidade','inteligencia','sabedoria','pontaria','furtividade','concentracao') then trunc((m->>'value')::numeric) else (m->>'value')::numeric end));
    end if;
  end loop;
  if had and jsonb_array_length(keep) = 0 then perform sys_note('buff_refused', nm);
  elsif replaced then perform sys_note('buff_replaced', nm); end if;
  if jsonb_array_length(keep) > 0 then
    insert into effects (character_id, kind, icon, name, description, duration, mods, source, card_id, rarity)
    values (p_char, case when pl->>'type' = 'debuff' then 'debuff' else 'buff' end, coalesce(pl->>'icon', ''), nm, coalesce(ds, ''),
            coalesce(pl->>'duration', ''), keep, 'carta', p_card, rar);
  end if;
end $$;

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

create or replace function get_character_by_token(t text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c characters;
begin
  select * into c from characters where share_token = t;
  if not found then return null; end if;
  return jsonb_build_object(
    'data', c.data,
    'master_data', c.master_data,
    'skills', c.skills,
    'photo_url', c.photo_url,
    'is_npc', c.is_npc,
    'bars_pct', jsonb_build_object(
      'vida', bar_pct_eff(c.bars->'vida', 'vida', c.id),
      'sanidade', bar_pct_eff(c.bars->'sanidade', 'sanidade', c.id),
      'stamina', bar_pct_eff(c.bars->'stamina', 'stamina', c.id),
      'barreira', bar_pct_eff(c.bars->'barreira', 'barreira', c.id)
    ),
    'effects', coalesce((
      select jsonb_agg(jsonb_build_object('kind', e.kind, 'icon', e.icon, 'name', e.name, 'description', e.description, 'duration', e.duration, 'mods', e.mods) order by e.created_at)
      from effects e where e.character_id = c.id
    ), '[]'::jsonb)
  );
end $$;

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

create or replace function master_bar(p_char uuid, p_key text, p_delta int default null, p_cur int default null, p_max int default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b jsonb; cur int; mx int; cap int;
begin
  if not is_master() then raise exception 'Só o mestre pode alterar barras'; end if;
  if p_key not in ('vida', 'sanidade', 'stamina', 'barreira') then raise exception 'Barra desconhecida: %', p_key; end if;
  select bars into b from characters where id = p_char for update;
  if not found then raise exception 'Ficha não encontrada'; end if;
  b := coalesce(b, '{}'::jsonb);
  cur := coalesce(nullif(b->p_key->>'cur', '')::numeric::int, 0);
  mx := coalesce(nullif(b->p_key->>'max', '')::numeric::int, case when p_key = 'barreira' then 0 else 100 end);
  if p_max is not null then mx := greatest(0, p_max); end if;
  if p_cur is not null then cur := p_cur; end if;
  if p_delta is not null then cur := cur + p_delta; end if;
  cap := bar_cap(p_char, p_key, mx);
  if p_key = 'barreira' then
    -- nunca negativa e nunca passa do limite; só quem não tem limite (máximo 0) ganha um com o que receber
    cur := greatest(0, cur);
    if mx = 0 and cur > cap and p_max is null then mx := mx + (cur - cap); cap := bar_cap(p_char, p_key, mx); end if;
  end if;
  cur := least(greatest(cur, -999999), cap);
  b := jsonb_set(b, array[p_key], coalesce(b->p_key, '{}'::jsonb) || jsonb_build_object('cur', cur, 'max', mx));
  update characters set bars = b where id = p_char;
  return b;
end $$;

-- Dano: gasta primeiro a Barreira e o que sobrar sai da Vida, tudo de uma vez. Só o mestre.
-- Devolve as barras novas e quanto saiu de cada uma.
create or replace function master_damage(p_char uuid, p_amount int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b jsonb; escudo int; vida int; vida_max int; na_barreira int; na_vida int;
begin
  if not is_master() then raise exception 'Só o mestre pode aplicar dano'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'O dano precisa ser maior que zero'; end if;
  select bars into b from characters where id = p_char for update;
  if not found then raise exception 'Ficha não encontrada'; end if;
  b := coalesce(b, '{}'::jsonb);

  escudo := least(greatest(0, coalesce(nullif(b->'barreira'->>'cur', '')::numeric::int, 0)),
                  bar_cap(p_char, 'barreira', coalesce(nullif(b->'barreira'->>'max', '')::numeric::int, 0)));
  na_barreira := least(escudo, p_amount);
  na_vida := p_amount - na_barreira;

  if na_barreira > 0 then
    b := jsonb_set(b, '{barreira}', b->'barreira' || jsonb_build_object('cur', escudo - na_barreira));
  end if;
  if na_vida > 0 then
    vida_max := coalesce(nullif(b->'vida'->>'max', '')::numeric::int, 100);
    vida := least(coalesce(nullif(b->'vida'->>'cur', '')::numeric::int, 0), bar_cap(p_char, 'vida', vida_max));
    b := jsonb_set(b, '{vida}', coalesce(b->'vida', '{}'::jsonb)
           || jsonb_build_object('cur', greatest(vida::bigint - na_vida, -999999), 'max', vida_max));
  end if;

  update characters set bars = b where id = p_char;
  return jsonb_build_object('bars', b, 'barreira', na_barreira, 'vida', na_vida);
end $$;
revoke all on function master_damage(uuid, int) from public, anon;
grant execute on function master_damage(uuid, int) to authenticated;

revoke all on function sys_card_buff(uuid, uuid, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function bar_pct_eff(jsonb, text, uuid) from public, anon, authenticated;
grant execute on function get_character_by_token(text) to anon, authenticated;
revoke all on function bar_cap(uuid, text, int) from public, anon;
revoke all on function master_bar(uuid, text, int, int, int) from public, anon;
grant execute on function bar_cap(uuid, text, int) to authenticated;
grant execute on function master_bar(uuid, text, int, int, int) to authenticated;

-- avisa a API do Supabase que há comandos novos (sem isto o site pode demorar a enxergar)
notify pgrst, 'reload schema';

-- confirmação: tem que aparecer esta linha no resultado
select 'Pronto! Botão de dano instalado.' as resultado
 where to_regprocedure('public.master_damage(uuid, integer)') is not null;
