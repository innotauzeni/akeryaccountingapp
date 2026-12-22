# Speaks each caption with the Windows voice and saves one WAV per caption: voice.ps1 <captions.json> <folder> [voice name]
param([string]$Captions, [string]$Folder, [string]$Voice = 'Microsoft Zira Desktop')
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try { $s.SelectVoice($Voice) } catch { }
$s.Rate = 0
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$items = Get-Content -Raw -Encoding UTF8 $Captions | ConvertFrom-Json
$i = 0
foreach ($c in $items) {
  $i++
  $s.SetOutputToWaveFile((Join-Path $Folder ('{0:D4}.wav' -f $i)), $fmt)
  $s.Speak([string]$c.text)
  $s.SetOutputToNull()
}
$s.Dispose()
