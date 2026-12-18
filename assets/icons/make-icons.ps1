Add-Type -AssemblyName System.Drawing

$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$sourcePath = Join-Path $dir 'duitracker.png'
$source = [System.Drawing.Image]::FromFile($sourcePath)

# Ukuran turunan dari logo utama. File 512x512 dipakai langsung oleh manifest.
foreach ($size in @(192, 180)) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.DrawImage($source, 0, 0, $size, $size)

    $name = if ($size -eq 180) { 'apple-touch-icon.png' } else { "duitracker-$size.png" }
    $bmp.Save((Join-Path $dir $name), [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

$source.Dispose()
Write-Output 'Icons created from duitracker.png.'
