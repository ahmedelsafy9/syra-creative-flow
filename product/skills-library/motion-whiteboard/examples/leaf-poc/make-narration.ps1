param([string]$Out)
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = $s.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }
Write-Output ("voices: " + ($v -join ', '))
if ($v -contains 'Microsoft Zira Desktop') { $s.SelectVoice('Microsoft Zira Desktop') }
$s.Rate = 1
$s.SetOutputToWaveFile($Out)
$text = @(
  'Every green leaf is a tiny kitchen.',
  'Inside it, packed layers of cells hold chloroplasts, the green engines that catch sunlight.',
  'Light comes in from the sun. Water rises from the roots. Carbon dioxide enters from the air. Out come sugar and oxygen.',
  'Scientists write it as one equation. And in Arabic, it is called the building of light.',
  'So the next time you see a leaf, remember: it is cooking with sunlight.'
) -join ' '
$s.Speak($text)
$s.Dispose()
Write-Output 'done'
