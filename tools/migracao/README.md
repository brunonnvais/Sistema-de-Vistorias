# tools/migracao — kit de migração do backend (Supabase → servidor próprio)

Scripts **parametrizados por ambiente** (nada fixo). Online = só leitura. Ver o passo a passo
completo, com tempos e rollback, em [`docs/migracao/roteiro-dia.md`](../../docs/migracao/roteiro-dia.md).

| Script | O que faz |
|--------|-----------|
| `medir-storage.mjs` | Tamanho e nº de arquivos por bucket (só leitura). |
| `baixar-storage.mjs` | Baixa o Storage do online p/ pasta local (fora do git), com checksum e manifesto. Incremental. |
| `enviar-storage.mjs` | Sobe a cópia local p/ o Storage do destino. Cria buckets. Incremental. |
| `migrar-banco.sh` | Dump do online (public + auth.users/identities) e restore no destino. `PHASE=dump\|restore\|all`. Restore exige **superusuário**. |
| `reescrever-urls.mjs` | Troca o host antigo do Storage pelo novo nas URLs do banco. Mostra prévia; grava só com `--apply`. |
| `deploy-funcoes.sh` | Copia as Edge Functions (admin-usuarios, videos-*) p/ a pasta servida pelo edge-runtime do destino. |
| `conferencia.mjs` | Checagem final: contagens, nº de arquivos + checksum, login, abrir foto. |

**Variáveis** (ver `lib-env.mjs`): `ORIGIN_DB_URL` (de `~/.segredos`), `DEST_DB_URL`, `DEST_URL`,
`DEST_SERVICE_KEY`, `NEW_URL`, `STORAGE_DIR`, `DUMP_DIR`, `FUNCTIONS_DIR`.

> Nenhuma chave ou dump entra no git. As chaves do servidor novo são geradas **lá**.
