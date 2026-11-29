<#
.SYNOPSIS
  Join generated clips, lay the ORIGINAL audio over them, and verify the result.

.DESCRIPTION
  Each clip is trimmed to the length of its audio segment, scaled to one size and frame rate, and the
  clips are joined by re-encoding (clips from different generations rarely share exact parameters, so
  stream copy is not used). The audio of the generated clips is dropped; the original recording is the
  only sound in the output. The original file is only read.

  Works in Windows PowerShell 5.1 and PowerShell 7. Needs ffmpeg and ffprobe on PATH.

.EXAMPLE
  .\assemble_video.ps1 -Clips renders\c1.mp4,renders\c2.mp4,renders\c3.mp4,renders\c4.mp4 `
      -Durations 13.62,14.91,12.80,14.67 -Audio audio\voice.wav -Out final\video.mp4

.EXAMPLE
  # One clip against its part of the audio, to judge lip sync before going on
  .\assemble_video.ps1 -Clips renders\c2.mp4 -Durations 14.91 -Audio audio\voice.wav -AudioStart 13.62 -Out qa\c2_preview.mp4
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string[]]$Clips,
  # Seconds of each clip to keep, in order (the audio segment lengths). Omit to keep every clip whole.
  [double[]]$Durations,
  [Parameter(Mandatory = $true)][string]$Audio,
  [Parameter(Mandatory = $true)][string]$Out,
  # Where in the audio the first clip starts (for single-clip previews)
  [double]$AudioStart = 0,
  [int]$Width = 0,
  [int]$Height = 0,
  [double]$Fps = 0,
  [int]$Crf = 18,
  # Largest audio/video length difference accepted, in seconds
  [double]$Tolerance = 0.10
)

$ErrorActionPreference = 'Stop'
$inv = [System.Globalization.CultureInfo]::InvariantCulture
function N([double]$v) { $v.ToString('0.###', $inv) }

foreach ($tool in 'ffmpeg', 'ffprobe') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool not found. Install FFmpeg and add it to PATH." }
}
foreach ($f in @($Clips) + $Audio) { if (-not (Test-Path -LiteralPath $f)) { throw "Not found: $f" } }
if ($Durations -and $Durations.Count -ne $Clips.Count) { throw "-Durations needs one value per clip ($($Clips.Count)), got $($Durations.Count)." }
if ((Resolve-Path -LiteralPath $Audio).Path -eq [IO.Path]::GetFullPath($Out)) { throw "-Out must not be the original audio file." }

function Probe([string]$path) {
  $json = & ffprobe -v error -show_entries 'format=duration:stream=codec_type,width,height,avg_frame_rate,duration' -of json $path
  if ($LASTEXITCODE -ne 0) { throw "ffprobe failed on $path" }
  $o = ($json -join "`n") | ConvertFrom-Json
  $v = $o.streams | Where-Object { $_.codec_type -eq 'video' } | Select-Object -First 1
  $a = $o.streams | Where-Object { $_.codec_type -eq 'audio' } | Select-Object -First 1
  $fps = 0.0
  if ($v -and $v.avg_frame_rate -match '^(\d+)/(\d+)$' -and [double]$Matches[2] -ne 0) { $fps = [double]$Matches[1] / [double]$Matches[2] }
  [pscustomobject]@{
    Path     = $path
    Duration = [double]::Parse($o.format.duration, $inv)
    Width    = if ($v) { [int]$v.width } else { 0 }
    Height   = if ($v) { [int]$v.height } else { 0 }
    Fps      = $fps
    HasVideo = [bool]$v
    HasAudio = [bool]$a
  }
}

$info = @($Clips | ForEach-Object { Probe $_ })
foreach ($i in $info) { if (-not $i.HasVideo) { throw "No video stream in $($i.Path)" } }
$audioInfo = Probe $Audio
if (-not $audioInfo.HasAudio) { throw "No audio stream in $Audio" }

# Output format: the first clip decides unless told otherwise
if ($Width -le 0) { $Width = $info[0].Width }
if ($Height -le 0) { $Height = $info[0].Height }
if ($Fps -le 0) { $Fps = if ($info[0].Fps -gt 0) { [math]::Round($info[0].Fps, 3) } else { 24 } }
$Width -= $Width % 2; $Height -= $Height % 2

