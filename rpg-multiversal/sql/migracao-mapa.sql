-- ============================================================
-- Mapa: marcadores colocados pelo mestre (ícones dos players, tesouros, cavernas...).
-- Pode rodar mais de uma vez.
-- ============================================================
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
-- a regra nova (de migracao-mapa-party.sql) usa can_see_map_char: se ela já existe, não volta para a antiga
do $$ begin
  if to_regprocedure('public.can_see_map_char(uuid)') is null then
    drop policy if exists map_markers_read on map_markers;
    create policy map_markers_read on map_markers for select to authenticated using (visible or is_master());
  end if;
end $$;
drop policy if exists map_markers_master on map_markers;
create policy map_markers_master on map_markers for all to authenticated using (is_master()) with check (is_master());
grant select, insert, update, delete on map_markers to authenticated;

do $$ begin
  alter publication supabase_realtime add table map_markers;
exception when duplicate_object then null; when undefined_object then null; end $$;
