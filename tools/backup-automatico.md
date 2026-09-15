# Backup automático do banco (Supabase)

O backup roda **todo dia** na sua máquina, grava em
`%USERPROFILE%\backup-vistoria-vs\<data-hora>` e apaga sozinho os que passam
de **14 dias**. Nada é alterado no banco online (só leitura) e **o dado não
sai da sua máquina** — o dump tem usuários/PII, por isso não vai para nuvem
nem para o git.

## Ligar (uma vez)

Requisitos: Git para Windows (Git Bash) e Docker Desktop instalados.

Na pasta do projeto, no PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File tools\agendar-backup.ps1
```

Opções:

```powershell
# outro horário e outra retenção
powershell -ExecutionPolicy Bypass -File tools\agendar-backup.ps1 -Hora "20:00" -RetencaoDias 30

# testar agora (roda o backup imediatamente)
Start-ScheduledTask -TaskName "VistoriaVS-BackupDiario"

# remover o agendamento
powershell -ExecutionPolicy Bypass -File tools\agendar-backup.ps1 -Remover
```

O log de cada execução fica em `tools\backup.log`.

## Observações

- O backup **só roda quando você está logado** no Windows, porque o Docker
  Desktop precisa da sua sessão. Se a máquina ficar desligada no horário, a
  tarefa roda na próxima vez que estiver disponível (`-StartWhenAvailable`).
- Rodar manualmente continua funcionando: `bash tools/backup-supabase.sh`.

## Se quiser um backup independente da sua máquina (futuro)

Duas opções, quando fizer sentido:

1. **Supabase Pro** — inclui backup diário automático com retenção (7 dias) no
   painel do projeto, sem depender da sua máquina. É o caminho mais simples se
   subir de plano.
2. **GitHub Actions agendado** — um workflow com `cron` roda o `pg_dump` num
   runner e guarda o dump. **Atenção:** o dump tem hashes de senha e PII;
   só faça isso com o repositório privado e, de preferência, criptografando o
   arquivo antes de guardar. Decidir isso antes de implementar.
