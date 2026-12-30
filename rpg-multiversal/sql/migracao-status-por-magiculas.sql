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
