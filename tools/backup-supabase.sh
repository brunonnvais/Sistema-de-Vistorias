#!/usr/bin/env bash
# =========================================================================
# backup-supabase.sh — Cópia completa do banco de vistorias, SOMENTE LEITURA.
#
# Nada é alterado no projeto online: pg_dump só lê. Gera duas coisas:
#   1) roles.sql, schema.sql, data.sql — o formato que o Supabase documenta
#      para restaurar em outra instância (inclui auth.users, então os logins
#      continuam funcionando na cópia local)
#   2) completo.dump — pg_dump integral em formato custom, como seguro extra
#
# A string de conexão vem de ~/.segredos/vistorias-supabase.env e nunca é
# impressa. Requer o Docker Desktop rodando (pg_dump roda em container).
#
# Uso: bash tools/backup-supabase.sh
# =========================================================================
set -euo pipefail

ARQ_ENV="${HOME}/.segredos/vistorias-supabase.env"
PG_IMAGEM="postgres:17"   # pg_dump precisa ser >= versão do servidor

[ -f "$ARQ_ENV" ] || { echo "ERRO: não achei $ARQ_ENV"; exit 1; }
# shellcheck disable=SC1090
source "$ARQ_ENV"
[ -n "${SUPABASE_DB_URL:-}" ] || { echo "ERRO: SUPABASE_DB_URL está vazia em $ARQ_ENV"; exit 1; }
case "$SUPABASE_DB_URL" in
  *YOUR-PASSWORD*) echo "ERRO: troque [YOUR-PASSWORD] pela senha do banco na URI"; exit 1 ;;
esac

docker info >/dev/null 2>&1 || { echo "ERRO: Docker Desktop não está rodando. Abra-o e tente de novo."; exit 1; }

CARIMBO="$(date +%Y-%m-%d_%H-%M-%S)"
DESTINO="${HOME}/backup-vistoria-vs/${CARIMBO}"
mkdir -p "$DESTINO"
echo "Destino: $DESTINO"

# Roda pg_dump/psql num container, com a pasta de destino montada em /out.
# A URI entra por variável de ambiente, nunca pela linha de comando visível.
pg() {
  MSYS_NO_PATHCONV=1 docker run --rm \
    -e PGURL="$SUPABASE_DB_URL" \
    -v "$(cygpath -w "$DESTINO" 2>/dev/null || echo "$DESTINO"):/out" \
    "$PG_IMAGEM" bash -c "$1"
}

echo "== 0/4 testando conexão (somente leitura)"
pg 'psql "$PGURL" -Atc "select current_database(), version();"' | sed 's/^/   /'

echo "== 1/4 roles"
pg 'pg_dumpall --dbname="$PGURL" --roles-only --no-role-passwords \
      | grep -vE "^(CREATE|ALTER) ROLE (postgres|supabase_|authenticator|anon|authenticated|service_role|dashboard_user|pgbouncer|pgsodium_|cli_login_)" \
      > /out/roles.sql'

echo "== 2/4 schema (public + auth + demais do app)"
pg 'pg_dump "$PGURL" --schema-only --no-owner --no-privileges \
      --schema=public --schema=auth > /out/schema.sql'

echo "== 3/4 dados (public + auth, incluindo usuários e hashes de senha)"
pg 'pg_dump "$PGURL" --data-only --no-owner --no-privileges \
      --schema=public --schema=auth \
      --exclude-table=auth.schema_migrations > /out/data.sql'

echo "== 4/4 dump completo (formato custom)"
pg 'pg_dump "$PGURL" -Fc --no-owner --no-privileges -f /out/completo.dump'

echo "== conferência: linhas por tabela no online"
pg 'psql "$PGURL" -Atc "
  select '"'"'auth.users'"'"', count(*) from auth.users
  union all select '"'"'empresas'"'"', count(*) from public.empresas
  union all select '"'"'perfis'"'"', count(*) from public.perfis
  union all select '"'"'vistorias'"'"', count(*) from public.vistorias
  union all select '"'"'locais'"'"', count(*) from public.locais
  union all select '"'"'departamentos'"'"', count(*) from public.departamentos
  union all select '"'"'demandas'"'"', count(*) from public.demandas;"' \
  | tee "$DESTINO/contagens.txt" | sed 's/|/: /; s/^/   /'

echo
ls -la "$DESTINO"
echo
echo "Backup concluído em: $DESTINO"
echo "Nada foi alterado no projeto online."

# Retenção: apaga backups locais mais antigos que RETENCAO_DIAS (padrão 14).
# Só mexe na pasta de backups deste app; nunca toca no banco online.
RETENCAO_DIAS="${RETENCAO_DIAS:-14}"
RAIZ_BKP="${HOME}/backup-vistoria-vs"
if [ "$RETENCAO_DIAS" -gt 0 ] 2>/dev/null; then
  echo "== retenção: removendo backups com mais de ${RETENCAO_DIAS} dias"
  # -mindepth 1 -maxdepth 1: só as pastas de carimbo, uma por execução.
  find "$RAIZ_BKP" -mindepth 1 -maxdepth 1 -type d -mtime "+${RETENCAO_DIAS}" -print -exec rm -rf {} + 2>/dev/null | sed 's/^/   removido: /' || true
fi
