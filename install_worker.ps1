# Registers meal_worker.py as the scheduled task "운동 식단 분석": starts hidden at logon, restarts if it stops.
# Remove it with: Unregister-ScheduledTask -TaskName '운동 식단 분석'
$name = '운동 식단 분석'
$py = (Get-Command pythonw).Source
$action = New-ScheduledTaskAction -Execute $py -Argument ('"{0}"' -f (Join-Path $PSScriptRoot 'meal_worker.py')) -WorkingDirectory $env:TEMP
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
# also every 5 minutes: a no-op while it runs, a restart if it was killed
$again = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName $name -Action $action -Trigger $logon, $again -Settings $set -Force | Out-Null
Start-ScheduledTask -TaskName $name
Get-ScheduledTask -TaskName $name | Select-Object TaskName, State
