# まなびの専用アプリ(iPhone・iPad)を入れる。いちばん新しい manabi.ipa を取ってきて、Sideloadly で開く
#   Apple ID を入れて Start を押すのは、開いた Sideloadly の窓で自分でする(この台本は読まない・残さない)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $here = Split-Path -Parent $MyInvocation.MyCommand.Path
  $exe = Join-Path $env:LOCALAPPDATA 'Sideloadly\sideloadly.exe'
  if (-not (Test-Path $exe)) { throw 'Sideloadly が見つかりません(ひきがたりを入れたときのソフトです)' }
  $new = Join-Path $here 'manabi.new'
  $ipa = Join-Path $here 'manabi.ipa'
  Write-Host 'まなびの新しい版を取ってきています…'
  Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/neitianguang209-oss/manabi/releases/download/ios/manabi.ipa' -OutFile $new
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $z = [IO.Compression.ZipFile]::OpenRead($new)
  try { $ok = [bool]($z.Entries | Where-Object { $_.FullName -eq 'Payload/Manabi.app/Info.plist' }) } finally { $z.Dispose() }
  if (-not $ok) { throw '取ってきたファイルが、まなびのアプリではありませんでした' }
  Move-Item -Force -LiteralPath $new -Destination $ipa
  Start-Process $exe -ArgumentList ('"' + $ipa + '"')
  Write-Host 'Sideloadly を開きました。iPhone をケーブルでつないで、Start を押してください。'
} catch {
  Write-Host ('止まりました: ' + $_.Exception.Message)
  exit 1
}
