-- Moedas, Loja e aposta em cartas.
-- Rode UMA vez no SQL Editor do Supabase (banco que já existe). Quem cria o banco do zero usa só o schema.sql.
-- Seguro rodar de novo. Não apaga dados: cria a coluna de moedas (começa em 0), as tabelas da loja e troca 4 funções.

-- ============ MOEDAS, LOJA E APOSTA EM CARTAS ============
-- Moedas ficam na ficha; só o mestre altera direto (o trigger bloqueia o resto). Compras e apostas passam por funções do servidor.
alter table characters add column if not exists coins bigint not null default 0;
alter table characters drop constraint if exists characters_coins_check;
alter table characters add constraint characters_coins_check check (coins >= 0);

-- preço por giro: NULL = a carta não está à venda (só o mestre libera); 0 = grátis; >0 = moedas por giro
alter table cards add column if not exists price bigint;
alter table cards drop constraint if exists cards_price_check;
alter table cards add constraint cards_price_check check (price is null or price >= 0);

-- recompensa nova: moedas (payload: {coins: N})
alter table card_rewards drop constraint if exists card_rewards_kind_check;
alter table card_rewards add constraint card_rewards_kind_check
  check (kind in ('nada','item','buff','habilidade','evolucao','combo','moedas'));

create table if not exists shop_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  image text not null default '',
  kind text not null default 'item' check (kind in ('item','habilidade')),
  category text not null default '',
  price bigint not null default 0 check (price >= 0),
  stock integer check (stock is null or stock >= 0),                       -- vazio = ilimitado
  max_per_player integer check (max_per_player is null or max_per_player >= 1), -- vazio = ilimitado
  payload jsonb not null default '{}'::jsonb,   -- item: {qty} por compra | habilidade: {skill, rank, cost, damage, range}
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists shop_purchases (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references shop_items(id) on delete cascade,
  character_id uuid not null references characters(id) on delete cascade,
  qty integer not null check (qty > 0),
  price bigint not null,
  created_at timestamptz not null default now()
);
create index if not exists shop_purchases_item on shop_purchases(item_id);
create index if not exists shop_purchases_char on shop_purchases(character_id);

alter table shop_items enable row level security;
alter table shop_purchases enable row level security;
drop policy if exists shop_items_select on shop_items;
create policy shop_items_select on shop_items for select to authenticated using (active or is_master());
drop policy if exists shop_items_write on shop_items;
create policy shop_items_write on shop_items for all to authenticated using (is_master()) with check (is_master());
drop policy if exists shop_purchases_select on shop_purchases;
create policy shop_purchases_select on shop_purchases for select to authenticated using (can_see_character(character_id));
-- bancos antigos: valores de moedas passam a bigint (1 Ouro Estelar = 10 bilhões de Bronze)
alter table characters alter column coins type bigint;
alter table cards alter column price type bigint;
alter table shop_items alter column price type bigint;
alter table shop_purchases alter column price type bigint;

-- sem política de escrita em shop_purchases: só buy_item (security definer) grava

-- vitrine: itens ativos + quanto já foi vendido + quanto esta ficha já comprou
-- bancos antigos: a função devolvia price integer; precisa apagar antes de mudar o tipo de retorno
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

-- compra: valida dono, estoque, limite e saldo; desconta e entrega (item na lista de itens, habilidade nas skills)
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

-- mestre: dar, tirar (p_set = false, valor positivo ou negativo) ou definir o saldo (p_set = true)
-- a versão antiga (integer) ficaria duplicada e o site não saberia qual chamar
drop function if exists adjust_coins(uuid, integer, boolean);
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

-- cartas que o player pode apostar (ativas e com preço definido). Nunca expõe as recompensas.
create or replace function cards_for_bet(p_char uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description,
                                               'image', c.image, 'position', c.position, 'price', c.price) order by c.position), '[]'::jsonb)
    from cards c
   where c.active and c.price is not null and can_see_character(p_char);
$$;
grant execute on function cards_for_bet(uuid) to authenticated;

-- aposta: cobra (preço x giros), cria o sorteio e já sorteia no servidor, tudo na mesma transação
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


-- ---- funções alteradas ----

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

