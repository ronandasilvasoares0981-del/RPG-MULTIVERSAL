-- Moeda de evento (Moeda da Virada) e loja que vende por ela.
-- Rode UMA vez no SQL Editor do Supabase (banco que já existe). Quem cria o banco do zero usa só o schema.sql.
-- Seguro rodar de novo. Não apaga nem muda dados: cria colunas novas (saldo começa em 0) e troca 4 funções.
begin;
alter table characters add column if not exists event_coins bigint not null default 0;
alter table characters drop constraint if exists characters_event_coins_check;
alter table characters add constraint characters_event_coins_check check (event_coins >= 0);
alter table shop_items add column if not exists currency text not null default 'normal';
alter table shop_items drop constraint if exists shop_items_currency_check;
alter table shop_items add constraint shop_items_currency_check check (currency in ('normal', 'virada'));
alter table shop_purchases add column if not exists currency text not null default 'normal';

create or replace function characters_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_master() then
    new.owner_id := auth.uid();
    new.is_npc := false;
    new.master_data := '{"level":1,"class_level":1,"blessing":"","curse":"","elements":"","contracts":[]}'::jsonb;
    new.bars := '{"vida":{"cur":100,"max":100},"sanidade":{"cur":100,"max":100},"stamina":{"cur":100,"max":100}}'::jsonb;
    new.skills := '{"magias":[],"passivas":[],"estilos":[]}'::jsonb;
    new.coins := 0;
    new.event_coins := 0;
  end if;
  return new;
end $$;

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

create or replace function adjust_event_coins(p_char uuid, p_amount bigint, p_set boolean default false) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if not is_master() then raise exception 'Só o mestre mexe nas moedas'; end if;
  if p_amount is null then raise exception 'Valor inválido'; end if;
  update characters set event_coins = case when p_set then greatest(0, p_amount) else greatest(0, event_coins + p_amount) end
   where id = p_char returning event_coins into v;
  if not found then raise exception 'Ficha não encontrada'; end if;
  return v;
end $$;
grant execute on function adjust_event_coins(uuid, bigint, boolean) to authenticated;
commit;
notify pgrst, 'reload schema';
