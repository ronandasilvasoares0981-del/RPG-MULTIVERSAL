-- ============================================================
-- Comandos do mestre: barras e substatus alterados de forma atômica,
-- e buff de substatus nas recompensas das cartas.
-- Pode rodar mais de uma vez. Rode DEPOIS de migracao-loja-moedas.sql.
--
-- Por que existe: antes o painel de combate regravava o objeto "bars"
-- inteiro a partir de uma cópia antiga, apagando mudanças feitas em outro
-- lugar, e a barra não podia passar do máximo base mesmo com buff de máximo.
-- ============================================================

-- máximo real da barra (base + % e pontos dos estados), igual a effectiveBars() no site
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

-- Ajusta uma barra. Informe p_delta (somar/subtrair), p_cur (definir atual) e/ou p_max (definir máximo base).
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

-- Define um substatus (valor base). Só o mestre.
create or replace function master_attr(p_char uuid, p_key text, p_value int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d jsonb;
begin
  if not is_master() then raise exception 'Só o mestre pode alterar substatus'; end if;
  if p_key not in ('forca', 'defesa', 'velocidade', 'inteligencia', 'sabedoria', 'pontaria', 'furtividade', 'concentracao') then
    raise exception 'Substatus desconhecido: %', p_key;
  end if;
  update characters
     set data = jsonb_set(coalesce(data, '{}'::jsonb), '{attrs}',
                          coalesce(data->'attrs', '{}'::jsonb) || jsonb_build_object(p_key, coalesce(p_value, 0)))
   where id = p_char
  returning data->'attrs' into d;
  if not found then raise exception 'Ficha não encontrada'; end if;
  return d;
end $$;

-- Cartas: o estado (BUFF/DEBUFF) de uma recompensa agora também pode dar bônus em substatus.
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
revoke all on function sys_card_buff(uuid, uuid, text, text, jsonb, text) from public, anon, authenticated;

revoke all on function bar_cap(uuid, text, int) from public, anon;
revoke all on function master_bar(uuid, text, int, int, int) from public, anon;
revoke all on function master_attr(uuid, text, int) from public, anon;
grant execute on function bar_cap(uuid, text, int) to authenticated;
grant execute on function master_bar(uuid, text, int, int, int) to authenticated;
grant execute on function master_attr(uuid, text, int) to authenticated;

-- Soma/subtrai pontos de um substatus (atômico: cliques rápidos não se perdem). Só o mestre.
create or replace function master_attr_add(p_char uuid, p_key text, p_delta int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d jsonb;
begin
  if not is_master() then raise exception 'Só o mestre pode alterar substatus'; end if;
  if p_key not in ('forca', 'defesa', 'velocidade', 'inteligencia', 'sabedoria', 'pontaria', 'furtividade', 'concentracao') then
    raise exception 'Substatus desconhecido: %', p_key;
  end if;
  update characters
     set data = jsonb_set(coalesce(data, '{}'::jsonb), '{attrs}',
                          coalesce(data->'attrs', '{}'::jsonb) || jsonb_build_object(p_key,
                            coalesce(nullif(data->'attrs'->>p_key, '')::numeric::int, 0) + coalesce(p_delta, 0)))
   where id = p_char
  returning data->'attrs' into d;
  if not found then raise exception 'Ficha não encontrada'; end if;
  return d;
end $$;
revoke all on function master_attr_add(uuid, text, int) from public, anon;
grant execute on function master_attr_add(uuid, text, int) to authenticated;

-- Ficha: o player passa a poder adicionar, editar e remover os próprios estilos de luta (o rank continua protegido).
create or replace function characters_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text;
  n int;
  privileged boolean;
begin
  privileged := coalesce(current_setting('app.bypass', true), '') = '1' or is_master();
  -- proteção contra ficha "esvaziada": um aparelho que recebeu a ficha incompleta não pode salvar por cima
  if coalesce(current_setting('app.bypass', true), '') <> '1' and jsonb_typeof(old.data) = 'object' then
    if (old.data ? 'name') and (new.data is null or jsonb_typeof(new.data) <> 'object' or not (new.data ? 'name')) then
      raise exception 'A ficha chegou incompleta (sem o nome) e não foi salva. Recarregue a página.';
    end if;
    if (select count(*) from jsonb_object_keys(old.data)) >= 4
       and jsonb_typeof(new.data) = 'object'
       and (select count(*) from jsonb_object_keys(new.data)) * 2 < (select count(*) from jsonb_object_keys(old.data)) then
      raise exception 'A ficha chegou incompleta e não foi salva (proteção contra perda de dados). Recarregue a página.';
    end if;
  end if;
  if not privileged then
    if new.master_data is distinct from old.master_data
       or new.bars is distinct from old.bars
       or new.is_npc is distinct from old.is_npc
       or new.owner_id is distinct from old.owner_id
       or new.share_token is distinct from old.share_token
       or new.coins is distinct from old.coins
       or new.event_coins is distinct from old.event_coins then
      raise exception 'Campo reservado ao mestre';
    end if;
    -- substatus (Força, Defesa, Velocidade, Inteligência, Sabedoria, Pontaria, Furtividade, Concentração): só o mestre
    if coalesce(new.data->'attrs', '{}'::jsonb) is distinct from coalesce(old.data->'attrs', '{}'::jsonb) then
      raise exception 'Substatus são reservados ao mestre';
    end if;
    -- estilos de luta: o player adiciona, edita e remove, mas não mexe no rank
    -- (estilo novo nasce no F; um estilo que já existia mantém o rank que tinha)
    if coalesce(new.skills->'estilos', '[]'::jsonb) is distinct from coalesce(old.skills->'estilos', '[]'::jsonb) then
      new.skills := jsonb_set(coalesce(new.skills, '{}'::jsonb), '{estilos}', coalesce((
        select jsonb_agg(case when jsonb_typeof(e.value) = 'object'
                              then jsonb_set(e.value, '{rank}', to_jsonb(coalesce(
                                     (select nullif(o.value->>'rank', '') from jsonb_array_elements(
                                        case when jsonb_typeof(old.skills->'estilos') = 'array' then old.skills->'estilos' else '[]'::jsonb end) o
                                      where o.value->>'id' = e.value->>'id' limit 1), 'F')))
                              else e.value end order by e.ord)
        from jsonb_array_elements(case when jsonb_typeof(new.skills->'estilos') = 'array' then new.skills->'estilos' else '[]'::jsonb end)
             with ordinality as e(value, ord)), '[]'::jsonb));
    end if;
    foreach k in array array['magias', 'passivas'] loop
      n := jsonb_array_length(coalesce(old.skills->k, '[]'::jsonb));
      if jsonb_array_length(coalesce(new.skills->k, '[]'::jsonb)) < n then
        raise exception 'Só o mestre pode remover % já colocadas', k;
      end if;
      if n > 0 and (
        select jsonb_agg(e.value order by e.ord)
        from jsonb_array_elements(new.skills->k) with ordinality as e(value, ord)
        where e.ord <= n
      ) is distinct from old.skills->k then
        raise exception 'Só o mestre pode editar % já colocadas', k;
      end if;
      -- skill nova do player sempre nasce no rank F (só o mestre ou uma evolução muda o rank)
      new.skills := jsonb_set(new.skills, array[k], coalesce((
        select jsonb_agg(case when jsonb_typeof(e.value) = 'object' and e.ord > n then jsonb_set(e.value, '{rank}', '"F"') else e.value end order by e.ord)
        from jsonb_array_elements(coalesce(new.skills->k, '[]'::jsonb)) with ordinality as e(value, ord)), '[]'::jsonb));
    end loop;
  end if;
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;
