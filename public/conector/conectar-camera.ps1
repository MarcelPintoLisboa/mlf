# Conector de câmera da Comunidade MLF.
# Roda em um computador ligado na mesma rede da câmera: converte o vídeo e o entrega ao site
# por um túnel seguro, sem abrir portas no roteador. A senha da câmera não sai deste computador.
param(
  [string]$Codigo = $env:MLF_CODIGO,
  [string]$Api = $env:MLF_API,
  [string]$Chave = $env:MLF_CHAVE,
  [string]$Rtsp = '',        # endereço completo da câmera, para pular as perguntas
  [string]$UrlPublica = '',  # endereço https próprio, para quem não quer o túnel gratuito
  [string]$Pasta = (Join-Path $env:LOCALAPPDATA 'MLF-Camera'),
  [int]$Porta = 18888,
  [switch]$Automatico        # iniciado com o Windows, sem perguntas
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$arquivoConfig = Join-Path $Pasta 'config.json'
$atalho = Join-Path ([Environment]::GetFolderPath('Startup')) 'MLF Camera.lnk'
$script:processos = @{}

function Protect-Texto([string]$t) { ConvertTo-SecureString $t -AsPlainText -Force | ConvertFrom-SecureString }
function Unprotect-Texto([string]$t) { (New-Object Management.Automation.PSCredential 'x', (ConvertTo-SecureString $t)).GetNetworkCredential().Password }

function Invoke-Sistema([string]$funcao, [hashtable]$dados) {
  $corpo = [Text.Encoding]::UTF8.GetBytes(($dados | ConvertTo-Json -Compress))
  try {
    Invoke-RestMethod -Method Post -Uri "$Api/rest/v1/rpc/$funcao" -Headers @{ apikey = $Chave } `
      -ContentType 'application/json; charset=utf-8' -Body $corpo -TimeoutSec 20
  } catch {
    $texto = $_.Exception.Message
    $resposta = $_.ErrorDetails.Message
    if (-not $resposta -and $_.Exception.Response) {
      # O PowerShell do Windows nem sempre preenche ErrorDetails; o corpo continua na resposta.
      $fluxo = $_.Exception.Response.GetResponseStream()
      if ($fluxo.CanSeek) { $fluxo.Position = 0 }
      $resposta = (New-Object IO.StreamReader $fluxo, ([Text.Encoding]::UTF8)).ReadToEnd()
    }
    if ($resposta) { try { $texto = ($resposta | ConvertFrom-Json).message } catch {} }
    throw $texto
  }
}

function Get-Programa([string]$nome, [string]$url, [string]$hash) {
  $destino = Join-Path $Pasta $nome
  if ((Test-Path $destino) -and (Get-FileHash $destino -Algorithm SHA256).Hash -eq $hash) { return $destino }
  Write-Host "Baixando $nome..."
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $destino
  if ((Get-FileHash $destino -Algorithm SHA256).Hash -ne $hash) {
    Remove-Item $destino -Force
    throw "O arquivo $nome veio diferente do esperado e foi descartado. Tente de novo."
  }
  $destino
}

function Find-Cameras {
  # Procura aparelhos com a porta de vídeo (554) aberta na rede local deste computador.
  $rede = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.IPv4Address } | Select-Object -First 1
  if (-not $rede) { return @() }
  $base = ($rede.IPv4Address[0].IPAddress -split '\.')[0..2] -join '.'
  $tentativas = foreach ($n in 1..254) {
    $c = New-Object Net.Sockets.TcpClient
    [pscustomobject]@{ Ip = "$base.$n"; Cliente = $c; Tarefa = $c.ConnectAsync("$base.$n", 554) }
  }
  Start-Sleep -Milliseconds 2000
  foreach ($t in $tentativas) {
    if ($t.Tarefa.Status -eq 'RanToCompletion') { $t.Ip }
    $t.Cliente.Close()
  }
}

function Read-Camera {
  Write-Host "`nMarca da câmera ou do gravador (DVR):"
  Write-Host '  1  Intelbras ou Dahua'
  Write-Host '  2  Hikvision ou HiLook'
  Write-Host '  3  TP-Link Tapo'
  Write-Host '  4  Outra (tenho o endereço rtsp://)'
  do { $marca = Read-Host 'Digite o número' } until ($marca -match '^[1-4]$')
  if ($marca -eq '4') {
    do { $r = (Read-Host 'Cole o endereço completo, com usuário e senha').Trim() } until ($r -match '^rtsps?://.+')
    return $r
  }
  Write-Host 'Procurando câmeras na rede...'
  $achadas = @(Find-Cameras)
  for ($i = 0; $i -lt $achadas.Count; $i++) { Write-Host "  $($i + 1)  $($achadas[$i])" }
  if (-not $achadas.Count) { Write-Host 'Nenhuma encontrada automaticamente.' }
  do {
    $ip = (Read-Host 'Digite o número da lista ou o IP da câmera').Trim()
    if ($ip -match '^\d{1,3}$' -and [int]$ip -ge 1 -and [int]$ip -le $achadas.Count) { $ip = $achadas[[int]$ip - 1] }
  } until ($ip -match '^\d{1,3}(\.\d{1,3}){3}$')
  $usuario = [Uri]::EscapeDataString((Read-Host 'Usuário da câmera').Trim())
  $segura = Read-Host 'Senha da câmera' -AsSecureString
  $senha = [Uri]::EscapeDataString((New-Object Management.Automation.PSCredential 'x', $segura).GetNetworkCredential().Password)
  $canal = 1
  if ($marca -ne '3') {
    $lido = Read-Host 'Canal, se for um gravador (Enter = 1)'
    if ($lido -match '^\d{1,2}$') { $canal = [int]$lido }
  }
  # Usa a imagem secundária: mais leve para a internet do prédio e quase sempre em H.264.
  $caminho = switch ($marca) {
    '1' { "cam/realmonitor?channel=$canal&subtype=1" }
    '2' { "Streaming/Channels/${canal}02" }
    '3' { 'stream2' }
  }
  "rtsp://${usuario}:${senha}@${ip}:554/$caminho"
}

function Start-Programa([string]$nome, [string]$exe, [string]$argumentos) {
  Stop-Programa $nome
  $script:processos[$nome] = Start-Process $exe $argumentos -WorkingDirectory $Pasta -NoNewWindow -PassThru `
    -RedirectStandardOutput (Join-Path $Pasta "$nome.log") -RedirectStandardError (Join-Path $Pasta "$nome-erros.log")
}
function Stop-Programa([string]$nome) {
  $p = $script:processos[$nome]
  if ($p -and -not $p.HasExited) { $p.Kill(); [void]$p.WaitForExit(5000) }
}
function Test-Programa([string]$nome) { $script:processos[$nome] -and -not $script:processos[$nome].HasExited }

function Test-Video([string]$endereco) {
  # curl porque o vídeo responde com um redirecionamento, e o PowerShell perde a senha ao segui-lo.
  & curl.exe -fsL -m 15 -o NUL -u "moradores:$script:senhaVideo" $endereco
  $LASTEXITCODE -eq 0
}

function Start-Video([string]$origem) {
  # Só este computador alcança o conversor; quem assiste passa pelo túnel e precisa da senha.
  @"
logLevel: info
authInternalUsers:
  - user: moradores
    pass: $script:senhaVideo
    permissions:
      - action: read
        path: camera
rtsp: no
rtmp: no
webrtc: no
srt: no
moq: no
hls: yes
hlsAddress: 127.0.0.1:$Porta
hlsVariant: fmp4
hlsSegmentDuration: 2s
hlsAlwaysRemux: yes
paths:
  camera:
    rtspTransport: tcp
"@ | Set-Content (Join-Path $Pasta 'mediamtx.yml') -Encoding ASCII
  $env:MTX_PATHS_CAMERA_SOURCE = $origem # por variável, para a senha da câmera não ficar em arquivo
  try { Start-Programa 'video' (Join-Path $Pasta 'mediamtx.exe') 'mediamtx.yml' }
  finally { Remove-Item Env:MTX_PATHS_CAMERA_SOURCE }
  foreach ($i in 1..12) {
    Start-Sleep 2
    if (Test-Video "http://127.0.0.1:$Porta/camera/index.m3u8") { return $true }
  }
  $false
}

function Show-ErroVideo {
  Write-Host "`nNão consegui abrir o vídeo da câmera. Confira IP, usuário, senha e canal." -ForegroundColor Yellow
  Get-Content (Join-Path $Pasta 'video.log') -ErrorAction SilentlyContinue | Where-Object { $_ -match 'ERR|WAR|source' } |
    Select-Object -Last 3 | ForEach-Object { Write-Host "  $($_ -replace '//[^@/ ]+@', '//')" }
}

function Start-Tunel {
  if ($UrlPublica) { return $UrlPublica.TrimEnd('/') }
  Start-Programa 'tunel' (Join-Path $Pasta 'cloudflared.exe') "tunnel --no-autoupdate --url http://127.0.0.1:$Porta"
  foreach ($i in 1..30) {
    Start-Sleep 1
    $log = Get-Content (Join-Path $Pasta 'tunel-erros.log') -Raw -ErrorAction SilentlyContinue
    if ($log -match 'https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com') { return $Matches[0] }
  }
  throw 'O túnel não abriu. Confira a internet deste computador.'
}

$trava = New-Object Threading.Mutex $false, 'Local\MLF-Camera'
if (-not $trava.WaitOne(0)) { Write-Host 'O conector já está aberto neste computador.'; return }
try {
  Write-Host 'Conector de câmera - Comunidade MLF' -ForegroundColor Green
  New-Item -ItemType Directory -Force $Pasta | Out-Null
  $config = if (Test-Path $arquivoConfig) { Get-Content $arquivoConfig -Raw | ConvertFrom-Json }
  if ($config -and -not $Codigo) { $Api = $config.api; $Chave = $config.chave }
  if (-not $Api -or -not $Chave) { throw 'Baixe o conector pelo site, em Gestão > Câmeras.' }

  $zip = Get-Programa 'mediamtx.zip' 'https://github.com/bluenviron/mediamtx/releases/download/v1.23.0/mediamtx_v1.23.0_windows_amd64.zip' `
    '4bd2a2d5347c9644faa1479aacfb6bd7d376870f4b27a60de829ac8d3c5a1534'
  Expand-Archive $zip $Pasta -Force
  if (-not $UrlPublica) {
    [void](Get-Programa 'cloudflared.exe' 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe' `
      '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264')
  }

  $bytes = New-Object byte[] 18
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $script:senhaVideo = [Convert]::ToBase64String($bytes) -replace '[+/=]', 'x'

  if ($Codigo) {
    # Primeiro garante que a câmera abre; só depois gasta o código, que vale uma vez.
    while ($true) {
      $origem = if ($Rtsp) { $Rtsp } else { Read-Camera }
      Write-Host 'Abrindo o vídeo da câmera...'
      if (Start-Video $origem) { break }
      Show-ErroVideo
      if ($Rtsp) { throw 'Não foi possível conectar a câmera.' }
    }
    $token = Invoke-Sistema 'mlf_parear_camera' @{ p_codigo = $Codigo }
    @{ api = $Api; chave = $Chave; token = (Protect-Texto $token); origem = (Protect-Texto $origem) } |
      ConvertTo-Json | Set-Content $arquivoConfig -Encoding ASCII
    if (-not $Rtsp) {
      $s = (New-Object -ComObject WScript.Shell).CreateShortcut($atalho)
      $s.TargetPath = 'powershell.exe'
      $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Automatico"
      $s.WindowStyle = 7
      $s.Save()
    }
  } else {
    if (-not $config) { throw 'Gere um código em Gestão > Câmeras e baixe o conector por lá.' }
    $token = Unprotect-Texto $config.token
    $origem = Unprotect-Texto $config.origem
    while (-not (Start-Video $origem)) { Show-ErroVideo; Write-Host 'Nova tentativa em 30 segundos.'; Start-Sleep 30 }
  }
  if (Select-String -Path (Join-Path $Pasta 'video.log') -Pattern 'H265' -Quiet) {
    Write-Host 'Aviso: a câmera envia H.265, que nem todo celular reproduz. Mude a imagem secundária para H.264.' -ForegroundColor Yellow
  }

  $url = $null; $falhas = 0; $avisou = $false
  while ($true) {
    try {
      if (-not (Test-Programa 'video')) { [void](Start-Video $origem) }
      if (-not $url -or $falhas -ge 3 -or (-not $UrlPublica -and -not (Test-Programa 'tunel'))) { $url = Start-Tunel; $falhas = 0; Start-Sleep 5 }
      if (Test-Video "$url/camera/index.m3u8") { $falhas = 0 } else { $falhas++ }
      if ($falhas -eq 0) {
        [void](Invoke-Sistema 'mlf_publicar_camera' @{ p_token = $token; p_url = "$url/camera/index.m3u8"; p_usuario = 'moradores'; p_senha = $script:senhaVideo })
        if (-not $avisou) {
          Write-Host "`nCâmera conectada! Ela já aparece no site." -ForegroundColor Green
          Write-Host 'Deixe este computador ligado e esta janela aberta (pode minimizar).'
          Write-Host 'O conector volta sozinho quando alguém entrar no Windows.'
          $avisou = $true
        }
      }
    } catch {
      if ("$_" -match 'CONECTOR_REMOVIDO') {
        Remove-Item $arquivoConfig, $atalho -Force -ErrorAction SilentlyContinue
        Write-Host 'Esta câmera foi excluída na Gestão. O conector foi desligado.'
        break
      }
      Write-Host "$(Get-Date -Format HH:mm) $_ Nova tentativa em instantes." -ForegroundColor Yellow
    }
    Start-Sleep $(if ($falhas) { 10 } else { 60 })
  }
} catch {
  Write-Host "`n$_" -ForegroundColor Red
  $global:LASTEXITCODE = 1
} finally {
  foreach ($n in @($script:processos.Keys)) { Stop-Programa $n }
  $trava.ReleaseMutex()
}
