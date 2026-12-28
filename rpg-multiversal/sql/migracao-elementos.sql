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
