#!/usr/bin/env python3
"""Confere se o banco no ar tem tudo o que o sql/schema.sql pede. Só lê; não altera nada.

1. python3 conferir-banco.py --consulta        mostra o SELECT para rodar no Supabase
2. python3 conferir-banco.py resultado.json    compara o resultado (pode ser o arquivo como veio, com texto em volta)

Sai com código 0 se estiver tudo igual e 1 se faltar ou diferir algo.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

SCHEMA = Path(__file__).resolve().parent.parent / 'sql' / 'schema.sql'

CONSULTA = r"""select json_build_object(
 'funcoes', (select json_object_agg(p.proname, md5(btrim(regexp_replace(p.prosrc, '\s+', ' ', 'g'))))
               from pg_proc p where p.pronamespace = 'public'::regnamespace
                and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
 'colunas', (select json_agg(table_name || '.' || column_name) from information_schema.columns where table_schema = 'public'),
 'regras', (select json_agg(tablename || '.' || policyname) from pg_policies where schemaname in ('public', 'storage')),
 'sem_rls', (select coalesce(json_agg(relname), '[]') from pg_class
              where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity)
) as conferencia"""


def esperado():
    sql = SCHEMA.read_text(encoding='utf-8')
    funcoes = {}
    for m in re.finditer(r'create or replace function (\w+)\s*\(.*?as \$\$(.*?)\$\$', sql, re.S | re.I):
        corpo = re.sub(r'\s+', ' ', m.group(2)).strip(' ')
        funcoes[m.group(1)] = hashlib.md5(corpo.encode()).hexdigest()  # a última definição é a que vale
    colunas = set()
    for m in re.finditer(r'^create table if not exists (\w+) \((.*?)^\);', sql, re.S | re.M | re.I):
        for linha in m.group(2).splitlines():
            c = re.match(r'  (\w+)\s+\w', linha)
            if c and c.group(1).lower() not in ('primary', 'unique', 'check', 'foreign', 'constraint', 'references'):
                colunas.add(f'{m.group(1)}.{c.group(1)}')
    colunas |= {f'{t}.{c}' for t, c in re.findall(r'^alter table (\w+) add column if not exists (\w+)', sql, re.M | re.I)}
    regras = {f'{t}.{p}' for p, t in re.findall(r'^create policy (\w+) on (?:storage\.)?(\w+)', sql, re.M | re.I)}
    return funcoes, colunas, regras


def ler(caminho):
    texto = Path(caminho).read_text(encoding='utf-8')
    try:
        fora = json.loads(texto)
        if isinstance(fora, dict) and isinstance(fora.get('result'), str):
            texto = fora['result']
    except ValueError:
        pass
    inicio = texto.find('{', max(0, texto.find('"conferencia"')))
    if inicio < 0 or '"funcoes"' not in texto:
        sys.exit('Não achei o resultado da consulta nesse arquivo.')
    return json.JSONDecoder().raw_decode(texto[inicio:])[0]


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    if sys.argv[1] == '--consulta':
        print(CONSULTA)
        return
    funcoes, colunas, regras = esperado()
    ar = ler(sys.argv[1])
    problemas = []
    for nome, md5 in sorted(funcoes.items()):
        if nome not in ar['funcoes']:
            problemas.append(f'FALTA a função {nome}')
        elif ar['funcoes'][nome] != md5:
            problemas.append(f'DESATUALIZADA a função {nome}')
    problemas += [f'FALTA a coluna {c}' for c in sorted(colunas - set(ar['colunas']))]
    problemas += [f'FALTA a regra de acesso {r}' for r in sorted(regras - set(ar['regras']))]
    problemas += [f'SEM PROTEÇÃO (RLS desligado) a tabela {t}' for t in ar['sem_rls']]
    print(f'Conferi {len(funcoes)} funções, {len(colunas)} colunas e {len(regras)} regras.')
    print('\n'.join(problemas) if problemas else 'Tudo igual ao schema.sql.')
    sys.exit(1 if problemas else 0)


main()
