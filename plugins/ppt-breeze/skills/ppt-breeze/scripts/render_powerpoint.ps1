# Optional local review of trusted, generated .pptx files. Windows desktop Office only.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$Source,
  [Parameter(Mandatory=$true)][string]$OutDir,
  [ValidateRange(640,3840)][int]$Width=1600
)
$ErrorActionPreference='Stop'
$src=Get-Item -LiteralPath $Source
if($src.PSIsContainer -or $src.Extension -ine '.pptx' -or $src.FullName.StartsWith('\\') -or ($src.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Expected a local, trusted PPTX file.'}
$dest=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutDir)
if($dest.StartsWith('\\') -or (Test-Path -LiteralPath $dest)){throw 'Use a new local folder. Existing folders are never reused.'}
$parent=Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($dest))
if(-not $parent.PSIsContainer -or ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Choose a local parent folder.'}
function Get-ReviewDigest([string]$File){(Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()}
$initial=Get-ReviewDigest $src.FullName
New-Item -Path $dest -ItemType Directory -ErrorAction Stop | Out-Null
$app=$null
$deck=$null
$frames=@()
try {
  $app=New-Object -ComObject PowerPoint.Application
  $version=[string]$app.Version
  # Presentations.Open(FileName, ReadOnly, Untitled, WithWindow)
  $deck=$app.Presentations.Open($src.FullName,-1,0,0)
  $height=[int][Math]::Round($Width*$deck.PageSetup.SlideHeight/$deck.PageSetup.SlideWidth)
  if([Math]::Abs($height*16-$Width*9) -gt 16){throw 'The review wall requires a 16:9 deck.'}
  for($i=1;$i -le $deck.Slides.Count;$i++){
    $name='page-{0:00}.png' -f $i
    $target=Join-Path $dest $name
    $deck.Slides.Item($i).Export($target,'PNG',$Width,$height)
    $frames+=[pscustomobject]@{page=$i;file=$name;sha256=(Get-ReviewDigest $target)}
  }
}finally{
  if($null -ne $deck){$deck.Close();[void][Runtime.InteropServices.Marshal]::ReleaseComObject($deck)}
  if($null -ne $app){[void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)}
}
if($initial -ne (Get-ReviewDigest $src.FullName)){throw 'Source changed during rendering. Do not use this export.'}
$receipt=[pscustomobject]@{
  version=1;renderer='PowerPoint';engineVersion=$version;pptxSha256=$initial
  width=$Width;height=$height;frames=$frames
}
$receipt|ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $dest 'render.json')
Write-Output "PowerPoint $version rendered $($frames.Count) pages. The original file is unchanged."
