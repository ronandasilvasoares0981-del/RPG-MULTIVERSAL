-- ============================================================
-- Rank Lendário (entre Único e Divino) nas skills da loja, das cartas e nos itens de evolução.
-- Já inclui tudo da migracao-quantidade.sql: se rodar este, não precisa rodar aquele.
-- Só troca 3 funções; não apaga nem altera nenhuma ficha. Pode rodar mais de uma vez.
-- Rode DEPOIS de migracao-moedas.sql. (o schema.sql já inclui tudo isto)
-- ============================================================

-- compra na loja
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

-- recompensa das cartas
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

-- uso de um item de evolução numa skill
create or replace function use_evolution(p_char uuid, p_item text, p_kind text, p_skill text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ch characters; ev jsonb; sk jsonb; frm text; to_r text;
begin
  select * into ch from characters where id = p_char for update;
  if not found then raise exception 'Ficha não encontrada'; end if;
  if not (is_master() or (ch.owner_id = auth.uid() and not ch.is_npc)) then raise exception 'Sem permissão'; end if;
  if p_kind not in ('magias', 'passivas', 'estilos') then raise exception 'Tipo de skill inválido'; end if;
  select e into ev from jsonb_array_elements(coalesce(ch.master_data->'evolutions', '[]'::jsonb)) e where e->>'id' = p_item;
  if ev is null then raise exception 'Item de evolução não encontrado'; end if;
  select s into sk from jsonb_array_elements(coalesce(ch.skills->p_kind, '[]'::jsonb)) s where s->>'id' = p_skill;
  if sk is null then raise exception 'Skill não encontrada'; end if;
  frm := coalesce(nullif(ev->>'from', ''), 'F');
  to_r := coalesce(nullif(ev->>'to', ''), 'E');
  if coalesce(sk->>'rank', 'F') <> frm then
    raise exception 'Este item evolui skills de rank % (esta skill é rank %)', frm, coalesce(sk->>'rank', 'F');
  end if;
  perform set_config('app.bypass', '1', true);
  update characters set
    skills = jsonb_set(skills, array[p_kind], (
      select jsonb_agg(case when s->>'id' = p_skill then jsonb_set(s, '{rank}', to_jsonb(to_r)) else s end)
      from jsonb_array_elements(skills->p_kind) s)),
    master_data = jsonb_set(master_data, '{evolutions}', coalesce((
      select jsonb_agg(case when e->>'id' = p_item then jsonb_set(e, '{qty}', to_jsonb(coalesce(nullif(e->>'qty', '')::bigint, 1) - 1)) else e end)
             filter (where not (e->>'id' = p_item and coalesce(nullif(e->>'qty', '')::bigint, 1) <= 1))
      from jsonb_array_elements(master_data->'evolutions') e), '[]'::jsonb), true)
  where id = p_char;
  return jsonb_build_object('skill', p_skill, 'kind', p_kind, 'rank', to_r);
end $$;
grant execute on function use_evolution(uuid, text, text, text) to authenticated;

notify pgrst, 'reload schema';

-- confirmação: tem que aparecer esta linha no resultado
select 'Pronto! Rank Lendário instalado.' as resultado
 where pg_get_functiondef('public.buy_item(uuid, uuid, integer)'::regprocedure) like '%Lendário%'
   and pg_get_functiondef('public.sys_apply_part(uuid, text, text, text, jsonb, uuid, text)'::regprocedure) like '%Lendário%';
