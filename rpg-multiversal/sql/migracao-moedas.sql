-- ============================================================
-- Moedas: Bronze, Prata, Ouro, Platina e Ouro Estelar.
-- O saldo continua num número só, contado em BRONZE:
--   1 Prata = 100 Bronze · 1 Ouro = 100 Prata · 1 Platina = 1.000 Ouro · 1 Ouro Estelar = 1.000 Platina
-- 1 Ouro Estelar = 10.000.000.000 Bronze, que não cabe em "integer": as colunas passam a "bigint".
-- Pode rodar mais de uma vez. Rode DEPOIS de migracao-loja-moedas.sql.
-- ============================================================
alter table characters alter column coins type bigint;
alter table cards alter column price type bigint;
alter table shop_items alter column price type bigint;
alter table shop_purchases alter column price type bigint;

drop function if exists shop_overview(uuid);
drop function if exists adjust_coins(uuid, integer, boolean);

drop function if exists shop_overview(uuid);
create or replace function shop_overview(p_char uuid)
returns table (id uuid, name text, description text, image text, kind text, category text, price bigint,
               stock integer, max_per_player integer, payload jsonb, sold bigint, mine bigint, currency text)
language sql stable security definer set search_path = public as $$
  select i.id, i.name, i.description, i.image, i.kind, i.category, i.price, i.stock, i.max_per_player, i.payload,
         coalesce((select sum(p.qty) from shop_purchases p where p.item_id = i.id), 0),
         coalesce((select sum(p.qty) from shop_purchases p where p.item_id = i.id and p.character_id = p_char), 0),
         i.currency
    from shop_items i
   where i.active and can_see_character(p_char)
   order by i.sort, i.created_at;
$$;
grant execute on function shop_overview(uuid) to authenticated;

create or replace function buy_item(p_char uuid, p_item uuid, p_qty integer default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ch characters; it shop_items; sold int; mine int; cost bigint; pay_n bigint; pay_v bigint; per bigint; skey text; list jsonb; pl jsonb;
begin
  if p_qty is null or p_qty < 1 or p_qty > 99 then raise exception 'Quantidade inválida'; end if;
  select * into ch from characters where id = p_char for update;
  if not found then raise exception 'Ficha não encontrada'; end if;
  if not (is_master() or (ch.owner_id = auth.uid() and not ch.is_npc)) then raise exception 'Sem permissão'; end if;
  select * into it from shop_items where id = p_item and active for update;
  if not found then raise exception 'Item indisponível'; end if;
  pl := coalesce(it.payload, '{}'::jsonb);

  if it.kind = 'habilidade' then
    if p_qty <> 1 then raise exception 'Habilidades são compradas uma de cada vez'; end if;
    skey := case when pl->>'skill' in ('magias', 'passivas', 'estilos') then pl->>'skill' else 'magias' end;
    if exists (select 1 from jsonb_array_elements(coalesce(ch.skills->skey, '[]'::jsonb)) x
                where lower(btrim(x->>'name')) = lower(btrim(it.name))) then
      raise exception 'Você já tem esta habilidade';
    end if;
  end if;

  select coalesce(sum(qty), 0) into sold from shop_purchases where item_id = p_item;
  if it.stock is not null and sold + p_qty > it.stock then raise exception 'Estoque insuficiente'; end if;
  select coalesce(sum(qty), 0) into mine from shop_purchases where item_id = p_item and character_id = p_char;
  if it.max_per_player is not null and mine + p_qty > it.max_per_player then raise exception 'Limite por personagem atingido'; end if;

  cost := it.price * p_qty;
  pay_v := case when it.currency = 'virada' then cost else 0 end;
  pay_n := cost - pay_v;
  if ch.coins < pay_n then raise exception 'Moedas insuficientes'; end if;
  if ch.event_coins < pay_v then raise exception 'Moedas da Virada insuficientes'; end if;

  perform set_config('app.bypass', '1', true);
  if it.kind = 'habilidade' then
    list := coalesce(ch.skills->skey, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid()::text, 'name', it.name, 'description', it.description,
      'cost', coalesce(pl->>'cost', ''), 'damage', coalesce(pl->>'damage', ''), 'range', coalesce(pl->>'range', ''),
      'rank', case when pl->>'rank' in ('F','E','D','C','B','A','S','Definitivo','Único','Lendário','Divino') then pl->>'rank' else 'F' end, 'source', 'loja'));
    update characters set coins = coins - pay_n, event_coins = event_coins - pay_v, skills = jsonb_set(skills, array[skey], list, true) where id = p_char;
  else
    per := greatest(1, coalesce(nullif(pl->>'qty', '')::bigint, 1)) * p_qty;
    list := coalesce(ch.data->'items', '[]'::jsonb);
    if exists (select 1 from jsonb_array_elements(list) x where lower(btrim(x->>'name')) = lower(btrim(it.name))) then
      list := (select jsonb_agg(case when lower(btrim(x->>'name')) = lower(btrim(it.name))
                                     then jsonb_set(x, '{qty}', to_jsonb(coalesce(nullif(x->>'qty', '')::bigint, 1) + per)) else x end)
                 from jsonb_array_elements(list) x);
    else
      list := list || jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text, 'name', it.name, 'qty', per, 'desc', it.description, 'source', 'loja'));
    end if;
    update characters set coins = coins - pay_n, event_coins = event_coins - pay_v, data = jsonb_set(data, '{items}', list, true) where id = p_char;
  end if;
  insert into shop_purchases (item_id, character_id, qty, price, currency) values (p_item, p_char, p_qty, it.price, it.currency);
  return jsonb_build_object('coins', ch.coins - pay_n, 'event_coins', ch.event_coins - pay_v, 'name', it.name, 'kind', it.kind, 'paid', cost, 'currency', it.currency);
