# Native interactive-session reference playback; human acoustic/display observation is separate.
param(
 [Parameter(Mandatory=$true)][string]$Path,
 [Parameter(Mandatory=$true)][string]$ExpectedSha256,
 [Parameter(Mandatory=$true)][string]$ReceiptPath,
 [int]$Repeats=3,
 [double]$ExpectedDuration=3.0
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase
if([Threading.Thread]::CurrentThread.ApartmentState -ne 'STA'){throw 'STA required'}
$file=(Resolve-Path -LiteralPath $Path).Path
$sha=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
if($sha -ne $ExpectedSha256.ToLowerInvariant()){throw 'Reference SHA mismatch'}
if($Repeats -lt 1 -or $Repeats -gt 3){throw 'Invalid repeat count'}
if([double]::IsNaN($ExpectedDuration) -or [double]::IsInfinity($ExpectedDuration) -or $ExpectedDuration -le 0){throw 'Invalid expected duration'}
$state=@{opened=$false;ended=0;error=$null;width=0;height=0;duration=0;positions=0;nearEnd=0;visible=$false}
$w=New-Object Windows.Window
$w.Title='Phoenix Creator Bench - visible and audible test'
$w.Width=1000;$w.Height=650;$w.WindowStartupLocation='CenterScreen';$w.Topmost=$true
$grid=New-Object Windows.Controls.Grid
$row=New-Object Windows.Controls.RowDefinition;$row.Height=[Windows.GridLength]::Auto;$grid.RowDefinitions.Add($row)
$row2=New-Object Windows.Controls.RowDefinition;$grid.RowDefinitions.Add($row2)
$label=New-Object Windows.Controls.TextBlock;$label.Text="PHOENIX CREATOR BENCH | Reference playback 1 of $Repeats | 25% player volume";$label.FontSize=19;$label.Margin='12'
$media=New-Object Windows.Controls.MediaElement;$media.LoadedBehavior='Manual';$media.UnloadedBehavior='Manual';$media.Stretch='Uniform';$media.Volume=0.25;$media.IsMuted=$false
[Windows.Controls.Grid]::SetRow($media,1);$grid.Children.Add($label)|Out-Null;$grid.Children.Add($media)|Out-Null;$w.Content=$grid
$timer=New-Object Windows.Threading.DispatcherTimer;$timer.Interval=[TimeSpan]::FromMilliseconds(100);$wall=[Diagnostics.Stopwatch]::StartNew()
$media.Add_MediaOpened({$state.opened=$true;$state.width=$media.NaturalVideoWidth;$state.height=$media.NaturalVideoHeight;if($media.NaturalDuration.HasTimeSpan){$state.duration=$media.NaturalDuration.TimeSpan.TotalSeconds};$state.visible=$w.IsVisible})
$media.Add_MediaFailed({param($sender,$e)$state.error=$e.ErrorException.Message;$w.Close()})
$media.Add_MediaEnded({$state.ended++;if($state.ended -lt $Repeats){$label.Text="PHOENIX CREATOR BENCH | Reference playback $($state.ended+1) of $Repeats | 25% player volume";$media.Position=[TimeSpan]::Zero;$media.Play()}else{$label.Text='PLAYBACK COMPLETE';$media.Stop();$w.Close()}})
$timer.Add_Tick({if($state.opened){$state.positions++;$state.nearEnd=[Math]::Max($state.nearEnd,$media.Position.TotalSeconds)};if($wall.Elapsed.TotalSeconds -gt ($ExpectedDuration*$Repeats+15)){$state.error='Playback timeout';$w.Close()}})
$w.Add_Loaded({$media.Source=[Uri]::new($file);$timer.Start();$media.Play()})
try{$null=$w.ShowDialog()}finally{$timer.Stop();$media.Stop();$media.Close()}
$result=[pscustomobject]@{host=$env:COMPUTERNAME;sha256=$sha;api='WPF MediaElement shown in WPF window';opened=$state.opened;ended=$state.ended;width=$state.width;height=$state.height;durationSeconds=$state.duration;positionSamples=$state.positions;maxPositionSeconds=$state.nearEnd;windowVisible=$state.visible;playerVolume=0.25;muted=$false;error=$state.error;operatorObservationPending=$true;wallSeconds=$wall.Elapsed.TotalSeconds}
$json=$result|ConvertTo-Json -Compress
Set-Content -LiteralPath $ReceiptPath -Value $json -Encoding UTF8
Write-Output $json
if($state.error -or $state.ended -ne $Repeats -or $state.width -ne 1920 -or $state.height -ne 1080 -or [Math]::Abs($state.duration-$ExpectedDuration) -gt 0.15 -or !$state.visible -or $state.nearEnd -lt [Math]::Max(0,$ExpectedDuration-0.4)){throw 'Visible native player runtime gate did not complete'}
