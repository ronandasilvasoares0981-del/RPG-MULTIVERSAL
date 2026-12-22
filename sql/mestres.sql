-- RPG Multiversal — definir quem é mestre
-- Coloque os e-mails dos mestres na lista abaixo e rode no SQL Editor do Supabase.
-- Pode rodar quantas vezes quiser. As contas precisam já ter sido criadas no app.

update profiles
set role = 'master'
where lower(email) in (
  lower('mestre1@exemplo.com'),
  lower('mestre2@exemplo.com')
);

-- Para voltar alguém a player, descomente e troque o e-mail:
-- update profiles set role = 'player' where lower(email) = lower('email@exemplo.com');

-- Conferir quem é mestre agora:
select email, display_name, role from profiles order by role, created_at;
