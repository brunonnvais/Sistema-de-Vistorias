# =========================================================================
# agendar-backup.ps1 — Registra uma Tarefa Agendada do Windows que roda o
# backup do Supabase (tools/backup-supabase.sh) todo dia.
#
# O dado NUNCA sai da sua maquina: o backup e gravado em
# %USERPROFILE%\backup-vistoria-vs e antigos sao apagados pela retencao.
# Requer Git (Git Bash) e Docker Desktop instalados. Roda so quando voce
# esta logado (o Docker Desktop precisa da sua sessao).
#
# Uso (PowerShell, na pasta do projeto):
#   powershell -ExecutionPolicy Bypass -File tools\agendar-backup.ps1
#   powershell -ExecutionPolicy Bypass -File tools\agendar-backup.ps1 -Hora "12:30"
#   powershell -ExecutionPolicy Bypass -File tools\agendar-backup.ps1 -Remover
# =========================================================================
param(
  [string]$Hora = "12:30",          # horario diario (HH:mm)
  [int]$RetencaoDias = 14,          # quantos dias de backup manter
  [switch]$Remover                  # remove a tarefa e sai
)

$ErrorActionPreference = "Stop"
$NomeTarefa = "VistoriaVS-BackupDiario"

if ($Remover) {
  if (Get-ScheduledTask -TaskName $NomeTarefa -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $NomeTarefa -Confirm:$false
    Write-Host "Tarefa '$NomeTarefa' removida."
  } else {
    Write-Host "Tarefa '$NomeTarefa' nao existe."
  }
  return
}

# Raiz do projeto = pasta pai deste script.
$Raiz = Split-Path -Parent $PSScriptRoot
$Script = Join-Path $Raiz "tools/backup-supabase.sh"
if (-not (Test-Path $Script)) { throw "Nao achei $Script" }

# Acha o bash do Git.
$Bash = @(
  "$env:ProgramFiles\Git\bin\bash.exe",
  "${env:ProgramFiles(x86)}\Git\bin\bash.exe",
  "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $Bash) { throw "Nao achei o Git Bash (bash.exe). Instale o Git para Windows." }

# Converte caminhos do Windows para o formato do Git Bash (/c/Users/...).
function ToBashPath([string]$p) {
  $p = $p -replace '\\','/'
  if ($p -match '^([A-Za-z]):/(.*)$') { return "/$($Matches[1].ToLower())/$($Matches[2])" }
  return $p
}
$RaizBash = ToBashPath $Raiz
$LogBash  = ToBashPath (Join-Path $Raiz "tools/backup.log")

# Comando: entra na pasta, exporta a retencao e roda o backup, anexando ao log.
$Cmd = "cd '$RaizBash' && RETENCAO_DIAS=$RetencaoDias bash tools/backup-supabase.sh >> '$LogBash' 2>&1"

$Acao = New-ScheduledTaskAction -Execute $Bash -Argument "-lc `"$Cmd`""
$Gatilho = New-ScheduledTaskTrigger -Daily -At $Hora
# Roda so quando o usuario atual esta logado (Docker Desktop exige a sessao).
$Principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$Config = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -ExecutionTimeLimit (New-TimeSpan -Hours 2)

if (Get-ScheduledTask -TaskName $NomeTarefa -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $NomeTarefa -Confirm:$false
}
Register-ScheduledTask -TaskName $NomeTarefa -Action $Acao -Trigger $Gatilho `
  -Principal $Principal -Settings $Config `
  -Description "Backup diario do banco Supabase do Vistoria VS (somente leitura, guardado localmente)." | Out-Null

Write-Host "Tarefa '$NomeTarefa' agendada para todo dia as $Hora."
Write-Host "Backups em: $env:USERPROFILE\backup-vistoria-vs  (mantendo $RetencaoDias dias)"
Write-Host "Log: $Raiz\tools\backup.log"
Write-Host ""
Write-Host "Testar agora:  Start-ScheduledTask -TaskName '$NomeTarefa'"
Write-Host "Remover:       powershell -ExecutionPolicy Bypass -File tools\agendar-backup.ps1 -Remover"
