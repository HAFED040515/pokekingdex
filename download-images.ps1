# Download image files from the complete dex.
$root = (Get-ChildItem -Path 'C:\Users\86187\Desktop' -Directory -Recurse -Filter 'PokemonDex' | Select-Object -First 1).FullName
$dataPath = Join-Path $root 'all-pokemon-data.js'
$imageDir = Join-Path $root 'images'
New-Item -ItemType Directory -Path $imageDir -Force | Out-Null

$raw = Get-Content -LiteralPath $dataPath -Raw -Encoding UTF8
$start = $raw.IndexOf('[')
$end = $raw.LastIndexOf(']')
$pokemon = $raw.Substring($start, $end - $start + 1) | ConvertFrom-Json
$ids = $pokemon.id | ForEach-Object { $number = [int]($_ -replace '^0+', ''); if ($number -ge 1 -and $number -le 1025) { $number } } | Sort-Object -Unique

$total = $ids.Count
$current = 0
foreach ($id in $ids) {
  $current++
  $file = Join-Path $imageDir (('{0:D3}.png' -f $id))
  if (Test-Path $file) { continue }
  $url = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/$id.png"
  Invoke-WebRequest -Uri $url -OutFile $file -UseBasicParsing -ErrorAction SilentlyContinue
  Write-Progress -Activity 'Downloading images' -Status "$current / $total" -PercentComplete (($current / $total) * 100)
}
Write-Progress -Activity 'Downloading images' -Completed
Write-Output ('Image directory: {0}' -f $imageDir)
