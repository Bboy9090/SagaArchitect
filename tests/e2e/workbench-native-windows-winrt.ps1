# Windows Runtime native metadata and playback, no browser or external service.
# Muted and offscreen; no claim of speaker/display or GPU acceleration.
param(
  [Parameter(Mandatory=$true)][string]$Path,
  [Parameter(Mandatory=$true)][string]$ExpectedSha256,
  [Parameter(Mandatory=$true)][double]$ExpectedDuration
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null=[Windows.Media.Editing.MediaClip,Windows.Media.Editing,ContentType=WindowsRuntime]
$null=[Windows.Media.Core.MediaSource,Windows.Media.Core,ContentType=WindowsRuntime]
$null=[Windows.Media.Playback.MediaPlayer,Windows.Media.Playback,ContentType=WindowsRuntime]
$asTask=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'} | Select-Object -First 1
if(-not $asTask){throw 'WinRT async adapter unavailable'}
function Await($operation,[Type]$resultType) {
  $task=$asTask.MakeGenericMethod($resultType).Invoke($null,@($operation))
  if(-not $task.Wait(15000)){throw 'WinRT async operation timed out'}
  return $task.Result
}
$filePath=(Resolve-Path -LiteralPath $Path).Path
$sha=(Get-FileHash -LiteralPath $filePath -Algorithm SHA256).Hash.ToLowerInvariant()
if($sha -ne $ExpectedSha256.ToLowerInvariant()){throw "SHA mismatch: $sha"}
$file=Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($filePath)) ([Windows.Storage.StorageFile])
$clip=Await ([Windows.Media.Editing.MediaClip]::CreateFromFileAsync($file)) ([Windows.Media.Editing.MediaClip])
$duration=$clip.OriginalDuration.TotalSeconds
$props=$clip.GetVideoEncodingProperties()
if($props.Width -ne 1920 -or $props.Height -ne 1080 -or [Math]::Abs($duration-$ExpectedDuration) -gt 0.15){throw "Native clip metadata mismatch: duration $duration, dimensions $($props.Width)x$($props.Height)"}
[pscustomobject]@{host=$env:COMPUTERNAME;api='Windows.Media.Editing.MediaClip';sha256=$sha;durationSeconds=$duration;width=$props.Width;height=$props.Height;status='PASS native metadata'} | ConvertTo-Json -Compress
$player=[Windows.Media.Playback.MediaPlayer]::new()
$source=[Windows.Media.Core.MediaSource]::CreateFromStorageFile($file)
try {
  # Windows PowerShell cannot subscribe to WinRT events. Observe the actual
  # native PlaybackSession state/position and near-end transition instead.
  # This receipt does not claim a MediaEnded event.
  $player.AutoPlay=$false
  $player.IsMuted=$true
  $player.IsLoopingEnabled=$false
  $player.Source=$source
  $session=$player.PlaybackSession
  $player.Play()
  $clock=[Diagnostics.Stopwatch]::StartNew()
  while($session.NaturalDuration.TotalSeconds -le 0 -or $session.NaturalVideoWidth -le 0 -or $session.PlaybackState.ToString() -ne 'Playing'){
    if($clock.Elapsed.TotalSeconds -gt 15){throw 'WinRT playback/open timeout'}
    Start-Sleep -Milliseconds 30
  }
  $player.Pause()
  $mediaDuration=$session.NaturalDuration.TotalSeconds
  if($session.NaturalVideoWidth -ne 1920 -or $session.NaturalVideoHeight -ne 1080 -or [Math]::Abs($mediaDuration-$ExpectedDuration) -gt 0.15){throw "WinRT player metadata mismatch: $mediaDuration"}
  if(-not $session.CanSeek){throw 'WinRT player cannot seek'}
  $session.Position=[TimeSpan]::FromSeconds($mediaDuration/2)
  $player.Play()
  $clock.Restart()
  while($session.Position.TotalSeconds -lt ($mediaDuration/2-0.15)){
    if($clock.Elapsed.TotalSeconds -gt 5){throw 'WinRT midpoint seek timeout'}
    Start-Sleep -Milliseconds 25
  }
  $player.Pause()
  $seek=$session.Position.TotalSeconds
  if([Math]::Abs($seek-$mediaDuration/2) -gt 0.5){throw "WinRT seek mismatch: $seek"}
  $session.Position=[TimeSpan]::Zero
  Start-Sleep -Milliseconds 150
  $samples=New-Object 'System.Collections.Generic.List[Double]'
  $observedPlaying=$false
  $terminal=$null
  $clock.Restart()
  $player.Play()
  while($true){
    $position=$session.Position.TotalSeconds
    $playbackState=$session.PlaybackState.ToString()
    if($playbackState -eq 'Playing'){$observedPlaying=$true;$samples.Add($position)}
    elseif($observedPlaying -and $playbackState -in @('Paused','None')){$terminal=$playbackState;break}
    if($clock.Elapsed.TotalSeconds -gt $mediaDuration+10){throw 'WinRT playback endpoint timeout'}
    Start-Sleep -Milliseconds 25
  }
  $clock.Stop()
  $last=$samples[$samples.Count-1]
  $distinct=@($samples | Sort-Object -Unique).Count
  if($distinct -lt 5 -or $last -lt $mediaDuration-0.3 -or [Math]::Abs($clock.Elapsed.TotalSeconds-$mediaDuration) -gt 1){throw "Native progression or endpoint not verified: last $last, duration $mediaDuration, wall $($clock.Elapsed.TotalSeconds), terminal $terminal"}
  [pscustomobject]@{host=$env:COMPUTERNAME;api='Windows.Media.Playback.MediaPlayer';sha256=$sha;width=$session.NaturalVideoWidth;height=$session.NaturalVideoHeight;durationSeconds=$mediaDuration;seekSeconds=$seek;lastPlayingPositionSeconds=$last;wallSeconds=$clock.Elapsed.TotalSeconds;distinctPositions=$distinct;terminalPlaybackState=$terminal;observedPlaying=$observedPlaying;mediaEndedEventObserved=$false;muted=$player.IsMuted;visibleDisplay=$false;physicalSpeakerVerified=$false;status='PASS native timed playback and terminal state'} | ConvertTo-Json -Compress
}finally{
  $player.Pause()
  $player.Source=$null
  $player.Dispose()
  $source.Dispose()
}
