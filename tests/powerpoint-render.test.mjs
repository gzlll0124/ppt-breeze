import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'

const script=readFileSync(new URL('../scripts/render_powerpoint.ps1',import.meta.url),'utf8')
const helper=script.match(/^function Get-ReviewTextAlert\b[\s\S]+?^}/m)?.[0]

test('PowerPoint review measures all printable characters and visits grouped nodes',()=>{
  assert.match(helper,/\.Characters\(1,\$whole\.Length\)/)
  assert.match(helper,/Get-ReviewTextAlert -Box \(\$children\.Item\(\$child\)\) -ShapeIndex \$ShapeIndex/)
  assert.match(script,/\$alerts=@\([\s\S]*Get-ReviewTextAlert -Box \(\$slide\.Shapes\.Item\(\$j\)\) -ShapeIndex \$j/)
  assert.doesNotMatch(helper,/\.Text\b/)
})

test('An end mark alone is harmless, but a long second line in a group is reported',t=>{
  // Run only the measurement function on mock objects. No Office or files needed.
  const code=String.raw`
$ErrorActionPreference='Stop'
${helper}
function New-Box([double]$Width,[double]$Height){
  $r=[pscustomobject]@{Length=12;BoundLeft=1;BoundTop=2;BoundWidth=105;BoundHeight=34;W=$Width;H=$Height}
  Add-Member -InputObject $r -MemberType ScriptMethod -Name Characters -Value {
    param($start,$n)
    if($start -ne 1 -or $n -ne 12){throw 'incomplete range'}
    [pscustomobject]@{Length=$n;BoundLeft=1;BoundTop=2;BoundWidth=$this.W;BoundHeight=$this.H}
  }
  [pscustomobject]@{Type=1;HasTextFrame=-1;TextFrame=@{HasText=-1;TextRange=$r};Left=1;Top=2;Width=100;Height=32;Rotation=0}
}
$kids=[pscustomobject]@{Count=3;Items=@((New-Box 100 32),(New-Box 107 32),(New-Box 100 38))}
Add-Member -InputObject $kids -MemberType ScriptMethod -Name Item -Value {param($n) $this.Items[$n-1]}
$group=[pscustomobject]@{Type=6;GroupItems=$kids;Rotation=0}
$a=@(Get-ReviewTextAlert -Box $group -ShapeIndex 7)
if($a.Count -ne 2 -or $a[0].shape -ne 7 -or $a[0].dx -ne 7 -or $a[1].dy -ne 6){throw 'bounds or index mismatch'}
$group.Rotation=90
if(@(Get-ReviewTextAlert -Box $group -ShapeIndex 7).Count -ne 0){throw 'unsupported frame'}
Write-Output 'ok'
`
  const proc=spawnSync(process.platform==='win32'?'powershell.exe':'pwsh',
    ['-NoLogo','-NoProfile','-NonInteractive','-Command',code],{encoding:'utf8',timeout:20000})
  if(proc.error?.code==='ENOENT')return t.skip('PowerShell is optional')
  assert.ifError(proc.error)
  assert.equal(proc.status,0,proc.stderr)
  assert.equal(proc.stdout.trim(),'ok')
})
