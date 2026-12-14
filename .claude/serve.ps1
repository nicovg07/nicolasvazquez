param(
  [string]$Root = (Get-Location).Path,
  [int]$Port = 5500
)

Add-Type -AssemblyName System.Net.HttpListener -ErrorAction SilentlyContinue

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Output "Serving $Root on http://localhost:$Port/"

$mimeMap = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".webp" = "image/webp"
  ".gif"  = "image/gif"
  ".svg"  = "image/svg+xml"
  ".ico"  = "image/x-icon"
  ".pdf"  = "application/pdf"
  ".woff" = "font/woff"
  ".woff2"= "font/woff2"
}

while ($listener.IsListening) {
  $context = $listener.GetContext()
  $request = $context.Request
  $response = $context.Response
  try {
    $localPath = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath)
    if ($localPath -eq "/") { $localPath = "/index.html" }
    $filePath = Join-Path $Root ($localPath.TrimStart("/"))
    $filePath = [System.IO.Path]::GetFullPath($filePath)

    # Pages sirve /en/ desde /en/index.html, y redirige /en a /en/. Sin esto
    # la version inglesa daba 404 en el preview aunque en vivo funcione.
    # Ojo: Windows no distingue mayusculas, asi que /cv encuentra la carpeta
    # CV/ antes que cv.html. Pages si las distingue, asi que la pagina manda.
    if ((Test-Path $filePath -PathType Container) -and (-not (Test-Path "$filePath.html" -PathType Leaf))) {
      if (-not $localPath.EndsWith("/")) {
        $response.StatusCode = 301
        $response.RedirectLocation = $localPath + "/"
        $response.Close()
        continue
      }
      $filePath = Join-Path $filePath "index.html"
    }

    if (-not $filePath.StartsWith([System.IO.Path]::GetFullPath($Root))) {
      $response.StatusCode = 403
      $response.Close()
      continue
    }

    # GitHub Pages sirve /cv desde cv.html, y la web se enlaza asi desde que
    # tiene dominio propio. Se imita aqui para que el preview local se comporte
    # igual que produccion y no haya que probar los enlaces solo en vivo.
    if ((-not (Test-Path $filePath -PathType Leaf)) -and (Test-Path "$filePath.html" -PathType Leaf)) {
      $filePath = "$filePath.html"
    }

    if (Test-Path $filePath -PathType Leaf) {
      $ext = [System.IO.Path]::GetExtension($filePath).ToLower()
      $mime = $mimeMap[$ext]
      if (-not $mime) { $mime = "application/octet-stream" }
      $bytes = [System.IO.File]::ReadAllBytes($filePath)
      $response.ContentType = $mime
      $response.ContentLength64 = $bytes.Length
      $response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $response.StatusCode = 404
      $msg = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $localPath")
      $response.OutputStream.Write($msg, 0, $msg.Length)
    }
  } catch {
    try {
      $response.StatusCode = 500
      $err = [System.Text.Encoding]::UTF8.GetBytes("500: $($_.Exception.Message)")
      $response.OutputStream.Write($err, 0, $err.Length)
    } catch {}
  } finally {
    $response.Close()
  }
}
