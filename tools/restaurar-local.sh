#!/usr/bin/env bash
# =========================================================================
# restaurar-local.sh — Restaura o backup do Supabase online no Supabase
# LOCAL (Docker, `supabase start`). Não toca no projeto online: todas as
# conexões vão para host.docker.internal:54322.
#
# Pode rodar quantas vezes quiser: a estrutura só é criada se não existir e
# os dados locais são limpos antes de cada carga.
#
# Passos:
#   1. estrutura do public (tabelas, funções, RLS) — como postgres, para os
#      objetos terem o mesmo dono do online
#   2. limpa os dados locais do public
#   3. auth.users + auth.identities a partir do JSON (tools/restaurar-auth.sql)
#   4. dados do public a partir do completo.dump
#   5. recria a trigger on_auth_user_created (cadastro cria o perfil)
#   6. conferência
#
# As cargas rodam como supabase_admin com session_replication_role=replica:
# o postgres local não é superuser e não consegue desligar as triggers de FK.
#
# Uso: bash tools/restaurar-local.sh <pasta_pg_dump> <pasta_json>
# =========================================================================
set -euo pipefail

DUMP_DIR="${1:?informe a pasta do backup pg_dump (com completo.dump)}"
JSON_DIR="${2:?informe a pasta da copia JSON (com auth.users.json)}"
TOOLS_DIR="$(cd "$(dirname "$0")" && pwd)"
IMG="postgres:17"
HOST="host.docker.internal:54322/postgres"

[ -f "$DUMP_DIR/completo.dump" ]        || { echo "ERRO: falta $DUMP_DIR/completo.dump"; exit 1; }
[ -f "$JSON_DIR/auth.users.json" ]      || { echo "ERRO: falta $JSON_DIR/auth.users.json"; exit 1; }
[ -f "$JSON_DIR/auth.identities.json" ] || { echo "ERRO: falta $JSON_DIR/auth.identities.json"; exit 1; }
[ -f "$TOOLS_DIR/restaurar-auth.sql" ]  || { echo "ERRO: falta $TOOLS_DIR/restaurar-auth.sql"; exit 1; }
docker info >/dev/null 2>&1 || { echo "ERRO: Docker não está rodando"; exit 1; }

win() { cygpath -w "$1" 2>/dev/null || echo "$1"; }

# Executa um comando num container postgres com as pastas montadas.
#   $POSTGRES = dono dos objetos (igual ao online)
#   $ADMIN    = superuser local, para as cargas
pg() {
  MSYS_NO_PATHCONV=1 docker run --rm \
    --add-host=host.docker.internal:host-gateway \
    -e POSTGRES="postgresql://postgres:postgres@$HOST" \
    -e ADMIN="postgresql://supabase_admin:postgres@$HOST" \
    -v "$(win "$DUMP_DIR"):/dump:ro" \
    -v "$(win "$JSON_DIR"):/json:ro" \
    -v "$(win "$TOOLS_DIR"):/tools:ro" \
    "$IMG" bash -c "$1"
}

echo "== 0/6 conectando no Supabase local"
pg 'psql "$ADMIN" -Atc "select current_user || '"'"' superuser='"'"' || rolsuper from pg_roles where rolname = current_user;" | sed "s/^/   /"'

echo "== 1/6 estrutura do public"
pg 'if [ "$(psql "$POSTGRES" -Atc "select to_regclass('"'"'public.vistorias'"'"') is not null")" = "t" ]; then
      echo "   já existe, mantida"
    else
      pg_restore -l /dump/completo.dump \
        | grep -E " (TABLE|SEQUENCE|SEQUENCE OWNED BY|DEFAULT|CONSTRAINT|FK CONSTRAINT|INDEX|FUNCTION|TRIGGER|POLICY|ROW SECURITY|COMMENT|VIEW) public " \
        > /tmp/public.list
      echo "   objetos a criar: $(wc -l < /tmp/public.list)"
      pg_restore --dbname="$POSTGRES" --schema-only --no-owner --no-privileges -L /tmp/public.list /dump/completo.dump
    fi'

echo "== 2/6 limpando dados locais do public (somente no local)"
pg 'psql "$ADMIN" -v ON_ERROR_STOP=1 -qc "truncate public.demandas, public.vistorias, public.locais, public.perfis, public.departamentos, public.empresas cascade;" && echo "   ok"'

echo "== 3/6 usuários do login (auth.users e auth.identities)"
pg 'psql "$ADMIN" -q -f /tools/restaurar-auth.sql 2>&1 | sed "s/^psql:[^:]*:[0-9]*: NOTICE:  /   /; s/^NOTICE:  /   /"'

echo "== 4/6 dados do public"
pg 'PGOPTIONS="-c session_replication_role=replica" \
    pg_restore --dbname="$ADMIN" --data-only --no-owner --no-privileges -n public /dump/completo.dump \
    && echo "   ok"'

echo "== 5/6 trigger on_auth_user_created (cadastro cria o perfil)"
pg 'pg_restore -l /dump/completo.dump | grep -E " TRIGGER auth users on_auth_user_created " > /tmp/trg.list || true
    if [ -s /tmp/trg.list ]; then
      psql "$ADMIN" -qc "drop trigger if exists on_auth_user_created on auth.users;"
      pg_restore --dbname="$ADMIN" -L /tmp/trg.list /dump/completo.dump && echo "   recriada"
    else
      echo "   não existe no backup, nada a fazer"
    fi'

echo "== 6/6 conferência local (compare com o online)"
pg 'psql "$ADMIN" -Atc "
  select '"'"'auth.users'"'"', count(*) from auth.users
  union all select '"'"'auth.identities'"'"', count(*) from auth.identities
  union all select '"'"'empresas'"'"', count(*) from public.empresas
  union all select '"'"'perfis'"'"', count(*) from public.perfis
  union all select '"'"'vistorias'"'"', count(*) from public.vistorias
  union all select '"'"'locais'"'"', count(*) from public.locais
  union all select '"'"'departamentos'"'"', count(*) from public.departamentos
  union all select '"'"'demandas'"'"', count(*) from public.demandas
  union all select '"'"'tabelas com RLS'"'"', count(*) from pg_tables where schemaname = '"'"'public'"'"' and rowsecurity
  union all select '"'"'politicas RLS'"'"', count(*) from pg_policies where schemaname = '"'"'public'"'"'
  union all select '"'"'trigger cadastro'"'"', count(*) from pg_trigger where tgname = '"'"'on_auth_user_created'"'"';" \
  | sed "s/|/: /; s/^/   /"'

echo
echo "Restauração local concluída. O projeto online não foi alterado."