end $$;
grant execute on function buy_item(uuid, uuid, integer) to authenticated;

create or replace function adjust_coins(p_char uuid, p_amount bigint, p_set boolean default false) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if not is_master() then raise exception 'Só o mestre mexe nas moedas'; end if;
  if p_amount is null then raise exception 'Valor inválido'; end if;
  update characters set coins = case when p_set then greatest(0, p_amount) else greatest(0, coins + p_amount) end
   where id = p_char returning coins into v;
  if not found then raise exception 'Ficha não encontrada'; end if;
  return v;
end $$;
grant execute on function adjust_coins(uuid, bigint, boolean) to authenticated;

create or replace function bet_card(p_char uuid, p_card uuid, p_spins integer default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ch characters; cd cards; cost bigint; did uuid; res jsonb;
begin
  if p_spins is null or p_spins < 1 or p_spins > 10 then raise exception 'Giros inválidos (1 a 10)'; end if;
  select * into ch from characters where id = p_char for update;
  if not found then raise exception 'Ficha não encontrada'; end if;
  if not (is_master() or (ch.owner_id = auth.uid() and not ch.is_npc)) then raise exception 'Sem permissão'; end if;
  select * into cd from cards where id = p_card and active and price is not null;
  if not found then raise exception 'Esta carta não está à venda'; end if;
  cost := cd.price * p_spins;
  if ch.coins < cost then raise exception 'Moedas insuficientes'; end if;
  perform set_config('app.bypass', '1', true);
  update characters set coins = coins - cost where id = p_char;
  insert into card_draws (character_id, card_id, spins) values (p_char, p_card, p_spins) returning id into did;
  res := draw_card(did);
  return res || jsonb_build_object('paid', cost, 'coins', (select coins from characters where id = p_char));
end $$;
grant execute on function bet_card(uuid, uuid, integer) to authenticated;

create or replace function sys_apply_part(p_char uuid, k text, nm text, ds text, pl jsonb, p_card uuid, rar text) returns void
language plpgsql security definer set search_path = public as $$
declare
  cur characters; skey text; q bigint; list jsonb; from_r text; to_r text;
begin
  pl := coalesce(pl, '{}'::jsonb);
  select * into cur from characters where id = p_char;
  if k = 'item' then
    q := greatest(1, coalesce(nullif(pl->>'qty', '')::bigint, 1));
    list := coalesce(cur.data->'items', '[]'::jsonb);
    if exists (select 1 from jsonb_array_elements(list) x where lower(btrim(x->>'name')) = lower(btrim(nm))) then
      list := (select jsonb_agg(case when lower(btrim(x->>'name')) = lower(btrim(nm))
                                     then jsonb_set(x, '{qty}', to_jsonb(coalesce(nullif(x->>'qty', '')::bigint, 1) + q)) else x end)
                 from jsonb_array_elements(list) x);
    else
      list := list || jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text, 'name', nm, 'qty', q, 'desc', coalesce(ds, ''), 'source', 'carta'));
    end if;
    update characters set data = jsonb_set(data, '{items}', list, true) where id = p_char;
  elsif k = 'buff' then
    if jsonb_typeof(pl->'mods') = 'array' and jsonb_array_length(pl->'mods') > 0 then
      perform sys_card_buff(p_char, p_card, nm, ds, pl, rar);
    else
      insert into effects (character_id, kind, icon, name, description, duration, mods, source, card_id, rarity)
      values (p_char, case when pl->>'type' = 'debuff' then 'debuff' else 'buff' end, coalesce(pl->>'icon', ''), nm, coalesce(ds, ''),
              coalesce(pl->>'duration', ''), '[]'::jsonb, 'carta', p_card, rar);
    end if;
  elsif k = 'habilidade' then
    skey := case when pl->>'skill' in ('magias', 'passivas', 'estilos') then pl->>'skill' else 'magias' end;
    list := coalesce(cur.skills->skey, '[]'::jsonb);
    if exists (select 1 from jsonb_array_elements(list) x where lower(btrim(x->>'name')) = lower(btrim(nm))) then
      perform sys_note('skill_dup', nm);
      return;
    end if;
    list := list || jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid()::text, 'name', nm, 'description', coalesce(ds, ''),
      'cost', coalesce(pl->>'cost', ''), 'damage', coalesce(pl->>'damage', ''), 'range', coalesce(pl->>'range', ''),
      'rank', case when pl->>'rank' in ('F','E','D','C','B','A','S','Definitivo','Único','Lendário','Divino') then pl->>'rank' else 'F' end, 'source', 'carta'));
    update characters set skills = jsonb_set(skills, array[skey], list, true) where id = p_char;
  elsif k = 'moedas' then
    q := greatest(0, coalesce(nullif(pl->>'coins', '')::numeric::bigint, 0));
    update characters set coins = coins + q where id = p_char;
  elsif k = 'evolucao' then
    from_r := case when pl->>'from' in ('F','E','D','C','B','A','S','Definitivo','Único','Lendário','Divino') then pl->>'from' else 'F' end;
    to_r := case when pl->>'to' in ('F','E','D','C','B','A','S','Definitivo','Único','Lendário','Divino') then pl->>'to' else 'E' end;
    list := coalesce(cur.master_data->'evolutions', '[]'::jsonb);
    if exists (select 1 from jsonb_array_elements(list) x where lower(btrim(x->>'name')) = lower(btrim(nm)) and x->>'from' = from_r and x->>'to' = to_r) then
      list := (select jsonb_agg(case when lower(btrim(x->>'name')) = lower(btrim(nm)) and x->>'from' = from_r and x->>'to' = to_r
                                     then jsonb_set(x, '{qty}', to_jsonb(coalesce(nullif(x->>'qty', '')::bigint, 1) + 1)) else x end)
                 from jsonb_array_elements(list) x);
    else
      list := list || jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text, 'name', nm, 'description', coalesce(ds, ''),
                                                           'from', from_r, 'to', to_r, 'qty', 1, 'source', 'carta'));
    end if;
    update characters set master_data = jsonb_set(master_data, '{evolutions}', list, true) where id = p_char;
  end if;
end $$;
revoke all on function sys_apply_part(uuid, text, text, text, jsonb, uuid, text) from public, anon, authenticated;