create or replace function sys_draw_one(p_char uuid, p_card uuid, p_force text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  part jsonb; cd cards; rw card_rewards;
  total numeric; r numeric; acc numeric := 0; pl jsonb;
  v_pulls int; v_pm int; mode text; modes text[]; m text; guaranteed text := null; notes jsonb;
  epic text[] := array['epico','lendario','mitico','secreto','divino'];
begin
  select * into cd from cards where id = p_card;
  if not found then raise exception 'Carta não encontrada'; end if;
  perform set_config('app.draw_notes', '[]', true);

  insert into card_pity (character_id, card_id) values (p_char, p_card) on conflict do nothing;
  select t.pulls, t.pulls_mitico into v_pulls, v_pm from card_pity t where t.character_id = p_char and t.card_id = p_card for update;

  modes := array[]::text[];
  if cd.pity_mitico > 0 and v_pm + 1 >= cd.pity_mitico then modes := array_append(modes, 'pity_m'); end if;
  if cd.pity_lendario > 0 and v_pulls + 1 >= cd.pity_lendario then modes := array_append(modes, 'pity'); end if;
  if p_force is not null then modes := array_append(modes, p_force); end if;
  modes := array_append(modes, 'normal');
  foreach m in array modes loop
    select coalesce(sum(weight), 0) into total from card_rewards
      where card_id = p_card and weight > 0
        and case m when 'pity_m' then rarity = 'mitico' when 'pity' then rarity = 'lendario' when 'lendario' then rarity = 'lendario'
                   when 'epico' then rarity = any(epic) else true end;
    if total > 0 then mode := m; exit; end if;
  end loop;
  if mode is null then raise exception 'Esta carta ainda não tem recompensas'; end if;
  if mode = 'pity_m' then guaranteed := 'mitico'; elsif mode = 'pity' then guaranteed := 'lendario';
  elsif mode in ('epico', 'lendario') then guaranteed := mode; end if;

  r := random() * total;
  for rw in select * from card_rewards
             where card_id = p_card and weight > 0
               and case mode when 'pity_m' then rarity = 'mitico' when 'pity' then rarity = 'lendario' when 'lendario' then rarity = 'lendario'
                             when 'epico' then rarity = any(epic) else true end
             order by created_at, id loop
    acc := acc + rw.weight;
    if r < acc then exit; end if;
  end loop;

  perform set_config('app.bypass', '1', true);
  pl := coalesce(rw.payload, '{}'::jsonb);
  if rw.kind = 'combo' then
    if jsonb_typeof(pl->'parts') = 'array' then
      for part in select value from jsonb_array_elements(pl->'parts') limit 12 loop
        if part->>'kind' in ('item', 'buff', 'habilidade', 'evolucao', 'moedas') then
          perform sys_apply_part(p_char, part->>'kind', coalesce(nullif(part->>'name', ''), rw.name),
                                 coalesce(nullif(part->>'description', ''), rw.description), part->'payload', p_card, rw.rarity);
        end if;
      end loop;
    end if;
  elsif rw.kind <> 'nada' then
    perform sys_apply_part(p_char, rw.kind, rw.name, rw.description, pl, p_card, rw.rarity);
  end if;

  insert into card_log (character_id, card_id, card_name, reward_name, rarity, kind)
  values (p_char, p_card, cd.name, rw.name, rw.rarity, rw.kind);

  v_pulls := case when rw.rarity = any(array['lendario','mitico','secreto','divino']) and rw.kind <> 'nada' then 0 else v_pulls + 1 end;
  v_pm := case when rw.rarity = any(array['mitico','secreto','divino']) and rw.kind <> 'nada' then 0 else v_pm + 1 end;
  update card_pity t set pulls = v_pulls, pulls_mitico = v_pm where t.character_id = p_char and t.card_id = p_card;
  notes := coalesce(nullif(current_setting('app.draw_notes', true), ''), '[]')::jsonb;

  return jsonb_build_object(
    'card', jsonb_build_object('id', cd.id, 'name', cd.name, 'number', cd.position),
    'pity', case when cd.pity_visivel or is_master()
                 then jsonb_build_object('pulls', v_pulls, 'limit', cd.pity_lendario, 'pulls_mitico', v_pm, 'limit_mitico', cd.pity_mitico)
                 else jsonb_build_object('pulls', 0, 'limit', 0, 'pulls_mitico', 0, 'limit_mitico', 0) end,
    'reward', jsonb_build_object('name', rw.name, 'description', rw.description, 'rarity', rw.rarity, 'kind', rw.kind,
                                 'payload', pl, 'notes', notes,
                                 'guaranteed', case when cd.pity_visivel or is_master() then guaranteed else null end));
end $$;
revoke all on function sys_draw_one(uuid, uuid, text) from public, anon, authenticated;
