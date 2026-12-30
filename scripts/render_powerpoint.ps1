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
# Preserve the top-level index expected by render.json, including for captions
# inside grouped sketches. Children of rotated groups have a different frame.
function Get-ReviewTextAlert($Box,[int]$ShapeIndex){
  try {
    if ([math]::Abs($Box.Rotation) -gt 0.01){return}
    if ($Box.Type -eq 6){
      $children=$Box.GroupItems
      for ($child=1;$child -le $children.Count;$child++){
        Get-ReviewTextAlert -Box ($children.Item($child)) -ShapeIndex $ShapeIndex
      }
      return
    }
    if ($Box.HasTextFrame -ne -1 -or $Box.TextFrame.HasText -ne -1){return}
    $whole=$Box.TextFrame.TextRange
    # TextRange can include an invisible end mark in BoundWidth. Measure all
    # actual characters, including internal breaks, without changing alignment.
    $r=$whole
    if ($whole.Length -gt 0){
      $chars=$whole.Characters(1,$whole.Length)
      if ($chars.Length -eq $whole.Length -and $chars.BoundWidth -gt 0 -and $chars.BoundHeight -gt 0){$r=$chars}
    }
    $dx=[math]::Max($Box.Left-$r.BoundLeft,$r.BoundLeft+$r.BoundWidth-$Box.Left-$Box.Width)
    $dy=[math]::Max($Box.Top-$r.BoundTop,$r.BoundTop+$r.BoundHeight-$Box.Top-$Box.Height)
    if ($dx -gt 3 -or $dy -gt 4){
      [pscustomobject]@{shape=$ShapeIndex;dx=[math]::Round([math]::Max(0.0,[double]$dx),1);dy=[math]::Round([math]::Max(0.0,[double]$dy),1)}
    }
  }catch{[pscustomobject]@{shape=$ShapeIndex;unchecked=$true}}
}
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
    $alerts=@(
      for($j=1;$j -le $slide.Shapes.Count;$j++){
        Get-ReviewTextAlert -Box ($slide.Shapes.Item($j)) -ShapeIndex $j
      }
    )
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
