#!/usr/bin/env bash
# migrar-banco.sh — dump do ONLINE (public + auth.users/identities) e restauração
# no DESTINO. Parametrizado por ambiente. Requer pg_dump/pg_restore/psql no PATH
# (no ensaio, roda dentro de um container postgres:17).
#
#   ORIGIN_DB_URL  postgres://...  (online, SÓ LEITURA)
#   DEST_DB_URL    postgres://...  (servidor novo; no ensaio, o stack local)
#   DUMP_DIR       pasta p/ os .dump (FORA do git). Padrão: ./_dump
#
# Uso: ORIGIN_DB_URL=... DEST_DB_URL=... DUMP_DIR=/dump ./migrar-banco.sh
set -euo pipefail

DUMP_DIR="${DUMP_DIR:-./_dump}"
PHASE="${PHASE:-all}"   # dump | restore | all
mkdir -p "$DUMP_DIR"
host() { echo "$1" | sed -E 's#.*://[^@]*@([^:/?]+).*#\1#'; }

if [ "$PHASE" = "all" ] && [ -n "${ORIGIN_DB_URL:-}" ] && [ -n "${DEST_DB_URL:-}" ]; then
  if [ "$(host "$ORIGIN_DB_URL")" = "$(host "$DEST_DB_URL")" ]; then echo "ABORTA: destino == origem"; exit 1; fi
fi

if [ "$PHASE" = "dump" ] || [ "$PHASE" = "all" ]; then
  : "${ORIGIN_DB_URL:?Falta ORIGIN_DB_URL}"
  echo "[dump 1/2] public (schema + dados) de $(host "$ORIGIN_DB_URL")..."
  pg_dump --format=custom --no-owner -n public "$ORIGIN_DB_URL" -f "$DUMP_DIR/public.dump"
  echo "[dump 2/2] auth (users + identities, só dados)..."
  pg_dump --format=custom --data-only -n auth -t auth.users -t auth.identities "$ORIGIN_DB_URL" -f "$DUMP_DIR/auth.dump"
  echo "dumps em $DUMP_DIR"
fi

if [ "$PHASE" = "restore" ] || [ "$PHASE" = "all" ]; then
  : "${DEST_DB_URL:?Falta DEST_DB_URL}"
  echo "[restore 1/3] reset do DESTINO $(host "$DEST_DB_URL") (public + auth users/identities)..."
  psql "$DEST_DB_URL" -v ON_ERROR_STOP=1 -c "drop schema if exists public cascade; create schema public;"
  psql "$DEST_DB_URL" -c "grant usage on schema public to anon, authenticated, service_role; grant all on schema public to postgres;" || true
  psql "$DEST_DB_URL" -c "truncate auth.identities, auth.users cascade;" || true
  echo "[restore 2/3] estrutura do public..."
  pg_restore --no-owner --schema-only -n public -d "$DEST_DB_URL" "$DUMP_DIR/public.dump" || true
  echo "[restore 3/3] dados (auth, depois public) com triggers desligados..."
  pg_restore --data-only --disable-triggers -n auth -t users -t identities -d "$DEST_DB_URL" "$DUMP_DIR/auth.dump" || true
  pg_restore --data-only --disable-triggers -n public -d "$DEST_DB_URL" "$DUMP_DIR/public.dump" || true
  echo "----- contagens no destino -----"
  psql "$DEST_DB_URL" -At \
    -c "select 'vistorias='||count(*) from public.vistorias" \
    -c "select 'perfis='||count(*) from public.perfis" \
    -c "select 'demandas='||count(*) from public.demandas" \
    -c "select 'auth.users='||count(*) from auth.users"
fi
echo "OK migrar-banco (PHASE=$PHASE)."
