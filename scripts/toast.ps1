# Shows one Windows notification. -File is the notification as XML.
param([string]$File)
$ErrorActionPreference = 'Stop'
# Windows shows this name and picture above the message
$app = 'HKCU:\Software\Classes\AppUserModelId\RankFlow'
if (-not (Test-Path $app)) { New-Item $app -Force | Out-Null }
Set-ItemProperty $app DisplayName 'RankFlow'
Set-ItemProperty $app IconUri (Join-Path $PSScriptRoot 'rankflow.png')
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml([IO.File]::ReadAllText($File))
$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('RankFlow')
$notifier.Show((New-Object Windows.UI.Notifications.ToastNotification $xml))
Start-Sleep -Milliseconds 700
if ("$($notifier.Setting)" -notin 'Enabled', '') { [Console]::Error.WriteLine("Windows does not show RankFlow's notifications: $($notifier.Setting)"); exit 1 }
