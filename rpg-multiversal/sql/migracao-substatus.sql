-- Substatus só o mestre altera.
-- Rode UMA vez no SQL Editor do Supabase (banco que já existe). Quem cria o banco do zero usa só o schema.sql.
-- Não apaga nem altera dados: só troca a função do trigger de characters.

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
