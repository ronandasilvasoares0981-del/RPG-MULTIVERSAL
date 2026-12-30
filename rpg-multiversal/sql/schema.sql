-- RPG Multiversal — schema do Supabase
-- Rode este arquivo inteiro no SQL Editor do Supabase (pode rodar de novo sem problema).

-- ============ PERFIS ============
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  display_name text,
  role text not null default 'player' check (role in ('player','master')),
  created_at timestamptz default now()
);

create or replace function is_master() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'master')
$$;

-- O primeiro usuário cadastrado vira mestre; os demais são players.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, display_name, role)
  values (
    new.id, new.email, split_part(new.email, '@', 1),
    case when exists (select 1 from profiles) then 'player' else 'master' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- ============ FICHAS ============
create table if not exists characters (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references profiles(id) on delete set null,
  is_npc boolean not null default false,
  data jsonb not null default '{}'::jsonb,           -- campos do player
  master_data jsonb not null default '{"level":1,"class_level":1,"blessing":"","curse":"","elements":"","contracts":[]}'::jsonb,
  bars jsonb not null default '{"vida":{"cur":100,"max":100},"sanidade":{"cur":100,"max":100},"stamina":{"cur":100,"max":100}}'::jsonb,
  skills jsonb not null default '{"magias":[],"passivas":[],"estilos":[]}'::jsonb,
  photo_url text,
  share_token text unique not null default replace(gen_random_uuid()::text, '-', ''),
  version int not null default 1,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists character_shares (
  character_id uuid references characters(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  primary key (character_id, user_id)
);

create or replace function can_see_character(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_master()
    or exists (select 1 from characters c where c.id = cid and c.owner_id = auth.uid())
    or exists (select 1 from character_shares s where s.character_id = cid and s.user_id = auth.uid())
$$;

-- Player novo não pode nascer com campos do mestre alterados.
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

drop trigger if exists trg_characters_before_insert on characters;
create trigger trg_characters_before_insert before insert on characters
  for each row execute function characters_before_insert();

-- Regras de permissão por campo (quem não é mestre):
--  * não mexe em master_data (Level, Benção, Maldição, Elementos, Contratos), nem nas barras, nem nas moedas
--  * não mexe nos substatus (data.attrs); o bônus deles vem de estados (effects), que só o mestre cria
--  * não mexe nos estilos de luta
--  * magias e passivas: só pode ADICIONAR; depois de colocadas só o mestre edita/remove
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

drop trigger if exists trg_characters_before_update on characters;
create trigger trg_characters_before_update before update on characters
  for each row execute function characters_before_update();

-- ============ FORÇA DOS ELEMENTOS ============
-- Passiva Divina que todo player novo ganha. Cada level de elemento dá +10 em um status, e os itens com elemento
-- (item.el = {"e": elemento, "k": "arma" | "armadura" | "acessorio"}) ficam mais fortes junto.
-- O gatilho soma só a diferença do que já foi somado (master_data.element_bonus), então subir, descer ou apagar um
-- elemento, tirar um item ou tirar a passiva corrige os status sozinho. Ficha sem a passiva não muda.

/** "Elemento Água" → "agua" */
create or replace function element_key(p text) returns text
language sql immutable set search_path = public as $$
  select split_part(translate(lower(translate(trim(regexp_replace(coalesce(p, ''), '^\s*elementos?\s*', '', 'i')),
    'ÁÂÃÀÉÊÍÓÔÕÚÇ', 'AAAAEEIOOOUC')), 'áâãàéêíóôõúç', 'aaaaeeiooouc'), ' ', 1)
$$;

create or replace function element_stat(p text) returns text
language sql immutable set search_path = public as $$
  select case
    when p in ('sagrado', 'luz') then 'mental'
    when p = 'vazio' then 'foco'
    when p in ('metal', 'sangue') then 'fisico'
    when p in ('nuclear', 'fogo', 'calamidade') then 'forca'
    when p in ('terra', 'gelo', 'madeira', 'natureza') then 'defesa'
    when p in ('relampago', 'raio', 'trovao') then 'velocidade'
    when p in ('vento', 'destino') then 'pontaria'
    when p = 'agua' then 'inteligencia'
    when p in ('veneno', 'escuridao', 'trevas', 'sombra', 'sombras') then 'furtividade'
    when p = 'espaco' then 'sabedoria'
    else 'concentracao' end
$$;

create or replace function characters_elements() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  passiva constant text := 'Força dos Elementos';
  bloco constant text := E'ELEMENTO • [^\n]*\n• [^\n]*';
  nomes constant jsonb := '{"mental":"Mental","foco":"Foco","fisico":"Físico","forca":"Força","defesa":"Defesa","velocidade":"Velocidade","pontaria":"Pontaria","inteligencia":"Inteligência","concentracao":"Concentração","furtividade":"Furtividade","sabedoria":"Sabedoria"}';
  priv boolean := coalesce(current_setting('app.bypass', true), '') = '1' or is_master();
  itens jsonb := new.data->'items';
  antes jsonb := '[]';
  lista jsonb := '[]';
  soma jsonb := '{}';
  ja jsonb;
  niveis jsonb := '{}';
  tem boolean;
  it jsonb; r record; st text; k text; onde text; lv int; dif int; txt_e text := ''; txt_i text := ''; txt text;
begin
  if jsonb_typeof(new.data) <> 'object' or jsonb_typeof(new.skills) <> 'object' or jsonb_typeof(new.master_data) <> 'object' then return new; end if;
  if tg_op = 'INSERT' and not new.is_npc
     and not coalesce(new.skills->'passivas', '[]') @> jsonb_build_array(jsonb_build_object('name', passiva)) then
    new.skills := jsonb_set(new.skills, '{passivas}', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'name', passiva, 'rank', 'Divino', 'type', 'comum', 'cost', '', 'range', '',
      'damage', 'Status e itens crescem com os elementos', 'description', '')) || coalesce(new.skills->'passivas', '[]'));
  end if;
  tem := jsonb_typeof(new.skills->'passivas') = 'array' and new.skills->'passivas' @> jsonb_build_array(jsonb_build_object('name', passiva));
  ja := case when jsonb_typeof(new.master_data->'element_bonus') = 'object' then new.master_data->'element_bonus' else '{}' end;

  -- quem não é mestre não pode pôr nem mudar o elemento de um item (senão ganharia status sozinho)
  if tg_op = 'UPDATE' and jsonb_typeof(old.data->'items') = 'array' then antes := old.data->'items'; end if;
  if not priv and jsonb_typeof(itens) = 'array' and itens @? '$[*].el' then
    select coalesce(jsonb_agg(case when i ? 'el' and not exists (
          select 1 from jsonb_array_elements(antes) a where a->>'id' = i->>'id' and a->'el' = i->'el')
          or i ? 'el' and exists (select 1 from jsonb_array_elements(itens) with ordinality y(b, p) where p < o and b->>'id' = i->>'id') then i - 'el' else i end order by o), '[]')
      into itens from jsonb_array_elements(itens) with ordinality x(i, o);
    new.data := jsonb_set(new.data, '{items}', itens);
  end if;

  if not tem and ja = '{}' then return new; end if;

  if tem then
    if jsonb_typeof(new.master_data->'subclasses') = 'array' then
      for r in select trim(regexp_replace(s->>'name', '^\s*elementos?\s*', '', 'i')) nome, element_key(s->>'name') e, least((s->>'level')::numeric, 100000)::int lv
               from jsonb_array_elements(new.master_data->'subclasses') s
               where s->>'name' ~* 'element' and s->>'level' ~ '^\d{1,9}$' and element_key(s->>'name') <> ''
               order by 3 desc, 1 loop
        st := element_stat(r.e);
        if r.lv > coalesce((niveis->>r.e)::int, 0) then niveis := niveis || jsonb_build_object(r.e, r.lv); end if;
        soma := soma || jsonb_build_object(st, coalesce((soma->>st)::int, 0) + r.lv * 10);
        txt_e := txt_e || E'\n' || r.nome || ' ' || r.lv || ' • +' || replace(to_char(r.lv * 10, 'FM999,999,999'), ',', '.') || ' ' || (nomes->>st);
      end loop;
    end if;
    if jsonb_typeof(itens) = 'array' then
      for it in select i from jsonb_array_elements(itens) with ordinality x(i, o) order by o loop
        k := element_key(it#>>'{el,e}'); onde := it#>>'{el,k}';
        if k <> '' and onde in ('arma', 'armadura', 'acessorio') then
          lv := coalesce((niveis->>k)::int, 0); st := element_stat(k);
          txt := 'ELEMENTO • ' || upper(coalesce(nullif(it#>>'{el,n}', ''), k)) || ' ' || lv || E'\n• ' || case onde
            when 'arma' then 'Uma vez por turno, o golpe que acertar causa +' || replace(to_char(lv * 100, 'FM999,999,999'), ',', '.') || '. Some no fim, sem multiplicar.'
            when 'armadura' then 'Todo golpe contra você causa ' || replace(to_char(lv * 20, 'FM999,999,999'), ',', '.') || ' a menos. +' || replace(to_char(lv * 10, 'FM999,999,999'), ',', '.') || ' ' || (nomes->>st) || ', já somado.'
            else '+' || replace(to_char(lv * 10, 'FM999,999,999'), ',', '.') || ' ' || (nomes->>st) || ', já somado.' end;
          it := it || jsonb_build_object('desc', case when it->>'desc' ~ bloco then regexp_replace(it->>'desc', bloco, txt)
            else ltrim(rtrim(coalesce(it->>'desc', ''), E' \n\r') || E'\n\n' || txt, E'\n') end);
          if onde = 'arma' then txt_i := txt_i || E'\n' || coalesce(it->>'name', 'Arma') || ' • +' || replace(to_char(lv * 100, 'FM999,999,999'), ',', '.') || ' de dano por turno';
          else
            soma := soma || jsonb_build_object(st, coalesce((soma->>st)::int, 0) + lv * 10);
            txt_i := txt_i || E'\n' || coalesce(it->>'name', 'Item') || ' • +' || replace(to_char(lv * 10, 'FM999,999,999'), ',', '.') || ' ' || (nomes->>st)
              || case when onde = 'armadura' then ' • golpes −' || replace(to_char(lv * 20, 'FM999,999,999'), ',', '.') else '' end;
          end if;
        elsif not it ? 'el' and it->>'desc' ~ bloco and exists (select 1 from jsonb_array_elements(antes) a where a->>'id' = it->>'id' and a ? 'el') then
          -- o mestre tirou o elemento do item: o texto do bônus sai junto
          it := it || jsonb_build_object('desc', rtrim(regexp_replace(it->>'desc', E'\n*' || bloco, ''), E' \n'));
        end if;
        lista := lista || jsonb_build_array(it);
      end loop;
      if lista is distinct from itens then new.data := jsonb_set(new.data, '{items}', lista); end if;
    end if;
    txt := E'EFEITO\n• Cada level de elemento dá +10 em um status.\n• Arma com elemento: +100 de dano por level, uma vez por turno.\n• Armadura com elemento: cada golpe causa 20 a menos por level, e +10 de status por level.\n• Acessório com elemento: +10 de status por level.\n• Subiu o level do elemento, tudo sobe junto, sozinho.\n\nELEMENTOS • já somado na ficha'
      || coalesce(nullif(txt_e, ''), E'\nNenhum elemento ainda.')
      || case when txt_i <> '' then E'\n\nITENS • status já somados na ficha' || txt_i else '' end;
    new.skills := jsonb_set(new.skills, '{passivas}', (select jsonb_agg(case when s->>'name' = passiva then s || jsonb_build_object('description', txt) else s end order by o)
      from jsonb_array_elements(new.skills->'passivas') with ordinality x(s, o)));
  end if;

  if soma is distinct from ja then
    for k in select jsonb_object_keys(soma || ja) loop
      dif := coalesce((soma->>k)::int, 0) - coalesce((ja->>k)::int, 0);
      if dif <> 0 then
        onde := case when k in ('mental', 'foco', 'fisico') then 'totals' else 'attrs' end;
        new.data := jsonb_set(new.data, array[onde], coalesce(nullif(new.data->onde, 'null'), '{}') || jsonb_build_object(k,
          greatest(0, coalesce(case when new.data->onde->>k ~ '^-?\d+(\.\d+)?$' then (new.data->onde->>k)::numeric end, 0) + dif)));
      end if;
    end loop;
    new.master_data := case when soma = '{}' then new.master_data - 'element_bonus' else new.master_data || jsonb_build_object('element_bonus', soma) end;
  end if;
  return new;
end $$;

-- o nome vem depois de "trg_characters_before_…" na ordem alfabética: roda depois das regras de permissão
drop trigger if exists trg_characters_elements on characters;
create trigger trg_characters_elements before insert or update on characters
  for each row execute function characters_elements();

-- ============ STATUS POR MAGÍCULAS ============
-- Passiva que faz os status subirem junto com as Magículas máximas. Só vale para a ficha em que o mestre ligar:
-- master_data.magicula_status = {"passiva": nome da passiva, "cada": 1000, "da": 5, "soma": o que já foi somado}.
-- Fica em master_data porque o player não mexe nele. O gatilho soma só a diferença, então subir, descer ou tirar a
-- passiva corrige os status sozinho. A Sabedoria fica de fora. A linha "AGORA • …" da passiva é refeita junto.
create or replace function characters_magicula_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb := new.master_data->'magicula_status';
  tem boolean; mx numeric; v int; dif int; k text; onde text; txt text;
begin
  if jsonb_typeof(cfg) is distinct from 'object' or jsonb_typeof(new.data) is distinct from 'object' then return new; end if;
  tem := jsonb_typeof(new.skills->'passivas') = 'array'
    and new.skills->'passivas' @> jsonb_build_array(jsonb_build_object('name', cfg->>'passiva'));
  mx := case when new.bars#>>'{stamina,max}' ~ '^\d{1,12}(\.\d+)?$' then (new.bars#>>'{stamina,max}')::numeric else 0 end;
  v := case when tem then floor(mx / greatest(1, (cfg->>'cada')::int)) * (cfg->>'da')::int else 0 end;
  dif := v - coalesce((cfg->>'soma')::int, 0);
  if dif <> 0 then
    foreach k in array array['forca', 'defesa', 'velocidade', 'pontaria', 'inteligencia', 'concentracao', 'furtividade', 'mental', 'foco', 'fisico'] loop
      onde := case when k in ('mental', 'foco', 'fisico') then 'totals' else 'attrs' end;
      new.data := jsonb_set(new.data, array[onde], coalesce(nullif(new.data->onde, 'null'), '{}') || jsonb_build_object(k,
        greatest(0, coalesce(case when new.data->onde->>k ~ '^-?\d+(\.\d+)?$' then (new.data->onde->>k)::numeric end, 0) + dif)));
    end loop;
  end if;
  if tem then
    txt := 'AGORA • ' || replace(to_char(floor(mx), 'FM999,999,999,999'), ',', '.') || ' Magículas máximas • +'
      || replace(to_char(v, 'FM999,999,999'), ',', '.') || ' em cada status';
    new.skills := jsonb_set(new.skills, '{passivas}', (select jsonb_agg(case when s->>'name' = cfg->>'passiva'
        then s || jsonb_build_object('description', regexp_replace(s->>'description', 'AGORA • [^\n]*', txt)) else s end order by o)
      from jsonb_array_elements(new.skills->'passivas') with ordinality x(s, o)));
    new.master_data := jsonb_set(new.master_data, '{magicula_status,soma}', to_jsonb(v));
  else
    new.master_data := new.master_data - 'magicula_status';
  end if;
  return new;
end $$;

-- roda depois das regras de permissão e dos elementos (ordem alfabética)
drop trigger if exists trg_characters_magicula_status on characters;
create trigger trg_characters_magicula_status before insert or update on characters
  for each row execute function characters_magicula_status();

-- ============ EFEITOS (BUFF / DEBUFF — só o mestre adiciona) ============
create table if not exists effects (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references characters(id) on delete cascade,
  kind text not null default 'buff' check (kind in ('buff','debuff')),
  icon text default '',
  name text not null,
  description text default '',
  duration text default '',
  mods jsonb not null default '[]'::jsonb,
  created_at timestamptz default now()
);

alter table effects add column if not exists icon text default '';
alter table effects add column if not exists duration text default '';
alter table effects add column if not exists mods jsonb not null default '[]'::jsonb;
alter table effects add column if not exists source text default '';
alter table effects add column if not exists card_id uuid;
alter table effects add column if not exists rarity text default '';

-- ============ DADOS ============
create table if not exists rolls (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references characters(id) on delete cascade,
  user_id uuid references profiles(id) on delete set null,
  label text default '',
  expr text not null,
  total int not null,
  detail jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

-- ============ CARTAS (raridades, recompensas, garantia/pity, giros múltiplos, grimório) ============
create table if not exists cards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text default '',
  position int default 0,                       -- vira o número romano da carta
  created_at timestamptz default now()
);
alter table cards add column if not exists active boolean not null default true;
alter table cards add column if not exists image text default '';
alter table cards add column if not exists pity_lendario int not null default 100 check (pity_lendario >= 0); -- 0 = sem garantia
alter table cards add column if not exists pity_mitico int not null default 0 check (pity_mitico >= 0);       -- 0 = sem garantia
alter table cards add column if not exists pity_visivel boolean not null default true;                          -- false = player não vê o contador

-- recompensas possíveis de cada carta (o player nunca lê esta tabela: só vê raridade e %)
create table if not exists card_rewards (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references cards(id) on delete cascade,
  kind text not null default 'nada' check (kind in ('nada','item','buff','habilidade','evolucao','combo')),
  rarity text not null default 'comum' check (rarity in ('comum','incomum','raro','epico','lendario','mitico','secreto','divino')),
  weight numeric not null default 1 check (weight >= 0),
  name text not null default '',
  description text default '',
  -- buff: {type:'buff'|'debuff', icon, duration, mods:[{target,kind,value}]}
  -- habilidade: {skill:'magias'|'passivas'|'estilos', rank, cost, damage, range}
  -- evolucao: {from, to}   item: {qty}   combo: {parts:[{kind,name,description,payload}]}
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz default now()
);
create index if not exists card_rewards_card on card_rewards(card_id);

-- migra o formato antigo (cards.outcomes) para recompensas e remove a coluna
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cards' and column_name = 'outcomes') then
    insert into card_rewards (card_id, kind, rarity, weight, name, description, payload)
    select c.id,
      case o->>'type' when 'nada' then 'nada' when 'buff' then 'buff' when 'debuff' then 'buff' else 'habilidade' end,
      'comum',
      greatest(coalesce((o->>'weight')::numeric, 1), 0),
      coalesce(nullif(o->>'name', ''), nullif(o->>'label', ''), 'Nada acontece'),
      coalesce(o->>'description', ''),
      case o->>'type'
        when 'buff' then jsonb_build_object('type', 'buff', 'icon', coalesce(o->>'icon', ''))
        when 'debuff' then jsonb_build_object('type', 'debuff', 'icon', coalesce(o->>'icon', ''))
        when 'magia' then jsonb_build_object('skill', 'magias', 'cost', coalesce(o->>'cost', ''), 'damage', coalesce(o->>'damage', ''), 'range', coalesce(o->>'range', ''))
        when 'passiva' then jsonb_build_object('skill', 'passivas')
        when 'estilo' then jsonb_build_object('skill', 'estilos', 'cost', coalesce(o->>'cost', ''), 'damage', coalesce(o->>'damage', ''), 'range', coalesce(o->>'range', ''))
        else '{}'::jsonb end
    from cards c, jsonb_array_elements(c.outcomes) o
    where not exists (select 1 from card_rewards r where r.card_id = c.id);
    alter table cards drop column outcomes;
  end if;
end $$;

create table if not exists card_draws (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references characters(id) on delete cascade,
  card_id uuid not null references cards(id) on delete cascade,
  status text not null default 'liberado' check (status in ('liberado','sorteado')),
  result jsonb,
  created_at timestamptz default now(),
  drawn_at timestamptz
);
alter table card_draws add column if not exists spins int not null default 1 check (spins between 1 and 10);

-- giros seguidos sem Lendário / sem Mítico, por ficha e carta
create table if not exists card_pity (
  character_id uuid not null references characters(id) on delete cascade,
  card_id uuid not null references cards(id) on delete cascade,
  pulls int not null default 0,
  pulls_mitico int not null default 0,
  primary key (character_id, card_id)
);

-- registro de cada giro (alimenta o grimório)
create table if not exists card_log (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references characters(id) on delete cascade,
  card_id uuid not null references cards(id) on delete cascade,
  card_name text,
  reward_name text,
  rarity text,
  kind text,
  created_at timestamptz default now()
);
create index if not exists card_log_char on card_log(character_id, card_id);

-- avisos do resultado (ficam numa variável da transação e saem no JSON do giro)
create or replace function sys_note(t text, nm text) returns void
language plpgsql as $$
begin
  perform set_config('app.draw_notes', (coalesce(nullif(current_setting('app.draw_notes', true), ''), '[]')::jsonb
          || jsonb_build_array(jsonb_build_object('type', t, 'name', nm)))::text, true);
end $$;

-- Buffs/debuffs de carta NÃO acumulam: para cada (carta, barra, sinal) só um valor conta.
-- Raridade maior substitui o anterior; igual ou menor é recusada.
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

-- Aplica UMA recompensa na ficha (item, estado, habilidade, evolução)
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

-- sorteio de UM giro. p_force: null | 'epico' (Épico ou melhor) | 'lendario'. A garantia (pity) tem prioridade.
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

-- O player sorteia pelo servidor (não dá para trapacear no navegador). Cada "liberação" do mestre tem 1 a 10 giros.
-- Com 10 giros, se nenhum deu Épico (ou melhor), o 10º é sorteado só entre Épico+.
create or replace function draw_card(p_draw uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d card_draws; ch characters; one jsonb; rewards jsonb := '[]'::jsonb; last_out jsonb; i int; got_epic boolean := false; res jsonb;
begin
  select * into d from card_draws where id = p_draw for update;
  if not found then raise exception 'Sorteio não encontrado'; end if;
  select * into ch from characters where id = d.character_id for update;
  if not (is_master() or (ch.owner_id = auth.uid() and not ch.is_npc)) then raise exception 'Sem permissão'; end if;
  if d.status <> 'liberado' then raise exception 'Esse sorteio já foi feito'; end if;
  for i in 1..d.spins loop
    one := sys_draw_one(d.character_id, d.card_id, case when d.spins = 10 and i = 10 and not got_epic then 'epico' else null end);
    if (one->'reward'->>'kind') <> 'nada' and (one->'reward'->>'rarity') = any(array['epico','lendario','mitico','secreto','divino']) then got_epic := true; end if;
    rewards := rewards || jsonb_build_array(one->'reward');
    last_out := one;
  end loop;
  res := jsonb_build_object('card', last_out->'card', 'pity', last_out->'pity', 'rewards', rewards);
  update card_draws set status = 'sorteado', result = res, drawn_at = now() where id = d.id;
  return res;
end $$;
grant execute on function draw_card(uuid) to authenticated;

-- chances por raridade (o player vê só raridade e %, nunca as recompensas; Secreto e Divino ficam ocultos = null)
create or replace function card_odds(p_card uuid, p_char uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare total numeric; res jsonb; ch characters; cd cards; v_pulls int := 0; v_pm int := 0;
begin
  select * into cd from cards where id = p_card;
  if not found then raise exception 'Carta indisponível'; end if;
  if not is_master() then
    select * into ch from characters where id = p_char;
    if not found or ch.owner_id is distinct from auth.uid() then raise exception 'Sem permissão'; end if;
    if not exists (select 1 from card_draws d where d.card_id = p_card and d.character_id = p_char) then raise exception 'Carta indisponível'; end if;
  end if;
  if p_char is not null then
    select coalesce(max(t.pulls), 0), coalesce(max(t.pulls_mitico), 0) into v_pulls, v_pm from card_pity t where t.character_id = p_char and t.card_id = p_card;
  end if;
  select coalesce(sum(weight), 0) into total from card_rewards where card_id = p_card and weight > 0;
  if total <= 0 then
    return jsonb_build_object('odds', '[]'::jsonb, 'pity', jsonb_build_object('pulls', v_pulls, 'limit', 0, 'pulls_mitico', v_pm, 'limit_mitico', 0));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('rarity', g.grp, 'chance', case when g.grp in ('secreto','divino') then null else round(g.w / total * 100, 2) end) order by g.ord), '[]'::jsonb) into res
  from (
    select case when kind = 'nada' then 'nada' else rarity end as grp,
           case when kind = 'nada' then 99
                else coalesce(array_position(array['comum','incomum','raro','epico','lendario','mitico','secreto','divino'], rarity), 1) end as ord,
           sum(weight) as w
    from card_rewards where card_id = p_card and weight > 0
    group by 1, 2
  ) g;
  if not cd.pity_visivel and not is_master() then
    return jsonb_build_object('odds', res, 'pity', jsonb_build_object('pulls', 0, 'limit', 0, 'pulls_mitico', 0, 'limit_mitico', 0));
  end if;
  return jsonb_build_object('odds', res, 'pity', jsonb_build_object('pulls', v_pulls,
    'limit', case when exists (select 1 from card_rewards where card_id = p_card and rarity = 'lendario' and weight > 0) then cd.pity_lendario else 0 end,
    'pulls_mitico', v_pm,
    'limit_mitico', case when exists (select 1 from card_rewards where card_id = p_card and rarity = 'mitico' and weight > 0) then cd.pity_mitico else 0 end));
end $$;
grant execute on function card_odds(uuid, uuid) to authenticated;

-- grimório: raridades já tiradas por carta (só das cartas que o mestre já liberou para a ficha)
create or replace function card_grimoire(p_char uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ch characters;
begin
  select * into ch from characters where id = p_char;
  if not found or not (is_master() or ch.owner_id = auth.uid()) then raise exception 'Sem permissão'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('card_id', c.id, 'number', c.position, 'name', c.name, 'image', c.image,
      'rarities', coalesce((select jsonb_object_agg(x.rarity, x.n) from (
          select l.rarity, count(*) as n from card_log l where l.character_id = p_char and l.card_id = c.id and l.kind <> 'nada' group by l.rarity) x), '{}'::jsonb),
      'draws', (select count(*) from card_log l where l.character_id = p_char and l.card_id = c.id)) order by c.position, c.created_at)
    from cards c where exists (select 1 from card_draws d where d.card_id = c.id and d.character_id = p_char)), '[]'::jsonb);
end $$;
grant execute on function card_grimoire(uuid) to authenticated;

-- ============ EVOLUÇÃO DE SKILLS (rank F → S) ============
-- Itens de evolução ficam em master_data.evolutions: [{id,name,description,from,to,qty}]
-- O player gasta um item numa skill de rank igual ao "from"; ela passa para o rank "to".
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

-- ============ PARTY ============
create table if not exists parties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid references profiles(id) on delete cascade,
  created_at timestamptz default now()
);

create table if not exists party_members (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references parties(id) on delete cascade,
  character_id uuid not null references characters(id) on delete cascade,
  character_name text default '',
  is_npc boolean default false,
  status text not null default 'pendente' check (status in ('pendente','aceito')),
  created_at timestamptz default now(),
  unique (party_id, character_id)
);

-- Fichas que podem ser convidadas: todos os players; NPCs só os compartilhados com você (mestre vê todos).
create or replace function list_invitable() returns table (id uuid, name text, is_npc boolean, owner_name text)
language sql stable security definer set search_path = public as $$
  select c.id, coalesce(nullif(c.data->>'name',''), 'Sem nome'), c.is_npc, coalesce(p.display_name, '')
  from characters c left join profiles p on p.id = c.owner_id
  where auth.uid() is not null and (
    (not c.is_npc)
    or is_master()
    or exists (select 1 from character_shares s where s.character_id = c.id and s.user_id = auth.uid())
  )
  order by c.is_npc, 2
$$;

create or replace function invite_to_party(p_party uuid, p_character uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare pt parties; ch characters; st text; mid uuid;
begin
  select * into pt from parties where id = p_party;
  if not found then raise exception 'Party não encontrada'; end if;
  if not (is_master() or pt.owner_id = auth.uid()) then raise exception 'Só quem criou a party convida'; end if;
  select * into ch from characters where id = p_character;
  if not found then raise exception 'Ficha não encontrada'; end if;
  if ch.is_npc then st := case when is_master() then 'aceito' else 'pendente' end;
  else st := case when ch.owner_id = auth.uid() then 'aceito' else 'pendente' end;
  end if;
  insert into party_members (party_id, character_id, character_name, is_npc, status)
  values (p_party, p_character, coalesce(nullif(ch.data->>'name',''), 'Sem nome'), ch.is_npc, st)
  on conflict (party_id, character_id) do nothing
  returning id into mid;
  return mid;
end $$;

-- Player aceita/recusa convite da própria ficha; NPC só o mestre decide.
create or replace function respond_invite(p_member uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare m party_members; ch characters;
begin
  select * into m from party_members where id = p_member;
  if not found then raise exception 'Convite não encontrado'; end if;
  select * into ch from characters where id = m.character_id;
  if ch.is_npc then
    if not is_master() then raise exception 'Só o mestre decide sobre NPCs'; end if;
  else
    if not (is_master() or ch.owner_id = auth.uid()) then raise exception 'Sem permissão'; end if;
  end if;
  if p_accept then update party_members set status = 'aceito' where id = p_member;
  else delete from party_members where id = p_member;
  end if;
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

-- ============ COMBATE (rastreador de iniciativa do mestre) ============
create table if not exists combat_state (
  owner_id uuid primary key references profiles(id) on delete cascade,
  round int not null default 1,
  turn int not null default 0,
  entries jsonb not null default '[]'::jsonb,   -- [{character_id, init}]
  updated_at timestamptz default now()
);
alter table combat_state enable row level security;
drop policy if exists combat_master on combat_state;
create policy combat_master on combat_state for all to authenticated
  using (is_master() and owner_id = auth.uid()) with check (is_master() and owner_id = auth.uid());

-- ============ LEITURA POR LINK (sem login) ============
create or replace function bar_pct(b jsonb) returns int
language sql immutable as $$
  select case when coalesce((b->>'max')::numeric, 0) > 0
    then greatest(0, least(100, round((b->>'cur')::numeric * 100 / (b->>'max')::numeric)))::int
    else 0 end
$$;

-- % da barra já considerando efeitos que alteram o máximo (mods: [{target, kind: pct|flat, value}])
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

revoke all on function bar_pct_eff(jsonb, text, uuid) from public, anon, authenticated;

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

grant execute on function get_character_by_token(text) to anon, authenticated;

-- ============ RLS ============
alter table profiles enable row level security;
alter table characters enable row level security;
alter table character_shares enable row level security;
alter table effects enable row level security;
alter table rolls enable row level security;
alter table cards enable row level security;
alter table card_draws enable row level security;
alter table card_rewards enable row level security;
alter table card_pity enable row level security;
alter table card_log enable row level security;
alter table parties enable row level security;
alter table party_members enable row level security;

drop policy if exists profiles_select on profiles;
create policy profiles_select on profiles for select to authenticated using (id = auth.uid() or is_master());
drop policy if exists profiles_update on profiles;
create policy profiles_update on profiles for update to authenticated
  using (id = auth.uid() or is_master()) with check (is_master() or role = 'player');

drop policy if exists characters_select on characters;
create policy characters_select on characters for select to authenticated using (owner_id = auth.uid() or can_see_character(id));
drop policy if exists characters_insert on characters;
create policy characters_insert on characters for insert to authenticated
  with check (is_master() or (owner_id = auth.uid() and not is_npc));
drop policy if exists characters_update on characters;
create policy characters_update on characters for update to authenticated
  using (is_master() or (owner_id = auth.uid() and not is_npc))
  with check (is_master() or (owner_id = auth.uid() and not is_npc));
drop policy if exists characters_delete on characters;
create policy characters_delete on characters for delete to authenticated
  using (is_master() or (owner_id = auth.uid() and not is_npc));

drop policy if exists shares_select on character_shares;
create policy shares_select on character_shares for select to authenticated using (is_master() or user_id = auth.uid());
drop policy if exists shares_write on character_shares;
create policy shares_write on character_shares for all to authenticated using (is_master()) with check (is_master());

drop policy if exists effects_select on effects;
create policy effects_select on effects for select to authenticated using (can_see_character(character_id));
drop policy if exists effects_write on effects;
create policy effects_write on effects for all to authenticated using (is_master()) with check (is_master());

drop policy if exists rolls_select on rolls;
create policy rolls_select on rolls for select to authenticated using (can_see_character(character_id));
drop policy if exists rolls_insert on rolls;
create policy rolls_insert on rolls for insert to authenticated
  with check (user_id = auth.uid() and can_see_character(character_id));
drop policy if exists rolls_delete on rolls;
create policy rolls_delete on rolls for delete to authenticated using (is_master());

drop policy if exists cards_select on cards;
create policy cards_select on cards for select to authenticated using (
  is_master() or exists (select 1 from card_draws d where d.card_id = cards.id and can_see_character(d.character_id)));
drop policy if exists cards_write on cards;
create policy cards_write on cards for all to authenticated using (is_master()) with check (is_master());

drop policy if exists rewards_master on card_rewards;
create policy rewards_master on card_rewards for all to authenticated using (is_master()) with check (is_master());
drop policy if exists pity_master on card_pity;
create policy pity_master on card_pity for select to authenticated using (is_master());
drop policy if exists log_select on card_log;
create policy log_select on card_log for select to authenticated using (can_see_character(character_id));

drop policy if exists draws_select on card_draws;
create policy draws_select on card_draws for select to authenticated using (can_see_character(character_id));
drop policy if exists draws_write on card_draws;
create policy draws_write on card_draws for all to authenticated using (is_master()) with check (is_master());

drop policy if exists parties_select on parties;
create policy parties_select on parties for select to authenticated using (true);
drop policy if exists parties_insert on parties;
create policy parties_insert on parties for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists parties_delete on parties;
create policy parties_delete on parties for delete to authenticated using (owner_id = auth.uid() or is_master());

drop policy if exists pm_select on party_members;
create policy pm_select on party_members for select to authenticated using (true);
drop policy if exists pm_delete on party_members;
create policy pm_delete on party_members for delete to authenticated using (
  is_master()
  or exists (select 1 from parties p where p.id = party_id and p.owner_id = auth.uid())
  or exists (select 1 from characters c where c.id = character_id and c.owner_id = auth.uid())
);

-- ============ STORAGE (fotos) ============
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do nothing;

drop policy if exists photos_read on storage.objects;
create policy photos_read on storage.objects for select using (bucket_id = 'photos');
drop policy if exists photos_insert on storage.objects;
create policy photos_insert on storage.objects for insert to authenticated with check (bucket_id = 'photos');
drop policy if exists photos_update on storage.objects;
create policy photos_update on storage.objects for update to authenticated using (bucket_id = 'photos');

-- ============ REALTIME ============
do $$
declare t text;
begin
  foreach t in array array['characters','effects','rolls','card_draws','card_log','party_members','parties'] loop
    begin
      execute format('alter publication supabase_realtime add table %I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ============ MOEDAS, LOJA E APOSTA EM CARTAS ============
-- Moedas ficam na ficha; só o mestre altera direto (o trigger bloqueia o resto). Compras e apostas passam por funções do servidor.
alter table characters add column if not exists coins bigint not null default 0;
alter table characters drop constraint if exists characters_coins_check;
alter table characters add constraint characters_coins_check check (coins >= 0);
-- moeda de evento (Moeda da Virada): saldo separado, não converte para Bronze
alter table characters add column if not exists event_coins bigint not null default 0;
alter table characters drop constraint if exists characters_event_coins_check;
alter table characters add constraint characters_event_coins_check check (event_coins >= 0);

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

-- em qual moeda o item é vendido: normal (Bronze, Ouro...) ou virada (moeda de evento)
alter table shop_items add column if not exists currency text not null default 'normal';
alter table shop_items drop constraint if exists shop_items_currency_check;
alter table shop_items add constraint shop_items_currency_check check (currency in ('normal', 'virada'));
alter table shop_purchases add column if not exists currency text not null default 'normal';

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

-- mestre: o mesmo para a moeda de evento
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

-- ============ CARTAS DE EXEMPLO (edite ou apague no painel do mestre) ============
do $$
declare c1 uuid; c2 uuid;
begin
  if not exists (select 1 from cards) then
    insert into cards (name, description, position) values ('O Louco', 'A sorte decide. Pode abençoar ou cobrar caro.', 1) returning id into c1;
    insert into card_rewards (card_id, kind, rarity, weight, name, description, payload) values
      (c1, 'nada', 'comum', 55, 'Nada acontece', '', '{}'),
      (c1, 'buff', 'incomum', 20, 'Bênção do Louco', 'Sorte extra até o fim da sessão.', '{"type":"buff","icon":"buff/sorte","duration":"1 sessão","mods":[{"target":"stamina","kind":"pct","value":10}]}'),
      (c1, 'buff', 'incomum', 12, 'Maré de Azar', 'Falhas críticas mais prováveis.', '{"type":"debuff","icon":"debuff/fraqueza","mods":[{"target":"vida","kind":"pct","value":-10}]}'),
      (c1, 'habilidade', 'epico', 4, 'Estilo do Louco', 'Luta de forma imprevisível.', '{"skill":"estilos","damage":"1d8","range":"Corpo a corpo","rank":"F"}'),
      (c1, 'evolucao', 'lendario', 1, 'Pergaminho de Evolução', 'Eleva uma skill de rank F para E.', '{"from":"F","to":"E"}');

    insert into cards (name, description, position) values ('A Sacerdotisa', 'Conhecimento arcano em troca de um risco.', 2) returning id into c2;
    insert into card_rewards (card_id, kind, rarity, weight, name, description, payload) values
      (c2, 'nada', 'comum', 40, 'Silêncio', '', '{}'),
      (c2, 'habilidade', 'raro', 20, 'Olho da Sacerdotisa', 'Revela uma verdade escondida.', '{"skill":"magias","cost":"20 Magicula","range":"Visão","rank":"F"}'),
      (c2, 'habilidade', 'epico', 6, 'Véu Sagrado', 'Reduz dano mental.', '{"skill":"passivas","rank":"F"}'),
      (c2, 'buff', 'incomum', 15, 'Sussurros', 'Sanidade instável.', '{"type":"debuff","icon":"debuff/paranoia","mods":[{"target":"sanidade","kind":"pct","value":-10}]}'),
      (c2, 'combo', 'lendario', 1, 'Dádiva da Sacerdotisa', 'Bênção, magia e evolução juntas.', '{"parts":[{"kind":"buff","name":"Graça Divina","payload":{"type":"buff","icon":"buff/buff-saude","mods":[{"target":"vida","kind":"pct","value":15}]}},{"kind":"evolucao","name":"Pergaminho de Evolução","payload":{"from":"E","to":"D"}}]}');
  end if;
end $$;

-- ---------- Comandos do mestre (também em migracao-mestre.sql) ----------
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

-- ---------- Mapa: marcadores (também em migracao-mapa.sql) ----------
create table if not exists map_markers (
  id uuid primary key default gen_random_uuid(),
  world text not null,
  x numeric not null check (x >= 0 and x <= 100),
  y numeric not null check (y >= 0 and y <= 100),
  kind text not null default 'nota',
  label text not null default '',
  note text not null default '',
  character_id uuid references characters(id) on delete cascade,
  photo_url text,
  visible boolean not null default true,   -- false = só o mestre vê
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists map_markers_world on map_markers(world);
-- um ícone por personagem. Precisa ser uma restrição única comum (índice parcial não serve para o "upsert" do Supabase).
-- Vários marcadores sem personagem continuam permitidos (no Postgres, valores nulos não se repetem entre si).
drop index if exists map_markers_one_per_char;
do $$ begin
  alter table map_markers add constraint map_markers_character_key unique (character_id);
exception when duplicate_table or duplicate_object then null; end $$;

alter table map_markers enable row level security;
drop policy if exists map_markers_read on map_markers;
create policy map_markers_read on map_markers for select to authenticated using (visible or is_master());
drop policy if exists map_markers_master on map_markers;
create policy map_markers_master on map_markers for all to authenticated using (is_master()) with check (is_master());
grant select, insert, update, delete on map_markers to authenticated;

do $$ begin
  alter publication supabase_realtime add table map_markers;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ---------- Atlas: campanha e segredos (também em migracao-campanha.sql) ----------
create table if not exists atlas_campaign (
  id int primary key default 1 check (id = 1),
  day int not null default 1 check (day between 1 and 99999),
  time text not null default '08:00' check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  sky text not null default 'Limpo',
  fog boolean not null default false,          -- neblina de guerra ligada
  seen text[] not null default '{}',           -- estações descobertas (ids do atlas)
  guests jsonb not null default '["Guy Crimson","Milim Nava","Ramiris","Dagruel","Dino","Leon Cromwell","Rimuru Tempest","Luminous Valentine","","","",""]',
  updated_at timestamptz not null default now()
);
insert into atlas_campaign (id) values (1) on conflict (id) do nothing;
alter table atlas_campaign enable row level security;
drop policy if exists atlas_campaign_read on atlas_campaign;
create policy atlas_campaign_read on atlas_campaign for select to authenticated using (true);
drop policy if exists atlas_campaign_master on atlas_campaign;
create policy atlas_campaign_master on atlas_campaign for update to authenticated using (is_master()) with check (is_master());
grant select, update on atlas_campaign to authenticated;

-- segredos: só o mestre lê e escreve (o conteúdo vem do arquivo segredos-mestre.sql, que fica fora do GitHub)
create table if not exists atlas_secrets (
  node_id text primary key,
  title text not null default '',
  body text not null default ''
);
alter table atlas_secrets enable row level security;
drop policy if exists atlas_secrets_master on atlas_secrets;
create policy atlas_secrets_master on atlas_secrets for all to authenticated using (is_master()) with check (is_master());
grant select, insert, update, delete on atlas_secrets to authenticated;

do $$ begin
  alter publication supabase_realtime add table atlas_campaign;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ---------- Party: status dos NPCs (também em migracao-party.sql) ----------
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

-- ============================================================
-- Fotos (Storage): cada um só envia/troca arquivos na pasta das PRÓPRIAS fichas.
-- Antes, qualquer conta logada podia substituir a foto de qualquer outra ficha.
--   • pasta "<id da ficha>/..."  → dono da ficha ou mestre
--   • pasta "cards/..."          → só o mestre (imagens das cartas)
-- Todos continuam podendo VER as fotos (o bucket é público). Pode rodar mais de uma vez.
-- ============================================================
create or replace function can_write_photo(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    is_master()
    or exists (
      select 1 from characters c
      where c.id::text = split_part(p_name, '/', 1) and c.owner_id = auth.uid()
    )
  )
$$;
revoke all on function can_write_photo(text) from public, anon;
grant execute on function can_write_photo(text) to authenticated;

drop policy if exists photos_insert on storage.objects;
create policy photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and can_write_photo(name));
drop policy if exists photos_update on storage.objects;
create policy photos_update on storage.objects for update to authenticated
  using (bucket_id = 'photos' and can_write_photo(name))
  with check (bucket_id = 'photos' and can_write_photo(name));

-- ============================================================
-- Dados rolados NO SERVIDOR.
-- Antes o navegador sorteava e mandava o resultado pronto, então dava para gravar
-- um "20 natural" falso no histórico. Agora o sorteio é feito aqui, com as mesmas
-- regras do site: 1d20+Força+2, 2d6+1d4, 2d20kh1 (vantagem), 2d20kl1 (desvantagem).
-- O substatus usa o valor da ficha + bônus dos estados (efeitos) do personagem.
-- Pode rodar mais de uma vez.
-- ============================================================
create or replace function roll_dice(p_char uuid, p_expr text, p_label text default '')
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  s text := regexp_replace(coalesce(p_expr, ''), '\s+', '', 'g');
  m text[]; d text[];
  consumed int := 0;
  sign int; raw text; key text;
  cnt int; sides int; kmode text; kn int;
  rolls int[]; kept int[];
  sub bigint; total bigint := 0;
  crit text := null; crit_set boolean := false;
  parts jsonb := '[]'::jsonb;
  txt text := ''; pub text := ''; piece text; ppub text;
  i int := 0; v numeric;
  ch characters;
  labels jsonb := '{"forca":"Força","defesa":"Defesa","velocidade":"Velocidade","inteligencia":"Inteligência","sabedoria":"Sabedoria","pontaria":"Pontaria","furtividade":"Furtividade","concentracao":"Concentração"}';
  res jsonb;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para rolar'; end if;
  if not can_see_character(p_char) then raise exception 'Você não pode rolar por esta ficha'; end if;
  select * into ch from characters where id = p_char;
  if s = '' then raise exception 'Digite uma expressão, ex.: 1d20+Força'; end if;
  if length(s) > 200 then raise exception 'Expressão longa demais'; end if;

  for m in select regexp_matches(s, '([+-]?)([^+-]+)', 'g') loop
    consumed := consumed + length(m[1]) + length(m[2]);
    i := i + 1;
    if i > 30 then raise exception 'Termos demais na expressão'; end if;
    sign := case when m[1] = '-' then -1 else 1 end;
    raw := m[2];
    d := regexp_match(raw, '^(\d*)[dD](\d+)(?:([kK][hHlL])(\d*))?$');
    if d is not null then
      cnt := case when d[1] = '' then 1 else d[1]::int end;
      sides := d[2]::int;
      if cnt < 1 or cnt > 100 then raise exception 'Use de 1 a 100 dados'; end if;
      if sides < 2 or sides > 1000 then raise exception 'Os dados vão de d2 a d1000'; end if;
      select array_agg(1 + floor(random() * sides)::int) into rolls from generate_series(1, cnt);
      kept := rolls;
      if d[3] is not null then
        kmode := lower(d[3]);
        kn := case when coalesce(d[4], '') = '' then 1 else d[4]::int end;
        if kn < 1 or kn > cnt then raise exception 'Quantidade mantida inválida (kh/kl)'; end if;
        if kmode = 'kh' then select array_agg(x order by x desc) into kept from (select unnest(rolls) x) t;
        else select array_agg(x order by x) into kept from (select unnest(rolls) x) t; end if;
        kept := kept[1:kn];
      end if;
      select coalesce(sum(x), 0) into sub from unnest(kept) x;
      total := total + sign * sub;
      if not crit_set and sides = 20 and array_length(kept, 1) = 1 and sign = 1 then
        crit_set := true;
        crit := case when kept[1] = 20 then 'crit' when kept[1] = 1 then 'fail' else null end;
      end if;
      piece := lower(raw) || ' [' || array_to_string(rolls, ', ')
               || case when array_length(kept, 1) <> array_length(rolls, 1) then ' → ' || array_to_string(kept, ', ') else '' end || ']';
      ppub := piece;
      parts := parts || jsonb_build_object('label', lower(raw), 'sign', sign, 'rolls', to_jsonb(rolls), 'kept', to_jsonb(kept), 'subtotal', sub, 'kind', 'dice');
    elsif raw ~ '^\d+$' then
      if length(raw) > 12 then raise exception 'Número grande demais'; end if;
      sub := raw::bigint;
      total := total + sign * sub;
      piece := raw; ppub := raw;
      parts := parts || jsonb_build_object('label', raw, 'sign', sign, 'rolls', '[]'::jsonb, 'kept', '[]'::jsonb, 'subtotal', sub, 'kind', 'num');
    else
      key := translate(lower(raw), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc');
      if not (labels ? key) then raise exception 'Não entendi "%"', raw; end if;
      v := coalesce(case when jsonb_typeof(ch.data->'attrs'->key) = 'number' then (ch.data->'attrs'->>key)::numeric
                         when (ch.data->'attrs'->>key) ~ '^-?\d+(\.\d+)?$' then (ch.data->'attrs'->>key)::numeric end, 0)
         + coalesce((select sum(case when (mm->>'value') ~ '^-?\d+(\.\d+)?$' then (mm->>'value')::numeric else 0 end)
                     from effects e, jsonb_array_elements(case when jsonb_typeof(e.mods) = 'array' then e.mods else '[]'::jsonb end) mm
                     where e.character_id = p_char and mm->>'target' = key), 0);
      sub := round(v)::bigint;
      total := total + sign * sub;
      piece := (labels->>key) || ' (' || sub || ')'; ppub := labels->>key;
      parts := parts || jsonb_build_object('label', labels->>key, 'sign', sign, 'rolls', '[]'::jsonb, 'kept', '[]'::jsonb, 'subtotal', sub, 'kind', 'attr');
    end if;
    txt := txt || case when i = 1 then case when sign < 0 then '- ' else '' end else case when sign < 0 then ' - ' else ' + ' end end || piece;
    pub := pub || case when i = 1 then case when sign < 0 then '- ' else '' end else case when sign < 0 then ' - ' else ' + ' end end || ppub;
  end loop;
  if consumed <> length(s) or i = 0 then raise exception 'Expressão inválida'; end if;
  if abs(total) > 2000000000 then raise exception 'Resultado grande demais'; end if;
  txt := txt || ' = ' || total; pub := pub || ' = ' || total;

  insert into rolls (character_id, user_id, label, expr, total, detail)
  values (p_char, auth.uid(), left(coalesce(p_label, ''), 120), left(trim(p_expr), 200), total,
          jsonb_build_object('parts', parts, 'crit', crit, 'text', txt, 'text_public', pub, 'server', true));
  res := jsonb_build_object('expression', trim(p_expr), 'total', total, 'parts', parts, 'crit', crit, 'text', txt, 'label', coalesce(p_label, ''));
  return res;
end $$;
revoke all on function roll_dice(uuid, text, text) from public, anon;
grant execute on function roll_dice(uuid, text, text) to authenticated;

-- ninguém grava rolagem "pronta" direto na tabela: só pela função acima
drop policy if exists rolls_insert on rolls;
create policy rolls_insert on rolls for insert to authenticated with check (false);

-- ---------- registro de erros do site (só o mestre vê) ----------
create table if not exists client_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null default 'script',
  message text not null,
  stack text not null default '',
  page text not null default '',
  version text not null default '',
  device text not null default '',
  times int not null default 1,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index if not exists client_errors_last on client_errors (last_at desc);
create index if not exists client_errors_user on client_errors (user_id, last_at desc);
alter table client_errors enable row level security;

-- só o mestre lê e apaga; ninguém grava direto na tabela
drop policy if exists client_errors_select on client_errors;
create policy client_errors_select on client_errors for select to authenticated using (is_master());
drop policy if exists client_errors_delete on client_errors;
create policy client_errors_delete on client_errors for delete to authenticated using (is_master());

-- O site chama esta função quando algo quebra. Erro repetido só soma no contador.
create or replace function log_client_error(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  msg text := left(btrim(coalesce(p->>'message', '')), 500);
  pg text := left(coalesce(p->>'page', ''), 120);
begin
  if uid is null or msg = '' or not exists (select 1 from profiles where id = uid) then return; end if;

  update client_errors
     set times = times + 1, last_at = now(), version = left(coalesce(p->>'version', ''), 20)
   where id = (select id from client_errors
                where user_id = uid and message = msg and page = pg and last_at > now() - interval '1 day'
                order by last_at desc limit 1);
  if found then return; end if;

  -- limite por pessoa, para um erro em laço não encher o banco
  if (select count(*) from client_errors where user_id = uid and created_at > now() - interval '1 hour') >= 20 then return; end if;
  delete from client_errors where last_at < now() - interval '30 days';

  insert into client_errors (user_id, kind, message, stack, page, version, device)
  values (uid, case when p->>'kind' in ('tela', 'script', 'abrir') then p->>'kind' else 'script' end,
          msg, left(coalesce(p->>'stack', ''), 3000), pg,
          left(coalesce(p->>'version', ''), 20), left(coalesce(p->>'device', ''), 60));
end $$;
revoke all on function log_client_error(jsonb) from public, anon;
grant execute on function log_client_error(jsonb) to authenticated;

-- ============ ARMA VIVA ============
-- Arma que cresce com a ficha. É ligada ao player (living_weapons.owner_id): toda ficha dele tem a mesma arma, com a força
-- calculada pela própria ficha. O gatilho refaz o texto a cada mudança de level, Vida, Magículas, Inteligência ou Mental.
-- Ficha nova do player já nasce com ela. O player não consegue tirar nem mudar a força; o mestre pode tirar de uma ficha.
-- Item: id = living_weapons.id. O mestre muda nome, foto e o texto de cima; de "FORÇA AGORA" para baixo é do banco.
create table if not exists living_weapons (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references profiles(id) on delete cascade,
  name text not null,
  descr text not null default '',
  img text not null default '',
  img_shape text not null default 'retrato'
);
alter table living_weapons enable row level security;
drop policy if exists living_weapons_master on living_weapons;
create policy living_weapons_master on living_weapons for all to authenticated using (is_master()) with check (is_master());

create or replace function characters_living_weapon() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  w living_weapons;
  priv boolean := coalesce(current_setting('app.bypass', true), '') = '1' or is_master();
  num constant text := '^\d{1,12}(\.\d+)?$';
  itens jsonb; tinha boolean := false; tem boolean;
  lv numeric; vida numeric; mag numeric; mente numeric; dado bigint; soma bigint; txt text;
begin
  if new.is_npc or new.owner_id is null or jsonb_typeof(new.data) is distinct from 'object' then return new; end if;
  select * into w from living_weapons where owner_id = new.owner_id;
  if not found then return new; end if;

  itens := case when jsonb_typeof(new.data->'items') = 'array' then new.data->'items' else '[]' end;
  tem := itens @> jsonb_build_array(jsonb_build_object('id', w.id));
  if tg_op = 'UPDATE' and jsonb_typeof(old.data->'items') = 'array' then
    tinha := old.data->'items' @> jsonb_build_array(jsonb_build_object('id', w.id));
  end if;
  if not tem then
    -- entra em ficha nova, em ficha que passou para o player e quando o próprio player tira
    if not (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id or (tinha and not priv)) then return new; end if;
    itens := jsonb_build_array(jsonb_build_object('id', w.id)) || itens;
  end if;

  lv := case when new.master_data->>'level' ~ num then (new.master_data->>'level')::numeric else 1 end;
  vida := case when new.bars#>>'{vida,max}' ~ num then (new.bars#>>'{vida,max}')::numeric else 0 end;
  mag := case when new.bars#>>'{stamina,max}' ~ num then (new.bars#>>'{stamina,max}')::numeric else 0 end;
  mente := case when new.data#>>'{attrs,inteligencia}' ~ num then (new.data#>>'{attrs,inteligencia}')::numeric else 0 end
         + case when new.data#>>'{totals,mental}' ~ num then (new.data#>>'{totals,mental}')::numeric else 0 end;
  dado := greatest(1, floor(lv)) * 300;
  soma := floor((floor(vida) + floor(mag / 50) + floor(mente) * 5) / 100) * 100;

  txt := replace(E'FORÇA AGORA • nível ' || floor(lv)
    || E'\nGolpe • 1d' || dado || '+' || soma || ' • média ' || to_char(soma + dado / 2, 'FM999,999,999,999,990')
    || E'\n\nDE ONDE VEM\n• Nível: o dado é o nível ×300.'
    || E'\n• Vida máxima: +1 por ponto (+' || to_char(floor(vida), 'FM999,999,999,999,990') || ').'
    || E'\n• Magículas máximas: +1 a cada 50 (+' || to_char(floor(mag / 50), 'FM999,999,999,999,990') || ').'
    || E'\n• Inteligência e Mental: +5 por ponto (+' || to_char(floor(mente) * 5, 'FM999,999,999,999,990') || ').'
    || E'\n• A soma do bônus é arredondada para baixo em centenas.'
    || E'\n• Sobe e desce sozinho com a ficha.', ',', '.');

  new.data := jsonb_set(new.data, '{items}', (select jsonb_agg(case when i->>'id' = w.id::text then
      jsonb_build_object('qty', 1, 'img', w.img, 'img_shape', w.img_shape) || i || jsonb_build_object(
        'name', coalesce(nullif(btrim(i->>'name'), ''), w.name),
        'desc', coalesce(nullif(btrim(regexp_replace(coalesce(i->>'desc', ''), 'FORÇA AGORA.*$', ''), E' \n\r'), ''), w.descr) || E'\n\n' || txt)
      else i end order by o) from jsonb_array_elements(itens) with ordinality x(i, o)));
  return new;
end $$;

-- roda por último, com os status dos elementos e das Magículas já somados (ordem alfabética)
drop trigger if exists trg_characters_weapon on characters;
create trigger trg_characters_weapon before insert or update on characters
  for each row execute function characters_living_weapon();
