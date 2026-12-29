param(
  [string]$Url = "https://attendmate.onrender.com",
  [string]$Time = "09:00"
)

$taskName = "AttendMate-Daily-9AM-Open"
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c start `"`" `"$Url`""
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description "Automatically opens AttendMate in default browser daily at $Time" `
  -Force

Write-Host "Scheduled task '$taskName' registered to open $Url daily at $Time."
