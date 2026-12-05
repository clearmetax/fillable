$root = Split-Path -Parent $PSScriptRoot
function New-Hex {
  $b = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  -join ($b | ForEach-Object { $_.ToString('x2') })
}
$text = Get-Content -Raw (Join-Path $root '.env.example')
foreach ($name in 'POSTGRES_PASSWORD', 'CACHE_SECRET', 'RECEIPT_SIGNING_SEED') {
  $text = $text -replace "(?m)^$name=\r?$", "$name=$(New-Hex)"
}
[IO.File]::WriteAllText((Join-Path $root '.env'), $text, (New-Object Text.UTF8Encoding $false))
