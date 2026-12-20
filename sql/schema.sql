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
  end if;
  return new;
end $$;

drop trigger if exists trg_characters_before_insert on characters;
create trigger trg_characters_before_insert before insert on characters
  for each row execute function characters_before_insert();

-- Regras de permissão por campo (quem não é mestre):
--  * não mexe em master_data (Level, Benção, Maldição, Elementos, Contratos), nem nas barras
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
  if not privileged then
    if new.master_data is distinct from old.master_data
       or new.bars is distinct from old.bars
       or new.is_npc is distinct from old.is_npc
       or new.owner_id is distinct from old.owner_id
       or new.share_token is distinct from old.share_token then
      raise exception 'Campo reservado ao mestre';
    end if;
    if coalesce(new.skills->'estilos', '[]'::jsonb) is distinct from coalesce(old.skills->'estilos', '[]'::jsonb) then
      raise exception 'Estilos de luta são reservados ao mestre';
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
    end loop;
  end if;
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_characters_before_update on characters;
create trigger trg_characters_before_update before update on characters
  for each row execute function characters_before_update();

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

-- ============ CARTAS ============
create table if not exists cards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text default '',
  position int default 0,
  -- cada resultado: {label,type,weight,name,description,cost,damage,range}
  -- type: nada | buff | debuff | magia | passiva | estilo
  outcomes jsonb not null default '[]'::jsonb,
  created_at timestamptz default now()
);

create table if not exists card_draws (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references characters(id) on delete cascade,
  card_id uuid not null references cards(id) on delete cascade,
  status text not null default 'liberado' check (status in ('liberado','sorteado')),
  result jsonb,
  created_at timestamptz default now(),
  drawn_at timestamptz
);

-- O player sorteia pelo servidor (não dá para trapacear no navegador).
create or replace function draw_card(p_draw uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d card_draws;
  c cards;
  ch characters;
  o jsonb;
  total numeric := 0;
  r numeric;
  acc numeric := 0;
  picked jsonb := null;
  sk jsonb;
  skey text;
begin
  select * into d from card_draws where id = p_draw for update;
  if not found then raise exception 'Sorteio não encontrado'; end if;
  select * into ch from characters where id = d.character_id;
  if not (is_master() or ch.owner_id = auth.uid()) then raise exception 'Sem permissão'; end if;
  if d.status <> 'liberado' then raise exception 'Esse sorteio já foi feito'; end if;
  select * into c from cards where id = d.card_id;

  for o in select value from jsonb_array_elements(c.outcomes) loop
    total := total + greatest(coalesce((o->>'weight')::numeric, 1), 0);
  end loop;

  if total <= 0 then
    picked := '{"type":"nada","label":"Nada aconteceu"}'::jsonb;
  else
    r := random() * total;
    for o in select value from jsonb_array_elements(c.outcomes) loop
      acc := acc + greatest(coalesce((o->>'weight')::numeric, 1), 0);
      if picked is null and r <= acc then picked := o; end if;
    end loop;
    if picked is null then picked := '{"type":"nada","label":"Nada aconteceu"}'::jsonb; end if;
  end if;

  perform set_config('app.bypass', '1', true);

  if picked->>'type' in ('buff','debuff') then
    insert into effects (character_id, kind, icon, name, description)
    values (ch.id, picked->>'type', coalesce(picked->>'icon',''), coalesce(nullif(picked->>'name',''), picked->>'label', 'Efeito'), coalesce(picked->>'description',''));
  elsif picked->>'type' in ('magia','passiva','estilo') then
    skey := case picked->>'type' when 'magia' then 'magias' when 'passiva' then 'passivas' else 'estilos' end;
    sk := jsonb_build_object(
      'id', gen_random_uuid()::text,
      'name', coalesce(nullif(picked->>'name',''), picked->>'label', 'Skill'),
      'description', coalesce(picked->>'description',''),
      'cost', coalesce(picked->>'cost',''),
      'damage', coalesce(picked->>'damage',''),
      'range', coalesce(picked->>'range',''),
      'source', 'carta'
    );
    update characters
       set skills = jsonb_set(skills, array[skey], coalesce(skills->skey, '[]'::jsonb) || sk)
     where id = ch.id;
  end if;

  update card_draws set status = 'sorteado', result = picked, drawn_at = now() where id = d.id;
  return picked;
end $$;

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
  mx := greatest(1, round(coalesce((b->>'max')::numeric, 1) * (1 + p / 100) + f));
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
      'stamina', bar_pct_eff(c.bars->'stamina', 'stamina', c.id)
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
alter table parties enable row level security;
alter table party_members enable row level security;

drop policy if exists profiles_select on profiles;
create policy profiles_select on profiles for select to authenticated using (id = auth.uid() or is_master());
drop policy if exists profiles_update on profiles;
create policy profiles_update on profiles for update to authenticated
  using (id = auth.uid() or is_master()) with check (is_master() or role = 'player');

drop policy if exists characters_select on characters;
create policy characters_select on characters for select to authenticated using (can_see_character(id));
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
create policy cards_select on cards for select to authenticated using (true);
drop policy if exists cards_write on cards;
create policy cards_write on cards for all to authenticated using (is_master()) with check (is_master());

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
  foreach t in array array['characters','effects','rolls','card_draws','party_members','parties'] loop
    begin
      execute format('alter publication supabase_realtime add table %I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ============ CARTAS DE EXEMPLO (edite ou apague no painel do mestre) ============
insert into cards (name, description, position, outcomes)
select 'O Louco', 'A sorte decide. Pode abençoar ou cobrar caro.', 1,
  '[
    {"label":"Nada acontece","type":"nada","weight":3},
    {"label":"Bênção do acaso","type":"buff","weight":3,"icon":"buff/sorte","name":"Bênção do Louco","description":"Sorte extra até o fim da sessão."},
    {"label":"Azar","type":"debuff","weight":2,"icon":"debuff/fraqueza","name":"Maré de Azar","description":"Falhas críticas mais prováveis."},
    {"label":"Golpe improvisado","type":"estilo","weight":1,"name":"Estilo do Louco","description":"Luta de forma imprevisível.","damage":"1d8","range":"Corpo a corpo"}
  ]'::jsonb
where not exists (select 1 from cards);

insert into cards (name, description, position, outcomes)
select 'A Sacerdotisa', 'Conhecimento arcano em troca de um risco.', 2,
  '[
    {"label":"Silêncio","type":"nada","weight":2},
    {"label":"Visão","type":"magia","weight":2,"name":"Olho da Sacerdotisa","description":"Revela uma verdade escondida.","cost":"20 Stamina","range":"Visão"},
    {"label":"Proteção","type":"passiva","weight":2,"name":"Véu Sagrado","description":"Reduz dano mental."},
    {"label":"Sussurros","type":"debuff","weight":1,"icon":"debuff/paranoia","name":"Sussurros","description":"Sanidade instável."}
  ]'::jsonb
where (select count(*) from cards) = 1;
