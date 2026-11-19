param(
  [int]$Port = 8080,
  [int[]]$TcpPorts = @(3329, 9999),
  [string]$AuttranSid = '',
  [string]$AuttranCookie = '',
  [string]$AuttranUserId = '8',
  [string]$AuttranUsername = 'David.santos',
  [string]$AuttranCity = 'SANTARITATURISMO'
)

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Root = $PSScriptRoot
$SessionFile = Join-Path $Root 'auttran-session.json'

$SavedCfg = $null
if (Test-Path $SessionFile -PathType Leaf) {
  try { $SavedCfg = Get-Content $SessionFile -Raw | ConvertFrom-Json } catch {}
}

$InitSid      = if ($AuttranSid) { $AuttranSid } elseif ($SavedCfg.sid) { [string]$SavedCfg.sid } else { '' }
$InitUserId   = if ($PSBoundParameters.ContainsKey('AuttranUserId')) { $AuttranUserId } elseif ($SavedCfg.userid) { [string]$SavedCfg.userid } else { '8' }
$InitUsername = if ($PSBoundParameters.ContainsKey('AuttranUsername')) { $AuttranUsername } elseif ($SavedCfg.username) { [string]$SavedCfg.username } else { 'David.santos' }
$InitCity     = if ($PSBoundParameters.ContainsKey('AuttranCity')) { $AuttranCity } elseif ($SavedCfg.city) { [string]$SavedCfg.city } else { 'SANTARITATURISMO' }
$InitEnabled  = if ($AuttranSid) { $true } elseif ($SavedCfg -and $null -ne $SavedCfg.enabled) { [bool]$SavedCfg.enabled -and (-not [string]::IsNullOrWhiteSpace($InitSid)) } else { $false }

$State = [hashtable]::Synchronized(@{
  LiveUpdates   = [hashtable]::Synchronized(@{})
  TcpLogs       = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList))
  ActivePorts   = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList))
  AuttranConfig = [hashtable]::Synchronized(@{
    enabled     = $InitEnabled
    sid         = $InitSid
    cookie      = $AuttranCookie
    userid      = $InitUserId
    username    = $InitUsername
    city        = $InitCity
    intervalSec = 5
    lastSync    = ''
    lastError   = ''
    lastTotal   = 0
  })
})

function Add-ServerLog {
  param([string]$Level, [string]$Source, [string]$Message)
  $entry = @{
    ts      = (Get-Date).ToString('HH:mm:ss')
    level   = $Level
    source  = $Source
    message = $Message
  }
  [void]$State.TcpLogs.Insert(0, $entry)
  while ($State.TcpLogs.Count -gt 100) {
    $State.TcpLogs.RemoveAt($State.TcpLogs.Count - 1)
  }
}

