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
