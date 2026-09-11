-- =========================================================================
-- restaurar-auth.sql — Importa auth.users e auth.identities do backup JSON
-- para o Supabase LOCAL. Executar como superuser (supabase_admin).
--
-- Por que não é um "insert select *":
--   * a versão local do Auth tem colunas GERADAS (users.confirmed_at,
--     identities.email) que não aceitam valor;
--   * online e local podem ter colunas diferentes.
-- Então a lista de colunas é montada na hora: só as que existem na tabela
-- local, existem no backup e não são geradas.
--
-- Os JSON chegam por variáveis do psql (lidos com crase pelo próprio psql).
-- =========================================================================
\set ON_ERROR_STOP on
\set users `cat /json/auth.users.json`
\set idents `cat /json/auth.identities.json`

-- Nenhuma trigger dispara durante a carga (inclui on_auth_user_created).
set session_replication_role = replica;

create temp table _backup_auth (nome text primary key, dados jsonb not null);
insert into _backup_auth values ('users', :'users'::jsonb), ('identities', :'idents'::jsonb);

do $$
declare
  t       text;
  payload jsonb;
  cols    text;
  n       bigint;
begin
  foreach t in array array['users', 'identities'] loop
    select dados into payload from _backup_auth where nome = t;
    if payload is null or jsonb_array_length(payload) = 0 then
      raise notice 'auth.%: backup vazio, nada a importar', t;
      continue;
    end if;

    select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
      into cols
      from pg_attribute a
      join pg_class c     on c.oid = a.attrelid
      join pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'auth' and c.relname = t
       and a.attnum > 0 and not a.attisdropped
       and a.attgenerated = ''
       and a.attname in (select jsonb_object_keys(payload -> 0));

    -- Reimportação limpa: remove só os registros que vieram do backup,
    -- preservando qualquer usuário criado localmente para teste.
    execute format(
      'delete from auth.%I where id in (select (x ->> ''id'')::uuid from jsonb_array_elements($1) x)', t)
      using payload;

    execute format(
      'insert into auth.%I (%s) select %s from jsonb_populate_recordset(null::auth.%I, $1)', t, cols, cols, t)
      using payload;
    get diagnostics n = row_count;
    raise notice 'auth.%: % registro(s) importado(s)', t, n;
  end loop;
end $$;

reset session_replication_role;
