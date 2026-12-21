-- ============================================================
-- Comandos do mestre: barras e substatus alterados de forma atômica.
-- Pode rodar mais de uma vez. Rode DEPOIS de migracao-loja-moedas.sql.
--
-- Por que existe: antes o painel de combate regravava o objeto "bars"
-- inteiro a partir de uma cópia antiga, apagando mudanças feitas em outro
-- lugar, e a barra não podia passar do máximo base mesmo com buff de máximo.
-- ============================================================

-- máximo real da barra (base + % e pontos dos estados), igual a effectiveBars() no site
create or replace function bar_cap(p_char uuid, p_key text, p_base int) returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, round(
    greatest(1, coalesce(p_base, 1))::numeric
      * (1 + coalesce(sum(case when coalesce(m->>'kind', 'pct') <> 'flat' then (m->>'value')::numeric end), 0) / 100)
      + coalesce(sum(case when m->>'kind' = 'flat' then (m->>'value')::numeric end), 0)
  )::int)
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
  if p_key not in ('vida', 'sanidade', 'stamina') then raise exception 'Barra desconhecida: %', p_key; end if;
  select bars into b from characters where id = p_char for update;
  if not found then raise exception 'Ficha não encontrada'; end if;
  b := coalesce(b, '{}'::jsonb);
  cur := coalesce(nullif(b->p_key->>'cur', '')::numeric::int, 0);
  mx := coalesce(nullif(b->p_key->>'max', '')::numeric::int, 100);
  if p_max is not null then mx := greatest(0, p_max); end if;
  if p_cur is not null then cur := p_cur; end if;
  if p_delta is not null then cur := cur + p_delta; end if;
  cap := bar_cap(p_char, p_key, mx);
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

revoke all on function bar_cap(uuid, text, int) from public, anon;
revoke all on function master_bar(uuid, text, int, int, int) from public, anon;
revoke all on function master_attr(uuid, text, int) from public, anon;
grant execute on function bar_cap(uuid, text, int) to authenticated;
grant execute on function master_bar(uuid, text, int, int, int) to authenticated;
grant execute on function master_attr(uuid, text, int) to authenticated;
