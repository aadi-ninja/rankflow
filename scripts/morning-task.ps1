# Adds or removes the daily task in Windows that starts the morning message.
param([string]$Name, [string]$Node, [string]$Script, [string]$At, [switch]$Remove)
$ErrorActionPreference = 'Stop'
if ($Remove) {
  Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
  exit
}
# conhost --headless runs it without a window
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless "{0}" "{1}"' -f $Node, $Script) -WorkingDirectory (Split-Path $Script)
$trigger = New-ScheduledTaskTrigger -Daily -At $At
# Wakes a sleeping PC. When the PC was off, it runs as soon as it is on again.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName $Name -Description 'RankFlow: what is going viral, every morning. Turn it off in RankFlow under Settings.' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