function Parse-GpsPacket {
  param([string]$Line, [string]$SourcePort)
  $trimmed = $Line.Trim()
  if ([string]::IsNullOrWhiteSpace($trimmed)) { return $null }

  if ($trimmed.StartsWith('{')) {
    try {
      $obj = $trimmed | ConvertFrom-Json
      if ($obj.imei) { return $obj }
    } catch {}
  }

  if ($trimmed -match '^(ST\d+\w*);(\d{10,20});') {
    $parts = $trimmed.Split(';')
    if ($parts.Length -ge 12) {
      $latVal = $null; $lonVal = $null; $spdVal = 0; $satsVal = 12; $ignVal = 1
      for ($i = 2; $i -lt ($parts.Length - 1); $i++) {
        $p1 = $parts[$i].Replace(',', '.')
        $p2 = $parts[$i + 1].Replace(',', '.')
        $d1 = 0.0; $d2 = 0.0
        if ([double]::TryParse($p1, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$d1) -and
            [double]::TryParse($p2, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$d2)) {
          if ($d1 -lt -1 -and $d1 -gt -40 -and $d2 -lt -30 -and $d2 -gt -75) {
            $latVal = $d1; $lonVal = $d2
            if ($i + 2 -lt $parts.Length) { [void][double]::TryParse($parts[$i + 2].Replace(',', '.'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$spdVal) }
            if ($i + 4 -lt $parts.Length) { [void][int]::TryParse($parts[$i + 4], [ref]$satsVal) }
            break
          }
        }
      }
      if ($null -ne $latVal) {
        return [PSCustomObject]@{
          imei = $parts[1]; lat = $latVal; lon = $lonVal
          speed = [int][Math]::Round($spdVal); sats = $satsVal; ignicao = $ignVal; motor = $ignVal
        }
      }
    }
  }

  $sep = if ($trimmed.Contains(';')) { ';' } else { ',' }
  $cols = $trimmed.Split($sep)
  if ($cols.Length -ge 3 -and $cols[0] -match '^\d{14,16}$') {
    $latD = 0.0; $lonD = 0.0
    if ([double]::TryParse($cols[1].Replace(',', '.'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$latD) -and
        [double]::TryParse($cols[2].Replace(',', '.'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$lonD)) {
      $spd = if ($cols.Length -ge 4) { [int]$cols[3] } else { 0 }
      $ign = if ($cols.Length -ge 5) { [int]$cols[4] } else { 1 }
      return [PSCustomObject]@{ imei = $cols[0]; lat = $latD; lon = $lonD; speed = $spd; ignicao = $ign; motor = $ign }
    }
  }
  return $null
}

function Invoke-AuttranSync {
  param($SharedState)
  $cfg = $SharedState.AuttranConfig
  if (-not $cfg.enabled -or [string]::IsNullOrWhiteSpace($cfg.sid)) { return }

  try {
    $dc = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $url = "https://santaritaturismo.auttran.com/cdfmodules/statcarmoto.php?f=read&_dc=$dc"
    $form = @{
      op       = 'statcarmotomypost'
      sid      = $cfg.sid
      city     = $cfg.city
      userid   = $cfg.userid
      username = $cfg.username
      page     = '1'
      start    = '0'
      limit    = '100'
    }

    $headers = @{
      'Accept'           = '*/*'
      'Origin'           = 'https://santaritaturismo.auttran.com'
      'Referer'          = 'https://santaritaturismo.auttran.com/'
      'X-Requested-With' = 'XMLHttpRequest'
    }

    $webSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $hasIcsCookie = $false
    if (-not [string]::IsNullOrWhiteSpace($cfg.cookie)) {
      foreach ($pair in $cfg.cookie.Split(';')) {
        $kv = $pair.Trim().Split('=', 2)
        if ($kv.Length -eq 2 -and -not [string]::IsNullOrWhiteSpace($kv[0])) {
          $kName = $kv[0].Trim()
          if ($kName -like 'ICS*') { $hasIcsCookie = $true }
          try {
            $c = New-Object System.Net.Cookie($kName, $kv[1].Trim(), '/', 'santaritaturismo.auttran.com')
            $webSession.Cookies.Add($c)
          } catch {}
        }
      }
    }
    if (-not $hasIcsCookie -and -not [string]::IsNullOrWhiteSpace($cfg.sid)) {
      $icsName = "ICS$($cfg.city)"
      try {
        $webSession.Cookies.Add((New-Object System.Net.Cookie($icsName, $cfg.sid, '/', 'santaritaturismo.auttran.com')))
      } catch {}
    }

    $resp = Invoke-RestMethod -Uri $url -Method Post -Body $form -Headers $headers -WebSession $webSession -ContentType 'application/x-www-form-urlencoded; charset=UTF-8' -TimeoutSec 10
    if ($resp.success -and $resp.data) {
      $count = 0
      foreach ($row in $resp.data) {
        if (-not $row.imei -or [string]::IsNullOrWhiteSpace($row.lat) -or [string]::IsNullOrWhiteSpace($row.lon)) { continue }
        $latD = 0.0; $lonD = 0.0
        $okLat = [double]::TryParse(([string]$row.lat).Replace(',', '.'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$latD)
        $okLon = [double]::TryParse(([string]$row.lon).Replace(',', '.'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$lonD)
        if (-not ($okLat -and $okLon)) { continue }

        $odoKm = $null
        if ($row.odokm) {
          $odoD = 0.0
          if ([double]::TryParse(([string]$row.odokm).Replace(',', '.'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$odoD)) {
            $odoKm = [int][Math]::Round($odoD)
          }
        }

        $hdopD = 0.7
        if ($row.hdop) {
          [void][double]::TryParse(([string]$row.hdop).Replace(',', '.'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$hdopD)
        }

        $imei = [string]$row.imei
        $SharedState.LiveUpdates[$imei] = @{
          imei        = $imei
          idveic      = [string]$row.idveic
          carro       = [string]$row.frota
          lat         = $latD
          lon         = $lonD
          speed       = if ($row.veloc) { [int]$row.veloc } else { 0 }
          ignicao     = if ($row.IGN) { [int]$row.IGN } else { 0 }
          motor       = if ($row.MOTOR) { [int]$row.MOTOR } else { 0 }
          limpador    = if ($row.LIMPADOR) { [int]$row.LIMPADOR } else { 0 }
          porta       = if ($row.PORTA) { [int]$row.PORTA } else { 0 }
          sats        = if ($row.sats) { [int]$row.sats } else { 0 }
          hdop        = $hdopD
          odometro    = $odoKm
          cnx         = if ($row.logged) { [int]$row.logged } else { 0 }
          gps         = if ($row.gps) { [int]$row.gps } else { 0 }
          soq         = if ($row.sock_in_use) { [int]$row.sock_in_use } else { 1 }
          avl         = [string]$row.lcontato
          pos         = [string]$row.lpos
          cliente     = [string]$row.cliente
          linha       = [string]$row.linha
          tipo        = [string]$row.viagem
          passageiros = if ($row.qtpassag) { [int]$row.qtpassag } else { 0 }
          capac       = if ($row.capacidade) { [int]$row.capacidade } else { 0 }
          driver      = [string]$row.lmoto
          tstamp      = [string]$row.tstamp
          source      = 'Auttran Ao Vivo'
          receivedAt  = (Get-Date).ToString('HH:mm:ss')
        }
        $count++
      }
      $cfg.lastSync = (Get-Date).ToString('HH:mm:ss')
      $cfg.lastError = ''
      $cfg.lastTotal = $count
    } else {
      $msg = if ($resp.message) { [string]$resp.message } else { 'Sessão inválida ou expirada no Auttran (atualize o sid/Cookie)' }
      $cfg.lastError = $msg
      $SharedState.TcpLogs.Insert(0, @{ ts = (Get-Date).ToString('HH:mm:ss'); level = 'WARN'; source = 'AUTTRAN'; message = $msg }) | Out-Null
    }
  } catch {
    $cfg.lastError = $_.Exception.Message
    $SharedState.TcpLogs.Insert(0, @{ ts = (Get-Date).ToString('HH:mm:ss'); level = 'ERROR'; source = 'AUTTRAN'; message = $_.Exception.Message }) | Out-Null
  }
}

# Runspace Pool (Listeners TCP + Poller Auttran)
$RunspacePool = [runspacefactory]::CreateRunspacePool(1, 8)
$RunspacePool.Open()

# Poller periódico do Auttran (somente leitura POST statcarmoto.php?f=read)
$pollerPs = [powershell]::Create()
$pollerPs.RunspacePool = $RunspacePool
$syncFnText = "function Invoke-AuttranSync { ${function:Invoke-AuttranSync} }"
[void]$pollerPs.AddScript({
  param($SharedState, $FnDef)
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-Expression $FnDef
  while ($true) {
    if ($SharedState.AuttranConfig.enabled -and -not [string]::IsNullOrWhiteSpace($SharedState.AuttranConfig.sid)) {
      Invoke-AuttranSync -SharedState $SharedState
    }
    $waitMs = [Math]::Max(2000, [int]$SharedState.AuttranConfig.intervalSec * 1000)
    Start-Sleep -Milliseconds $waitMs
  }
})
[void]$pollerPs.AddArgument($State).AddArgument($syncFnText)
[void]$pollerPs.BeginInvoke()

# Listeners TCP para pacotes diretos por IMEI
foreach ($tPort in $TcpPorts) {
  try {
    $tcp = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $tPort)
    $tcp.Start()
    [void]$State.ActivePorts.Add($tPort)
    Add-ServerLog -Level 'NOTICE' -Source "TCP:$tPort" -Message "Receptor TCP ativo aguardando pacotes de IMEIs na porta $tPort"

    $ps = [powershell]::Create()
    $ps.RunspacePool = $RunspacePool
    [void]$ps.AddScript({
      param($Listener, $PortNum, $SharedState, $ParserDef)
      Invoke-Expression $ParserDef
      while ($true) {
        try {
          $client = $Listener.AcceptTcpClient()
          $stream = $client.GetStream()
          $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
          $line = $reader.ReadLine()
          $client.Close()

          if ($line) {
            $parsed = Parse-GpsPacket -Line $line -SourcePort $PortNum
            if ($parsed -and $parsed.imei) {
              $imei = [string]$parsed.imei
              $SharedState.LiveUpdates[$imei] = @{
                imei       = $imei
                lat        = [double]$parsed.lat
                lon        = [double]$parsed.lon
                speed      = if ($null -ne $parsed.speed) { [int]$parsed.speed } else { 0 }
                ignicao    = if ($null -ne $parsed.ignicao) { [int]$parsed.ignicao } else { 1 }
                motor      = if ($null -ne $parsed.motor) { [int]$parsed.motor } else { 1 }
                sats       = if ($null -ne $parsed.sats) { [int]$parsed.sats } else { 14 }
                hdop       = 0.6
                cnx        = 1
                gps        = 1
                avl        = '00:00:00'
                pos        = '00:00:01'
                source     = "TCP:$PortNum"
                receivedAt = (Get-Date).ToString('HH:mm:ss')
              }
              $SharedState.TcpLogs.Insert(0, @{
                ts = (Get-Date).ToString('HH:mm:ss'); level = 'NOTICE'; source = "TCP:$PortNum"
                message = "Pacote ao vivo IMEI $imei -> ($($parsed.lat), $($parsed.lon)) vel=$($parsed.speed) km/h"
              }) | Out-Null
            }
          }
        } catch {
          Start-Sleep -Milliseconds 150
        }
      }
    })
    $parserFnText = "function Parse-GpsPacket { ${function:Parse-GpsPacket} }"
    [void]$ps.AddArgument($tcp).AddArgument($tPort).AddArgument($State).AddArgument($parserFnText)
    [void]$ps.BeginInvoke()
  } catch {
    Add-ServerLog -Level 'WARN' -Source "TCP:$tPort" -Message "Porta TCP $tPort indisponível: $($_.Exception.Message)"
  }
}

$Listener = New-Object System.Net.HttpListener
$Prefix = "http://localhost:$Port/"
$Listener.Prefixes.Add($Prefix)
$Listener.Start()
Write-Host "SRT OpsMap servindo em $Prefix | Portas TCP: $($State.ActivePorts -join ', ') (Ctrl+C para encerrar)"

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
}

function Send-Json {
  param($Ctx, $Obj, [int]$StatusCode = 200)
  $json = $Obj | ConvertTo-Json -Depth 6
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $Ctx.Response.StatusCode = $StatusCode
  $Ctx.Response.ContentType = "application/json; charset=utf-8"
  $Ctx.Response.ContentLength64 = $bytes.Length
  $Ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $Ctx.Response.Close()
}

try {
  while ($Listener.IsListening) {
    $Ctx = $Listener.GetContext()
    $ReqPath = $Ctx.Request.Url.AbsolutePath

    if ($ReqPath -eq '/api/live' -and $Ctx.Request.HttpMethod -eq 'GET') {
      $updatesList = @($State.LiveUpdates.Values)
      Send-Json -Ctx $Ctx -Obj @{
        serverTime  = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
        activePorts = @($State.ActivePorts)
        liveCount   = $updatesList.Count
        auttran     = @{
          enabled   = [bool]$State.AuttranConfig.enabled
          hasSid    = (-not [string]::IsNullOrWhiteSpace($State.AuttranConfig.sid))
          username  = $State.AuttranConfig.username
          userid    = $State.AuttranConfig.userid
          city      = $State.AuttranConfig.city
          lastSync  = $State.AuttranConfig.lastSync
          lastError = $State.AuttranConfig.lastError
          lastTotal = $State.AuttranConfig.lastTotal
        }
        updates     = $updatesList
        logs        = @($State.TcpLogs | Select-Object -First 25)
      }
      continue
    }

    if ($ReqPath -eq '/api/auttran-sync') {
      try {
        if ($Ctx.Request.HttpMethod -eq 'POST') {
          $sr = New-Object System.IO.StreamReader($Ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
          $bText = $sr.ReadToEnd()
          if (-not [string]::IsNullOrWhiteSpace($bText)) {
            $bJson = $bText | ConvertFrom-Json
            if ($bJson.sid) { $State.AuttranConfig.sid = [string]$bJson.sid }
            if ($bJson.cookie) { $State.AuttranConfig.cookie = [string]$bJson.cookie }
          }
        }
        Invoke-AuttranSync -SharedState $State
        $updatesList = @($State.LiveUpdates.Values)
        Send-Json -Ctx $Ctx -Obj @{
          ok        = [string]::IsNullOrWhiteSpace($State.AuttranConfig.lastError)
          lastSync  = $State.AuttranConfig.lastSync
          lastTotal = $State.AuttranConfig.lastTotal
          lastError = $State.AuttranConfig.lastError
          updates   = $updatesList
        }
      } catch {
        Send-Json -Ctx $Ctx -StatusCode 502 -Obj @{ ok = $false; lastError = $_.Exception.Message }
      }
      continue
    }

    if ($ReqPath -eq '/api/auttran-config' -and $Ctx.Request.HttpMethod -eq 'POST') {
      try {
        $sr = New-Object System.IO.StreamReader($Ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
        $cfgReq = ($sr.ReadToEnd()) | ConvertFrom-Json
        if ($null -ne $cfgReq.sid)      { $State.AuttranConfig.sid = [string]$cfgReq.sid }
        if ($null -ne $cfgReq.cookie)   { $State.AuttranConfig.cookie = [string]$cfgReq.cookie }
        if ($cfgReq.userid)             { $State.AuttranConfig.userid = [string]$cfgReq.userid }
        if ($cfgReq.username)           { $State.AuttranConfig.username = [string]$cfgReq.username }
        if ($cfgReq.city)               { $State.AuttranConfig.city = [string]$cfgReq.city }
        if ($null -ne $cfgReq.enabled)  { $State.AuttranConfig.enabled = [bool]$cfgReq.enabled }

        if ($State.AuttranConfig.enabled) {
          Invoke-AuttranSync -SharedState $State
          Add-ServerLog -Level 'NOTICE' -Source 'AUTTRAN' -Message "Sincronização Auttran ativada (total=$($State.AuttranConfig.lastTotal), erro='$($State.AuttranConfig.lastError)')"
        } else {
          Add-ServerLog -Level 'NOTICE' -Source 'AUTTRAN' -Message 'Sincronização Auttran pausada pelo operador'
        }

        try {
          @{
            enabled  = [bool]$State.AuttranConfig.enabled
            sid      = $State.AuttranConfig.sid
            userid   = $State.AuttranConfig.userid
            username = $State.AuttranConfig.username
            city     = $State.AuttranConfig.city
          } | ConvertTo-Json | Set-Content -Path $SessionFile -Encoding UTF8
        } catch {}

        Send-Json -Ctx $Ctx -Obj @{
          ok        = [string]::IsNullOrWhiteSpace($State.AuttranConfig.lastError)
          enabled   = [bool]$State.AuttranConfig.enabled
          lastSync  = $State.AuttranConfig.lastSync
          lastTotal = $State.AuttranConfig.lastTotal
          lastError = $State.AuttranConfig.lastError
        }
      } catch {
        Send-Json -Ctx $Ctx -StatusCode 400 -Obj @{ ok = $false; lastError = $_.Exception.Message }
      }
      continue
    }

    if ($ReqPath -eq '/api/telemetry' -and $Ctx.Request.HttpMethod -eq 'POST') {
      try {
        $sr = New-Object System.IO.StreamReader($Ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
        $payload = ($sr.ReadToEnd()) | ConvertFrom-Json
        $items = if ($payload -is [System.Array]) { $payload } else { @($payload) }
        $accepted = 0
        foreach ($item in $items) {
          if ($item.imei -and $null -ne $item.lat -and $null -ne $item.lon) {
            $imei = [string]$item.imei
            $State.LiveUpdates[$imei] = @{
              imei       = $imei
              lat        = [double]$item.lat
              lon        = [double]$item.lon
              speed      = if ($null -ne $item.speed) { [int]$item.speed } else { 0 }
              ignicao    = if ($null -ne $item.ignicao) { [int]$item.ignicao } else { 1 }
              motor      = if ($null -ne $item.motor) { [int]$item.motor } else { 1 }
              sats       = if ($null -ne $item.sats) { [int]$item.sats } else { 15 }
              hdop       = 0.6
              cnx        = if ($null -ne $item.cnx) { [int]$item.cnx } else { 1 }
              gps        = if ($null -ne $item.gps) { [int]$item.gps } else { 1 }
              avl        = '00:00:00'
              pos        = '00:00:01'
              source     = 'HTTP:/api/telemetry'
              receivedAt = (Get-Date).ToString('HH:mm:ss')
            }
            Add-ServerLog -Level 'NOTICE' -Source 'API:TELEMETRY' -Message "Atualizado IMEI $imei -> ($($item.lat), $($item.lon)) vel=$($State.LiveUpdates[$imei].speed) km/h"
            $accepted++
          }
        }
        Send-Json -Ctx $Ctx -Obj @{ ok = $true; accepted = $accepted }
      } catch {
        Send-Json -Ctx $Ctx -StatusCode 400 -Obj @{ ok = $false; error = $_.Exception.Message }
      }
      continue
    }

    if ($ReqPath -eq '/api/here-tile' -and $Ctx.Request.HttpMethod -eq 'GET') {
      try {
        $qs = $Ctx.Request.QueryString
        $s = if ($qs['s'] -match '^[1-4]$') { $qs['s'] } else { '1' }
        $scheme = if ($qs['scheme'] -eq 'normal.traffic.night') { 'normal.traffic.night' } else { 'normal.traffic.day' }
        $z = [int]$qs['z']; $x = [int]$qs['x']; $y = [int]$qs['y']
        $tileUrl = "https://ts$s.amm.auttran.com/cacheserver.php?s=$s&base=traffic&type=traffictile&mapID=newest&scheme=$scheme&z=$z&x=$x&y=$y"
        $wc = New-Object System.Net.WebClient
        $wc.Headers.Add('Referer', 'https://santaritaturismo.auttran.com/')
        $imgBytes = $wc.DownloadData($tileUrl)
        $Ctx.Response.StatusCode = 200
        $Ctx.Response.ContentType = 'image/png'
        $Ctx.Response.Headers.Add('Cache-Control', 'public, max-age=120')
        $Ctx.Response.ContentLength64 = $imgBytes.Length
        $Ctx.Response.OutputStream.Write($imgBytes, 0, $imgBytes.Length)
        $Ctx.Response.Close()
      } catch {
        $Ctx.Response.StatusCode = 502
        $Ctx.Response.Close()
      }
      continue
    }

    if ($ReqPath -eq '/api/auth' -and $Ctx.Request.HttpMethod -eq 'POST') {
      try {
        $sr = New-Object System.IO.StreamReader($Ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
        $body = ($sr.ReadToEnd()) | ConvertFrom-Json
        $u = [string]$body.username.Trim().ToLower()
        $p = [string]$body.password.Trim()

        $isOk = ($u -eq 'santarita' -and ($p -eq 'santarita22' -or $p -eq 'santarita')) -or
                ($u -eq 'david.santos' -and ($p -eq 'santarita22' -or $p -eq 'santarita')) -or
                ($u -eq 'david' -and ($p -eq 'santarita22' -or $p -eq 'santarita')) -or
                ($u -eq 'admin' -and ($p -eq 'santarita22' -or $p -eq 'santarita'))

        if ($isOk) {
          Send-Json -Ctx $Ctx -Obj @{
            ok = $true
            token = "srt_local_$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())"
            user = @{
              username = $u
              role = 'admin'
            }
            source = 'local_server'
          }
        } else {
          Send-Json -Ctx $Ctx -StatusCode 401 -Obj @{
            ok = $false
            error = 'Usuário ou senha incorretos. Utilize santarita / santarita22'
          }
        }
      } catch {
        Send-Json -Ctx $Ctx -StatusCode 400 -Obj @{ ok = $false; error = $_.Exception.Message }
      }
      continue
    }

    if ($ReqPath -eq '/api/send-message' -and $Ctx.Request.HttpMethod -eq 'POST') {
      try {
        $sr = New-Object System.IO.StreamReader($Ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
        $body = ($sr.ReadToEnd()) | ConvertFrom-Json
        $imei = [string]$body.imei
        $carro = [string]$body.carro
        $msg = [string]$body.msg
        $alarme = if ($null -ne $body.alarme) { [string]$body.alarme } else { '1' }

        $sid = if ($State.AuttranConfig.sid) { $State.AuttranConfig.sid } else { 'b80d8b3595bf844d5eadfacdf66dd0f1' }
        $url = 'https://santaritaturismo.auttran.com/cdfmodules/statcarmoto.php?f=msg'
        $postData = "op=statcarmotomypost&sid=$sid&city=$($State.AuttranConfig.city)&userid=$($State.AuttranConfig.userid)&username=$($State.AuttranConfig.username)&imeis=$imei&msg=$([System.Uri]::EscapeDataString($msg))&alarme=$alarme"
        
        $req = [System.Net.HttpWebRequest]::Create($url)
        $req.Method = 'POST'
        $req.ContentType = 'application/x-www-form-urlencoded; charset=UTF-8'
        $req.UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
        $req.Referer = 'https://santaritaturismo.auttran.com/'
        $req.Headers.Add('Cookie', "ICS$($State.AuttranConfig.city)=$sid")
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($postData)
        $req.ContentLength = $bytes.Length
        $os = $req.GetRequestStream()
        $os.Write($bytes, 0, $bytes.Length)
        $os.Close()

        $resp = $req.GetResponse()
        $rs = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $respText = $rs.ReadToEnd()
        $rs.Close()
        $resp.Close()

        $respObj = $respText | ConvertFrom-Json
        Add-ServerLog -Level 'NOTICE' -Source 'MSG:DISPATCH' -Message "Mensagem para Carro $carro (IMEI $imei): '$msg' -> Status: $($respObj.message)"
        Send-Json -Ctx $Ctx -Obj @{ ok = [bool]$respObj.success; message = $respObj.message; carro = $carro; imei = $imei }
      } catch {
        Send-Json -Ctx $Ctx -StatusCode 500 -Obj @{ ok = $false; error = $_.Exception.Message }
      }
      continue
    }

    if ($ReqPath -eq '/api/daily-report') {
      try {
        $bodyStr = ''
        if ($Ctx.Request.HasEntityBody) {
          $sr = New-Object System.IO.StreamReader($Ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
          $bodyStr = $sr.ReadToEnd()
        }
        $queryStr = if ($Ctx.Request.Url.Query) { $Ctx.Request.Url.Query.TrimStart('?') } else { '' }
        $method = $Ctx.Request.HttpMethod
        $tmpBodyFile = [System.IO.Path]::GetTempFileName()
        [System.IO.File]::WriteAllText($tmpBodyFile, $bodyStr, [System.Text.Encoding]::UTF8)
        $cleanPath = $tmpBodyFile.Replace('\', '/')
        $nodeScript = "const handler = require('./api/daily-report.js'); const fs = require('fs'); const qs = require('querystring'); const raw = fs.readFileSync('$cleanPath', 'utf8'); let b = {}; try { b = JSON.parse(raw); } catch (e) {}; const req = { method: '$method', query: qs.parse('$queryStr'), body: b }; const res = { setHeader(){}, status(c){ return { json(d){ process.stdout.write(JSON.stringify(d)); }, end(){ process.stdout.write('{}'); } }; } }; handler(req, res).then(() => { try { fs.unlinkSync('$cleanPath'); } catch(e){} }).catch(err => { process.stdout.write(JSON.stringify({ ok: false, error: err.message })); });"
        $resJson = & node -e "$nodeScript"
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($resJson)
        $Ctx.Response.StatusCode = 200
        $Ctx.Response.ContentType = "application/json; charset=utf-8"
        $Ctx.Response.ContentLength64 = $bytes.Length
        $Ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        $Ctx.Response.Close()
      } catch {
        Send-Json -Ctx $Ctx -StatusCode 500 -Obj @{ ok = $false; error = $_.Exception.Message }
      }
      continue
    }

    try {
      $TrimPath = $ReqPath.TrimStart('/')
      if ([string]::IsNullOrWhiteSpace($TrimPath)) { $TrimPath = "index.html" }

      $SafePath = [System.IO.Path]::GetFullPath((Join-Path $Root $TrimPath))
      if (-not $SafePath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $SafePath -PathType Leaf)) {
        $Ctx.Response.StatusCode = 404
        $Ctx.Response.Close()
        continue
      }

      $Ext = [System.IO.Path]::GetExtension($SafePath).ToLowerInvariant()
      $Ctx.Response.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
      $Bytes = [System.IO.File]::ReadAllBytes($SafePath)
      $Ctx.Response.ContentLength64 = $Bytes.Length
      $Ctx.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
      $Ctx.Response.Close()
    } catch {
      try {
        $Ctx.Response.StatusCode = 500
        $Ctx.Response.Close()
      } catch {}
    }
  }
} finally {
  $Listener.Stop()
  $RunspacePool.Close()
}
