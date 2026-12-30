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
    || E'\nVida dela na forma humana • ' || to_char(floor(lv) * 1000 + floor(vida) + floor(mag / 10), 'FM999,999,999,999,990')
    || E'\n\nDE ONDE VEM\n• Nível: o dado é o nível ×300.'
    || E'\n• Vida máxima: +1 por ponto (+' || to_char(floor(vida), 'FM999,999,999,999,990') || ').'
    || E'\n• Magículas máximas: +1 a cada 50 (+' || to_char(floor(mag / 50), 'FM999,999,999,999,990') || ').'
    || E'\n• Inteligência e Mental: +5 por ponto (+' || to_char(floor(mente) * 5, 'FM999,999,999,999,990') || ').'
    || E'\n• A soma do bônus é arredondada para baixo em centenas.'
    || E'\n• Vida dela: nível ×1.000 + a Vida máxima + um décimo das Magículas máximas.'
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