$keep = @()
for ($k = 0; $k -lt $info.Count; $k++) {
  $want = if ($Durations) { $Durations[$k] } else { $info[$k].Duration }
  if ($want -gt $info[$k].Duration + 0.05) {
    throw ("Clip {0} is {1}s long but {2}s were asked of it: the picture would run out before the audio segment ends." -f ($k + 1), (N $info[$k].Duration), (N $want))
  }
  $keep += [math]::Min($want, $info[$k].Duration)
}
$videoTotal = ($keep | Measure-Object -Sum).Sum
$audioAvailable = $audioInfo.Duration - $AudioStart
$notes = @()
foreach ($i in $info) {
  if ($i.Width -ne $info[0].Width -or $i.Height -ne $info[0].Height) { $notes += "Clip sizes differ; all are scaled to ${Width}x${Height}." ; break }
}
if ([math]::Abs($videoTotal - $audioAvailable) -gt $Tolerance) {
  $notes += ("Picture ({0}s) and audio ({1}s) differ by more than {2}s; the output ends with the shorter one." -f (N $videoTotal), (N $audioAvailable), (N $Tolerance))
}

# Filter graph: trim, normalise and join the pictures
$parts = @(); $labels = ''
for ($k = 0; $k -lt $info.Count; $k++) {
  $parts += ("[{0}:v]trim=duration={1},setpts=PTS-STARTPTS,scale={2}:{3}:force_original_aspect_ratio=decrease,pad={2}:{3}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={4},format=yuv420p[v{0}]" -f $k, (N $keep[$k]), $Width, $Height, (N $Fps))
  $labels += "[v$k]"
}
$audioIndex = $info.Count
$parts += ("{0}concat=n={1}:v=1:a=0[vout]" -f $labels, $info.Count)
$parts += ("[{0}:a]atrim=start={1}:duration={2},asetpts=PTS-STARTPTS[aout]" -f $audioIndex, (N $AudioStart), (N ([math]::Min($videoTotal, $audioAvailable))))
$graph = $parts -join ';'

$outDir = Split-Path -Parent ([IO.Path]::GetFullPath($Out))
if ($outDir) { New-Item -ItemType Directory -Force -Path $outDir | Out-Null }

$ffArgs = @('-y', '-hide_banner', '-loglevel', 'error')
foreach ($c in $Clips) { $ffArgs += @('-i', $c) }
$ffArgs += @('-i', $Audio, '-filter_complex', $graph, '-map', '[vout]', '-map', '[aout]',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', "$Crf", '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', $Out)
& ffmpeg @ffArgs
if ($LASTEXITCODE -ne 0) { throw "ffmpeg failed (exit $LASTEXITCODE)." }

# Verify what was written rather than what was asked for
$final = Probe $Out
$streams = (& ffprobe -v error -show_entries 'stream=codec_type,duration' -of json $Out) -join "`n" | ConvertFrom-Json
$vd = [double]::Parse((($streams.streams | Where-Object { $_.codec_type -eq 'video' } | Select-Object -First 1).duration), $inv)
$ad = [double]::Parse((($streams.streams | Where-Object { $_.codec_type -eq 'audio' } | Select-Object -First 1).duration), $inv)
$expected = [math]::Min($videoTotal, $audioAvailable)
$report = [ordered]@{
  output                    = (Resolve-Path -LiteralPath $Out).Path
  clips                     = $info.Count
  kept_seconds_per_clip     = @($keep | ForEach-Object { [math]::Round($_, 3) })
  width                     = $final.Width
  height                    = $final.Height
  fps                       = [math]::Round($final.Fps, 3)
  video_seconds             = [math]::Round($vd, 3)
  audio_seconds             = [math]::Round($ad, 3)
  audio_minus_video_seconds = [math]::Round($ad - $vd, 3)
  expected_seconds          = [math]::Round($expected, 3)
  original_audio_seconds    = [math]::Round($audioInfo.Duration, 3)
  audio_source              = 'original'
  duration_ok               = ([math]::Abs($vd - $expected) -le $Tolerance)
  av_length_ok              = ([math]::Abs($ad - $vd) -le $Tolerance)
  covers_whole_audio        = ($AudioStart -eq 0 -and [math]::Abs($vd - $audioInfo.Duration) -le $Tolerance)
  notes                     = @($notes)
  lip_sync                  = 'not checked by this script: watch the output'
}
$report | ConvertTo-Json -Depth 4
if (-not ($report.duration_ok -and $report.av_length_ok)) { exit 2 }
