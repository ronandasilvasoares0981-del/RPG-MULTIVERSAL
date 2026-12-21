-- ============================================================
-- Atlas: estado da campanha (dia, hora, clima, neblina, locais descobertos, assentos de Walpurgis)
-- e segredos do mestre. Pode rodar mais de uma vez.
-- ============================================================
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
