# Windows native WPF MediaPlayer playback, not a browser or simulated player.
# Run in Windows PowerShell 5.1 -STA. Muted, offscreen; does not certify speaker
# output, an actual display, hardware acceleration, or frame presentation FPS.
param(
  [Parameter(Mandatory=$true)][string]$Path,
  [Parameter(Mandatory=$true)][string]$ExpectedSha256,
  [Parameter(Mandatory=$true)][double]$ExpectedDuration,
  [int]$ExpectedWidth=1920,
  [int]$ExpectedHeight=1080
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName WindowsBase,PresentationCore
if ([Threading.Thread]::CurrentThread.ApartmentState -ne 'STA') {throw 'Run in Windows PowerShell -STA'}
$file=(Resolve-Path -LiteralPath $Path).Path
$sha=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
if($sha -ne $ExpectedSha256.ToLowerInvariant()){throw "File SHA-256 mismatch: $sha"}
function Pump([int]$ms) {
  $frame=New-Object Windows.Threading.DispatcherFrame
  $timer=New-Object Windows.Threading.DispatcherTimer
  $timer.Interval=[TimeSpan]::FromMilliseconds($ms)
  $handler=[EventHandler]{ $timer.Stop(); $frame.Continue=$false }.GetNewClosure()
  $timer.Add_Tick($handler)
  $timer.Start()
  try { [Windows.Threading.Dispatcher]::PushFrame($frame) }
  finally { $timer.Stop(); $timer.Remove_Tick($handler) }
}
function Wait-Until([scriptblock]$Predicate,[int]$TimeoutMs,[string]$Description) {
  $wall=[Diagnostics.Stopwatch]::StartNew()
  while(-not (& $Predicate)) {
    if($state.error){throw $state.error}
    if($wall.ElapsedMilliseconds -gt $TimeoutMs){throw "Timeout: $Description"}
    Pump 50
  }
  if($state.error){throw $state.error}
}
$state=@{opened=$false; ended=$false; error=$null}
$player=New-Object Windows.Media.MediaPlayer
$opened=[EventHandler]{$state.opened=$true}
$ended=[EventHandler]{$state.ended=$true}
$failed=[EventHandler[System.Windows.Media.ExceptionEventArgs]]{param($sender,$args) $state.error=$args.ErrorException.ToString()}
$player.Add_MediaOpened($opened);$player.Add_MediaEnded($ended);$player.Add_MediaFailed($failed)
$player.IsMuted=$true
$player.ScrubbingEnabled=$true
try {
  $player.Open([Uri]::new($file))
  Wait-Until {$state.opened} 15000 'native MediaOpened'
  if(-not $player.NaturalDuration.HasTimeSpan){throw 'Native media duration is not finite'}
  $duration=$player.NaturalDuration.TimeSpan.TotalSeconds
  if(-not $player.HasVideo -or $player.NaturalVideoWidth -ne $ExpectedWidth -or $player.NaturalVideoHeight -ne $ExpectedHeight){throw 'Native video metadata mismatch'}
  if([Math]::Abs($duration-$ExpectedDuration) -gt 0.15){throw "Native duration mismatch: $duration"}
  $mid=$duration/2
  $player.Position=[TimeSpan]::FromSeconds($mid)
  $player.Play()
  Wait-Until { $player.Position.TotalSeconds -ge $mid -and $player.Position.TotalSeconds -lt $mid+0.75 } 5000 'seek into midpoint'
  $player.Pause();$seek=$player.Position.TotalSeconds
  Pump 100
  $player.Position=[TimeSpan]::Zero
  Pump 150
  $state.ended=$false
  $player.Play()
  $samples=New-Object 'System.Collections.Generic.List[Double]'
  $wall=[Diagnostics.Stopwatch]::StartNew()
  while(-not $state.ended){
    if($state.error){throw $state.error}
    if($wall.Elapsed.TotalSeconds -gt $duration+10){throw 'Native playback did not reach MediaEnded'}
    $samples.Add($player.Position.TotalSeconds)
    Pump 50
  }
  $wall.Stop()
  $endPosition=$player.Position.TotalSeconds
  $distinct=@($samples | Sort-Object -Unique).Count
  if($distinct -lt 5){throw 'No meaningful native playback position progression'}
  if([Math]::Abs($wall.Elapsed.TotalSeconds-$duration) -gt 1.0){throw 'Native playback wall clock differed from source duration by more than one second'}
  if($endPosition -lt $duration-0.25){throw 'MediaEnded position did not reach the clip endpoint'}
  [pscustomobject]@{
    host=$env:COMPUTERNAME; os=[Environment]::OSVersion.Version.ToString()
    api='System.Windows.Media.MediaPlayer'; sha256=$sha; width=$player.NaturalVideoWidth
    height=$player.NaturalVideoHeight; durationSeconds=$duration; audioTrack=$player.HasAudio
    seekSeconds=$seek; endPositionSeconds=$endPosition; wallSeconds=$wall.Elapsed.TotalSeconds
    positionSamples=$samples.Count; distinctPositions=$distinct; ended=$state.ended
    muted=$player.IsMuted; visibleDisplay=$false; physicalSpeakerVerified=$false
  } | ConvertTo-Json -Compress
  Write-Output 'PASS Windows native media API: verified exact bytes, container open, video geometry, real-time position progression, midpoint seek, MediaEnded. Muted offscreen.'
} finally {
  $player.Close()
  $player.Remove_MediaOpened($opened);$player.Remove_MediaEnded($ended);$player.Remove_MediaFailed($failed)
}
