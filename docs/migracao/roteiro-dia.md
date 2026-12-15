# Roteiro do dia da migração — Vistorias VS → servidor próprio

> Ensaiado de ponta a ponta contra um stack Supabase self-hosted local em 15/12/2026.
> Online = **só leitura**. Nada é publicado até o passo de repontar o app.
> **Pré-requisito:** o container/VM "vistorias" no Proxmox já criado pelo Henrique
> (ver `pedido-henrique.md`), com o Supabase self-hosted de pé e chaves próprias geradas lá.

## Antes do dia (preparação, sem parar nada)
1. **Pré-cópia do Storage** (pode rodar dias antes, repetível/incremental):
   - `node tools/migracao/baixar-storage.mjs` → baixa os arquivos do online para a
     pasta `C:\Users\bsnovais\vistoria-storage-copia` (fora do git), com checksum e manifesto.
   - `DEST_URL=... DEST_SERVICE_KEY=... DEST_DB_URL=... node tools/migracao/enviar-storage.mjs`
     → sobe para o Storage do servidor novo. Incremental: no dia, só pega o que mudou.
2. Conferir no servidor: **`FILE_SIZE_LIMIT` do Storage = 314572800 (300 MB)** — senão o
   bucket `galeria-midia` (vídeos) é recusado com 413. (No compose: `storage.environment.FILE_SIZE_LIMIT`.)

## Parâmetros (nada fixo no código — tudo por variável de ambiente)
```
ORIGIN_DB_URL     = (online, lido de ~/.segredos; SÓ LEITURA)
DEST_DB_URL       = postgres://supabase_admin:<senha>@<servidor>:5432/postgres   <- SUPERUSUÁRIO
DEST_URL          = https://<dominio-do-servidor>        (gateway do destino)
DEST_SERVICE_KEY  = <service_role gerada no servidor>
NEW_URL           = https://<dominio-do-servidor>        (host novo das fotos)
```
> **Importante:** o restore do banco precisa de **superusuário** (`supabase_admin`). Com um
> papel comum o `--disable-triggers` falha e as chaves estrangeiras barram os dados.

## Janela de corte (passo a passo, com tempo do ensaio)
Tempos medidos localmente (dados pequenos: 111 vistorias, 72 MB / 963 arquivos):

| # | Etapa | Comando | Tempo (ensaio) |
|---|-------|---------|----------------|
| 1 | Avisar campo + ligar banner | ver `aviso-campo.md`; `manutencao.js` ATIVO=true, subir versão e publicar | ~3 min |
| 2 | Congelar escrita | pedir ao campo para não iniciar novas vistorias; sincronizar pendentes | — |
| 3 | Dump do online | `PHASE=dump ORIGIN_DB_URL=... DUMP_DIR=... migrar-banco.sh` | **1m51s** |
| 4 | Restore no destino | `PHASE=restore DEST_DB_URL=<supabase_admin> DUMP_DIR=... migrar-banco.sh` | **53s** |
| 5 | Storage incremental | `enviar-storage.mjs` (só o que mudou desde a pré-cópia) | **segundos** (cópia cheia: ~51s) |
| 6 | Reescrever URLs (prévia) | `DEST_DB_URL=... NEW_URL=... reescrever-urls.mjs` | ~5s |
| 7 | Reescrever URLs (gravar) | `... reescrever-urls.mjs --apply` | **~36s** |
| 8 | Deploy das Edge Functions | `FUNCTIONS_DIR=<stack>/volumes/functions deploy-funcoes.sh` + `docker compose restart functions` | **~15s** |
| 9 | Conferência | `DEST_*=... conferencia.mjs` (contagens, checksum, login, foto) | **~15s** |
| 10 | Repontar o app | editar `js/supabase-config.js` (bloco `online`: URL + anon do servidor), subir APP_VERSION + sw.js, `npx vercel --prod` | ~3–5 min |
| 11 | Validar no navegador | login real, abrir vistoria com foto, PDF, galeria, portal do cliente | ~5 min |
| 12 | Desligar banner | `manutencao.js` ATIVO=false, subir versão, publicar; enviar aviso de retorno | ~3 min |

**Indisponibilidade efetiva de escrita:** ~**5–10 min** (passos 3–10). Reserve uma **janela de ~1h**
fora do horário de campo, com folga. Como o app é offline-first, o celular em campo segue coletando
e sincroniza depois de atualizar o app e refazer login.

> **Atenção — novo login:** trocar o `JWT_SECRET` (chaves próprias do servidor) **desloga todos**.
> Todos refazem login após a troca (está no aviso ao campo).

## Rollback (a volta) — se algo falhar após a troca
O online **não foi tocado** (só leitura) e fica **intacto por 2 semanas**. A volta é repontar o app:

| # | Etapa | Tempo estimado |
|---|-------|----------------|
| 1 | Reverter `js/supabase-config.js` (bloco `online`) para a URL/anon da **nuvem** | ~1 min |
| 2 | Subir APP_VERSION + sw.js e publicar (`npx vercel --prod`) | ~3–5 min |
| 3 | Campo atualiza o app (refresh) e faz login | automático |

Verificação de segurança do rollback (ensaio): o online seguiu com **111 vistorias, 26 perfis,
23 demandas, 963 arquivos** após toda a migração — inalterado (checado em 0,2s).

> Só há dado a "trazer de volta" se o campo tiver gravado no servidor novo **depois** da troca.
> Por isso a validação (passo 11) vem **antes** de liberar o campo a escrever, e a janela é curta.

## Depois da migração (limpeza e segurança)
- **Apagar a cópia local do Storage** `C:\Users\bsnovais\vistoria-storage-copia` e os dumps
  `C:\Users\bsnovais\vistoria-migracao-dump` — **contêm dados reais, inclusive usuários**.
- Remover o encaminhamento de porta de teste, se usado: `docker rm -f vs-dbfwd`.
- Manter o **Supabase online intacto por 2 semanas** como rede de segurança; só então avaliar o desligamento.
- Guardar um dump + cópia do Storage em local seguro (fora do container) e tirar **snapshot do container** no Proxmox antes do go-live.
