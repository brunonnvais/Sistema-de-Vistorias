#!/usr/bin/env bash
# deploy-funcoes.sh — publica as Edge Functions no DESTINO (self-hosted).
# Copia o código das funções para a pasta servida pelo edge-runtime.
# As chaves (SERVICE_ROLE_KEY/URL) vêm do ambiente do container no destino —
# NÃO são copiadas por aqui.
#
#   FUNCTIONS_SRC  pasta de origem (padrão: <repo>/supabase/functions)
#   FUNCTIONS_DIR  pasta servida pelo edge-runtime no destino
#                  (self-hosted: <stack>/volumes/functions)
#
# Uso: FUNCTIONS_DIR=/caminho/volumes/functions ./deploy-funcoes.sh
set -euo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
FUNCTIONS_SRC="${FUNCTIONS_SRC:-$AQUI/../../supabase/functions}"
: "${FUNCTIONS_DIR:?Falta FUNCTIONS_DIR (pasta volumes/functions do destino)}"

FUNCS=(admin-usuarios videos-iniciar videos-verify videos-playback videos-excluir)

echo "Origem:  $FUNCTIONS_SRC"
echo "Destino: $FUNCTIONS_DIR"
mkdir -p "$FUNCTIONS_DIR"

# _shared (usado pelas videos-*)
if [ -d "$FUNCTIONS_SRC/_shared" ]; then
  mkdir -p "$FUNCTIONS_DIR/_shared"
  cp -r "$FUNCTIONS_SRC/_shared/." "$FUNCTIONS_DIR/_shared/"
  echo "  _shared copiado"
fi

for f in "${FUNCS[@]}"; do
  if [ -d "$FUNCTIONS_SRC/$f" ]; then
    mkdir -p "$FUNCTIONS_DIR/$f"
    cp -r "$FUNCTIONS_SRC/$f/." "$FUNCTIONS_DIR/$f/"
    echo "  $f publicado"
  else
    echo "  (aviso) função não encontrada: $f"
  fi
done

echo
echo "OK. Reinicie o edge-runtime no destino para carregar:"
echo "   docker compose restart functions"
