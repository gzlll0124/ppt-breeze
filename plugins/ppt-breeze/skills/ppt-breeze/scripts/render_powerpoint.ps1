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
    $slide=$deck.Slides.Item($i)
    $slide.Export($target,'PNG',$Width,$height)
    # Keep only shape indices and distances. Do not copy talk text or notes.
    $alerts=@()
    for($j=1;$j -le $slide.Shapes.Count;$j++){
      $box=$slide.Shapes.Item($j)
      try{
        if($box.HasTextFrame -ne -1 -or $box.TextFrame.HasText -ne -1 -or [math]::Abs($box.Rotation) -gt 0.01){continue}
        $r=$box.TextFrame.TextRange
        $dx=[math]::Max($box.Left-$r.BoundLeft,$r.BoundLeft+$r.BoundWidth-$box.Left-$box.Width)
        $dy=[math]::Max($box.Top-$r.BoundTop,$r.BoundTop+$r.BoundHeight-$box.Top-$box.Height)
        if($dx -gt 3 -or $dy -gt 4){
          $alerts+=[pscustomobject]@{shape=$j;dx=[math]::Round([math]::Max(0.0,[double]$dx),1);dy=[math]::Round([math]::Max(0.0,[double]$dy),1)}
        }
      }catch{$alerts+=[pscustomobject]@{shape=$j;unchecked=$true}}
    }
    $frames+=[pscustomobject]@{page=$i;file=$name;sha256=(Get-ReviewDigest $target);textAlerts=$alerts}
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
