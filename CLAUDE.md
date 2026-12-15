# Sistema de Vistorias VS (VS Inspecta) — contexto para o Claude Code

> Gerado em 23/11/2026, na migração de conta do Claude, a partir da leitura desta pasta.
> Se algo aqui divergir dos documentos citados ou do código, eles valem.

## O que é
Sistema de vistorias da VS (uso em campo, celular/tablet): laudos com fotos e assinatura, Ordem de Serviço (OS), galeria web pública com marca d'água, mídia extra (vídeo/áudio), funcionamento offline com sincronização.

## Stack
PWA **sem build**: `index.html`, `galeria.html`, `js/` (app, auth, data, db, sync, os, pdf, galeria, grid, image, signature…), `css/`, `sw.js`, `vendor/`. Banco e arquivos no **Supabase** (`supabase/` com SQLs e Edge Functions: `admin-usuarios`, `videos-iniciar`, `videos-verify`, `videos-playback`, `videos-excluir`). Publicação na **Vercel**.

## Leia antes de mexer
- `tools/deploy-os.md` — roteiro para publicar a OS: **banco antes do app**, e só com autorização do Bruno.
- `tools/backup-automatico.md` e `tools/backup-supabase.sh` — backup do online antes de qualquer migração.
- `node tools/verificar.js` deve dar TUDO VERDE antes de publicar.
- `docs/Manual-Sistema-Vistoria-VS.pdf` — manual do usuário.
- Conexão do banco fica em `~/.segredos/vistorias-supabase.env` (não ler em voz alta, não copiar para o repositório).
- Backups antigos: `C:\Users\bsnovais\backup-vistoria-vs\`.

## Git
`github.com/brunonnvais/Sistema-de-Vistorias`, branch `main`, 119 commits. Em 23/11/2026 havia 34 itens não commitados (muitos são logs `dep*.log` e pastas `scratchpad-*`; conferir antes de commitar).

## Cuidados
Limite de 50 MB por arquivo no plano gratuito do Supabase (o app avisa). Ao mudar o app, subir a versão do cache do `sw.js`.

## Como trabalhar com o Bruno
- Bruno Novais, TI/Inovação do Grupo Serbom (bsnovais@serbom.com.br); também mantém a Novais Code (projetos próprios).
- Responder em português, curto e sem jargão técnico. Dizer o que foi feito e como testar.
- Nunca colocar senha, chave ou token em arquivo versionado. Segredos ficam em `.env` (fora do git) ou em `~/.segredos/`.
- Antes de mexer em banco de produção/piloto: backup e autorização explícita.
