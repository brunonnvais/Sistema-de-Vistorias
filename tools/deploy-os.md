# Publicar a Ordem de Serviço (OS) em produção — roteiro

Feito no ambiente local; **nada disso rodou no online ainda**. A OS só deve ir
ao ar quando o usuário autorizar. A ordem importa: **banco antes do app**,
senão a tela de OS abre mas o salvar fica preso na fila (as tabelas não existem
no online).

## 0. Antes
- Ter a conexão do banco em `~/.segredos/vistorias-supabase.env` (pooler).
- `node tools/verificar.js` → deve dar **TUDO VERDE**.
- Backup do online: `bash tools/backup-supabase.sh`.

## 1. Aplicar as migrações no ONLINE (nesta ordem)
Rodar cada `.sql` pelo pooler (mesmo jeito do backup). São idempotentes.

1. `supabase/empresa-select-propria.sql` — deixa o usuário ler a própria
   empresa. **Corrige também o bug** que hoje trava usuários próprios da VRI no
   modo predial. É seguro (só leitura da própria empresa).
2. `supabase/os.sql` — cria as tabelas, funções, RLS e o cadastro inicial de
   especialidades da VRI.

Conferir depois:
- `select count(*) from public.ordens_servico;` → 0
- `select count(*) from public.os_especialidades;` → 11 (VRI)
- login de um admin da VRI: `empresas(modo)` volta `imovel`.

## 2. Publicar o app
- Subir `APP_VERSION` (js/app.js) e `CACHE` (sw.js) para a próxima versão.
- `npx vercel --prod --yes`
- Conferir: `curl -s https://vistoria-vs.vercel.app/js/app.js | grep APP_VERSION`
  e que `js/os.js` responde 200.

## 3. Depois de publicar
- Peça a um admin da VRI para **sair e entrar** (o modo da empresa é lido no
  login). Aí aparece o atalho **🧰 Ordens de Serviço**.
- Teste rápido: abrir uma OS, classificar como gestor, gerar OS de uma vistoria
  com não conformidade.

## Observação
A OS está em **linguagem de imóvel** (VRI). Para a Anhanguera (predial) ainda
falta a adaptação de rótulos/responsabilidade e a geração a partir da vistoria
predial — ver a nota "OS por empresa" na memória do projeto.
