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
