# Pedido ao Henrique — container para o sistema de Vistorias

Henrique, preciso de um container/VM dedicado no Proxmox (Lustoza) para o **sistema de Vistorias**
(um sistema por container, como combinamos). Dentro dele vai rodar o Supabase self-hosted (Docker).

## Recursos (dados medidos — sistema pequeno)
- Banco: ~0,2 GB de dados; Storage (fotos/vídeos): **72 MB / 963 arquivos** hoje.
- **CPU:** 4 vCPU
- **RAM:** 8 GB
- **Disco:** 40 GB (folga grande para banco + arquivos + WAL + crescimento)
- **Docker** habilitado (de preferência **VM**, ou LXC com *nesting* ligado).

## Rede e segurança
- **DNS público** (um subdomínio, ex.: `vistorias-api.<nosso-domínio>`) apontando para o container.
- **Certificado TLS** (HTTPS) via reverse proxy (Caddy/Traefik/nginx). O pessoal usa celular pela
  internet, então o backend precisa ser público em HTTPS.
- **Firewall:** abrir **só a 443**; todo o resto fechado (inclusive a porta do Postgres).

## Operação
- **Snapshot/backup** do container na rotina de backup do Proxmox.
- **Janela de manutenção** combinada (fora do horário de campo) para o corte — a troca em si leva
  poucos minutos; reservo ~1h com folga.

## Observação técnica (para o container já nascer certo)
- O Storage precisa aceitar arquivos de até **300 MB** (vídeos): no Supabase self-hosted,
  `FILE_SIZE_LIMIT = 314572800` no serviço de storage.

Qualquer coisa eu passo os detalhes. Obrigado!
