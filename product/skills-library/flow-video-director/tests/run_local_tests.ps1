<#
.SYNOPSIS
  Local tests for the Flow Video Director scripts. No Flow, no browser, no credits.

.DESCRIPTION
  Builds a synthetic 56-second "voice" (four tone bursts separated by pauses) and four synthetic clips,
  then runs the real scripts on them: audio analysis, clip planning, inspection, frame extraction, frame
  comparison, QA report, assembly. Needs python, ffmpeg and ffprobe on PATH; Pillow for the comparisons.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tests\run_local_tests.ps1
#>
[CmdletBinding()]
param([string]$WorkDir = (Join-Path ([IO.Path]::GetTempPath()) ("fvd-tests-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))), [switch]$Keep)

$ErrorActionPreference = 'Stop'
$scripts = Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts'
$script:results = @()
function Check([string]$name, [bool]$ok, [string]$detail = '') {
  $script:results += [pscustomobject]@{ Test = $name; Result = $(if ($ok) { 'PASS' } else { 'FAIL' }); Detail = $detail }
  Write-Host ("{0}  {1}  {2}" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name, $detail)
}
function Py { $out = & python -I @args; if ($LASTEXITCODE -ne 0) { throw ("python {0} failed (exit {1})" -f ($args -join ' '), $LASTEXITCODE) }; $out -join "`n" }
function FF { & ffmpeg -y -hide_banner -loglevel error @args; if ($LASTEXITCODE -ne 0) { throw "ffmpeg failed: $($args -join ' ')" } }

foreach ($tool in 'python', 'ffmpeg', 'ffprobe') { if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool not found on PATH" } }
New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
Write-Host "Working in $WorkDir"

try {
  # ---- planner unit tests
  $unit = cmd /c ("python -I `"{0}`" 2>&1" -f (Join-Path $PSScriptRoot 'test_plan_clips.py'))
  Check 'plan_clips unit tests' ($LASTEXITCODE -eq 0) (($unit | Select-Object -Last 1) -join '')

  # ---- synthetic voice: 13.4 | 0.6 | 14.2 | 0.6 | 13.0 | 0.6 | 13.6  = 56.0 s
  $voice = Join-Path $WorkDir 'voice.wav'
  FF -f lavfi -i 'sine=frequency=220:duration=13.4' -f lavfi -i 'anullsrc=r=44100:cl=mono:d=0.6' `
    -f lavfi -i 'sine=frequency=330:duration=14.2' -f lavfi -i 'anullsrc=r=44100:cl=mono:d=0.6' `
    -f lavfi -i 'sine=frequency=262:duration=13.0' -f lavfi -i 'anullsrc=r=44100:cl=mono:d=0.6' `
    -f lavfi -i 'sine=frequency=294:duration=13.6' `
    -filter_complex '[0][1][2][3][4][5][6]concat=n=7:v=0:a=1[a]' -map '[a]' -ar 44100 -ac 1 $voice
  $voiceHash = (Get-FileHash -LiteralPath $voice).Hash

  # ---- analyze_audio
  $audioJson = Join-Path $WorkDir 'audio.json'
  Py (Join-Path $scripts 'analyze_audio.py') $voice --json $audioJson | Out-Null
  $audio = Get-Content -LiteralPath $audioJson -Raw | ConvertFrom-Json
  Check 'analyze_audio: duration' ([math]::Abs($audio.duration_seconds - 56.0) -lt 0.05) "$($audio.duration_seconds) s"
  $cuts = @($audio.cut_candidates | ForEach-Object { $_.time })
  $expected = 13.7, 28.5, 42.1
  $cutsOk = ($cuts.Count -eq 3)
  if ($cutsOk) { for ($i = 0; $i -lt 3; $i++) { if ([math]::Abs($cuts[$i] - $expected[$i]) -gt 0.15) { $cutsOk = $false } } }
  Check 'analyze_audio: three pauses at the right times' $cutsOk ($cuts -join ', ')

  # ---- plan_clips on the measured pauses, Omni 1.2 limits
  $planJson = Join-Path $WorkDir 'plan.json'
  Py (Join-Path $scripts 'plan_clips.py') --audio-json $audioJson --min 3 --max 15 --credits-per-second 3 --json $planJson | Out-Null
  $plan = Get-Content -LiteralPath $planJson -Raw | ConvertFrom-Json
  $rec = $plan.recommended
  Check 'plan_clips: four clips, cuts in pauses' ($rec.clips -eq 4 -and $rec.cuts_verified_in_pauses) ("generate " + ($rec.generate_seconds -join '+'))
  Check 'plan_clips: every clip within 3..15 s' (@($rec.generate_seconds | Where-Object { $_ -lt 3 -or $_ -gt 15 }).Count -eq 0)
  # three pauses allow exactly one pause-respecting split; the comparison of several is covered by the unit tests
  Check 'plan_clips: recommendation explains itself' (@($plan.notes | Where-Object { $_ -like 'Recommended:*' }).Count -eq 1) (@($plan.notes)[0])

  # ---- synthetic clips, each as long as the plan says to generate, with their own (to be discarded) sound
  $clips = @()
  for ($i = 0; $i -lt $rec.clips; $i++) {
    $clip = Join-Path $WorkDir ("clip{0:d2}.mp4" -f ($i + 1))
    FF -f lavfi -i ("testsrc2=size=640x360:rate=24:duration={0}" -f $rec.generate_seconds[$i]) `
      -f lavfi -i ("sine=frequency=880:duration={0}" -f $rec.generate_seconds[$i]) `
      '-c:v' libx264 -preset ultrafast -pix_fmt yuv420p '-c:a' aac -shortest $clip
    $clips += $clip
  }

  # ---- inspect_video
  $insp = Py (Join-Path $scripts 'inspect_video.py') $clips[0] | ConvertFrom-Json
  Check 'inspect_video: size, ratio, fps' ($insp.video.width -eq 640 -and $insp.video.aspect_ratio -eq '16:9' -and [math]::Abs($insp.video.fps - 24) -lt 0.01) "$($insp.video.width)x$($insp.video.height) $($insp.video.aspect_ratio) $($insp.video.fps) fps"
  Check 'inspect_video: duration' ([math]::Abs($insp.duration_seconds - $rec.generate_seconds[0]) -lt 0.1) "$($insp.duration_seconds) s"

  # ---- extract_frames
  $frames = Join-Path $WorkDir 'frames'
  $ex = Py (Join-Path $scripts 'extract_frames.py') $clips[0] --out $frames --count 4 | ConvertFrom-Json
  $allThere = (@($ex.frames | Where-Object { -not (Test-Path -LiteralPath $_.path) }).Count -eq 0)
  Check 'extract_frames: first, last and in-between frames' ($allThere -and @($ex.frames).Count -eq 4) "$(@($ex.frames).Count) frames"
  Py (Join-Path $scripts 'extract_frames.py') $clips[1] --out $frames | Out-Null

  # ---- compare_frames
  $first = Join-Path $frames 'clip01_first.png'; $last = Join-Path $frames 'clip01_last.png'
  $same = Py (Join-Path $scripts 'compare_frames.py') $first $first | ConvertFrom-Json
  Check 'compare_frames: identical frames' ($same.mean_abs_channel_diff -eq 0 -and $same.reading -eq 'very close')
  $diff = Py (Join-Path $scripts 'compare_frames.py') $first $last | ConvertFrom-Json
  Check 'compare_frames: different frames measure as different' ($diff.mean_abs_channel_diff -gt 1) "diff $($diff.mean_abs_channel_diff)"
  $crop = Py (Join-Path $scripts 'compare_frames.py') $first $last --crop '0.5,0,0.5,0.5' | ConvertFrom-Json
  Check 'compare_frames: crop region' ($crop.compared_sizes.a[0] -eq 320 -and $crop.compared_sizes.a[1] -eq 180)

  # ---- qa_report
  $qa = Join-Path $WorkDir 'qa\clip02.md'
  $r = Py (Join-Path $scripts 'qa_report.py') $clips[1] --clip-id clip02 --expected-duration $rec.generate_seconds[1] --ratio '16:9' --reference $first --previous $clips[0] --out $qa | ConvertFrom-Json
  Check 'qa_report: measured checks pass, visual checks left for review' ($r.overall -eq 'NEEDS REVIEW' -and (Test-Path -LiteralPath $qa))
  $md = Get-Content -LiteralPath $qa -Raw
  Check 'qa_report: never pre-fills PASS for visual criteria' (-not ($md -match '\| Lip sync \| PASS'))
  $bad = Py (Join-Path $scripts 'qa_report.py') $clips[1] --clip-id clip02 --expected-duration 5 --out (Join-Path $WorkDir 'qa\bad.md') | ConvertFrom-Json
  Check 'qa_report: wrong duration is FAIL' ($bad.overall -eq 'FAIL')

  # ---- assemble_video.ps1: trim each clip to its audio segment, original audio on top
  $final = Join-Path $WorkDir 'final\video.mp4'
  $asm = & (Join-Path $scripts 'assemble_video.ps1') -Clips $clips -Durations ([double[]]@($rec.audio_segments)) -Audio $voice -Out $final | Out-String | ConvertFrom-Json
  Check 'assemble: duration equals the recording' ($asm.duration_ok -and [math]::Abs($asm.video_seconds - 56.0) -lt 0.1) "video $($asm.video_seconds) s, audio $($asm.audio_seconds) s"
  Check 'assemble: audio and picture the same length' $asm.av_length_ok "difference $($asm.audio_minus_video_seconds) s"
  Check 'assemble: covers the whole recording' $asm.covers_whole_audio
  Check 'assemble: original audio file untouched' ((Get-FileHash -LiteralPath $voice).Hash -eq $voiceHash)
  # the delivered sound must be the 220 Hz "voice", not the clips' 880 Hz: compare loudness in the two bands
  $band = {
    param($f)
    # ffmpeg reports on stderr; go through cmd so Windows PowerShell 5.1 does not treat that as an error
    $o = cmd /c ('ffmpeg -hide_banner -nostats -t 10 -i "{0}" -af "bandpass=f={1}:width_type=h:w=40,volumedetect" -f null - 2>&1' -f $final, $f)
    (($o | Select-String 'mean_volume' | Select-Object -First 1) -replace '.*mean_volume:\s*(-?[\d.]+) dB.*', '$1')
  }
  $v220 = [double](& $band 220); $v880 = [double](& $band 880)
  Check 'assemble: delivered audio is the original, generated audio dropped' ($v220 - $v880 -gt 20) "220 Hz $v220 dB vs 880 Hz $v880 dB"

  # ---- assemble refuses a clip shorter than its audio segment
  $refused = $false
  try { & (Join-Path $scripts 'assemble_video.ps1') -Clips $clips[0] -Durations 30 -Audio $voice -Out (Join-Path $WorkDir 'final\bad.mp4') | Out-Null } catch { $refused = $true }
  Check 'assemble: refuses a clip shorter than its segment' $refused

  # ---- single-clip preview against its part of the audio
  $prev = Join-Path $WorkDir 'qa\clip02_preview.mp4'
  $p = & (Join-Path $scripts 'assemble_video.ps1') -Clips $clips[1] -Durations $rec.audio_segments[1] -Audio $voice -AudioStart $rec.audio_segments[0] -Out $prev | Out-String | ConvertFrom-Json
  Check 'assemble: single-clip preview' ($p.duration_ok -and $p.av_length_ok) "$($p.video_seconds) s"
}
catch {
  Check 'test run completed' $false $_.Exception.Message
}
finally {
  if (-not $Keep) { Remove-Item -LiteralPath $WorkDir -Recurse -Force -ErrorAction SilentlyContinue }
}

$failed = @($script:results | Where-Object { $_.Result -eq 'FAIL' }).Count
Write-Host ("`n{0} passed, {1} failed" -f ($script:results.Count - $failed), $failed)
if ($failed -gt 0) { exit 1 }
