# RPG Multiversal

App web de fichas de RPG medieval (React 18 + Vite, Supabase, Vercel, PWA instalável), com painel do mestre, efeitos, cartas de sorteio, party, dados e cartão exportável.

## 1. Banco de dados (Supabase)

1. Crie um projeto em supabase.com.
2. Abra **SQL Editor**, cole todo o `sql/schema.sql` e rode. Ele cria tabelas, permissões (RLS), triggers, o bucket de fotos e duas cartas de exemplo.
3. Em **Authentication → Providers → Email**, se quiser entrar sem confirmar e-mail, desligue "Confirm email".
4. Em **Project Settings → API**, copie a **Project URL** e a chave **anon public**.

> **O primeiro usuário que criar conta vira o mestre automaticamente.** Faça seu cadastro primeiro. Para adicionar outros mestres, edite os e-mails em `sql/mestres.sql` e rode no SQL Editor (ou use o painel do mestre → Contas).

## 2. Rodar local

```bash
cp .env.example .env     # preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
npm install
npm run dev
```

## 3. Publicar no Vercel

1. Suba a pasta para o GitHub e importe no Vercel (framework: Vite).
2. Em **Environment Variables** adicione `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
3. Deploy. No celular, use "Instalar app" / "Adicionar à tela inicial".

## Como funciona

**Ficha (abas):** Ficha · Sistema · Skills · Itens · Dados · Cartão.

**Só o mestre edita** (o player vê em modo leitura, com 🔒): Level, Level da Classe, Benção, Maldição, Elementos, Contratos, Estilos de luta, barras de Vida/Sanidade/Magicula e efeitos.

**Magias e passivas:** o player adiciona; depois de colocadas, só o mestre edita ou remove. Essas regras são aplicadas no banco (trigger), então não dá para burlar pelo navegador.

**Sistema (vida igual ao RPG de espaço):** Vida, Sanidade e Magicula têm orbe que muda por faixa (100, 90, 75, 50, 25, 10, 5, 1 e 0%) e estados especiais por debuff (Veneno, Queimadura, Terror, Sono…). O player vê só a porcentagem; o mestre vê o valor real, usa os botões −10/−5/−1/+1/+5/+10 e pode passar de 0 para negativo. Buffs e debuffs só o mestre adiciona, com ícone, duração e "barras afetadas" (muda o máximo em % ou pontos). Desespero, Terror ou Pavor escondem a % das barras do player.

**Skills:** Cartas, Magias, Passivas e Estilos de luta. Cada magia/estilo tem custo de Magicula, dano e alcance (campos de texto, sem desconto automático).

**Cartas de aposta:** o mestre cria as cartas (Painel do Mestre → Cartas) e define as possibilidades com pesos: nada, buff, debuff, ganhar magia, passiva ou estilo de luta. O mestre libera um sorteio na ficha (Skills → Cartas) e o player clica em Sortear. O sorteio roda no servidor e aplica o resultado sozinho.

**Mestre:** todas as fichas, histórico de dados ao vivo, criação de NPCs, compartilhar NPC com um ou vários players, gerenciar cartas e contas.

**Party:** crie uma party e convide fichas. Player aceita o convite da própria ficha; NPC só entra se o mestre aceitar.

**Extras:** salvamento automático com bloqueio otimista, tempo real, link de leitura sem login, cartão PNG/PDF, modo offline só leitura.

## Estrutura

- `sql/schema.sql` — banco, permissões e funções
- `src/Sheet.jsx` e `src/tabs/*` — a ficha
- `src/MasterPanel.jsx`, `src/Party.jsx`, `src/ReadOnly.jsx`
- `public/bg.jpg` — imagem de fundo


## Novidades (portadas do RPG de espaço)

- **Menu lateral (☰)** na ficha: Visão geral, Ficha, Sistema, Skills, Itens, Dados, Cartão + exportar/importar JSON, link de leitura, instalar app e voltar.
- **Visão geral** com 2 fotos (com ajuste/zoom), contadores, barras, atributos que rolam 1d20 e efeitos ativos.
- **Rank nas skills (F → S) e evolução:** skill nova do player sempre nasce rank F; o mestre entrega *itens de evolução* (aba Itens) e o player os gasta em skills do mesmo rank (botão Evoluir).
- **Dados com atributos:** `1d20+Força+2`, `2d20kh1`, atalhos salvos, histórico por ficha e feed ao vivo no painel do mestre.
- **Cartas completas:** raridades (Comum → Divino), recompensas (item, estado, skill, evolução, combinação), garantia (pity), 1–10 giros (10 giros garantem Épico+), tabela de chances, grimório e histórico. O mestre libera cada sorteio (e quantos giros) na ficha do player.
- **Combate** no painel do mestre: iniciativa, turnos, rodadas e barras.

Depois de atualizar os arquivos: rode o `sql/schema.sql` inteiro de novo no Supabase (é seguro repetir; ele migra as cartas antigas) e faça o deploy na Vercel.
