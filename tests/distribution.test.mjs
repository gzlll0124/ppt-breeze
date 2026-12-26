import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {cpSync,existsSync,mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
test('The installed guides can be read without the source checkout',()=>{
  const md=['README.md','README.en.md','SKILL.md','PRIVACY.md',
    ...readdirSync(join(root,'references')).filter(n=>n.endsWith('.md')).map(n=>'references/'+n)]
  for(const filename of md){
    const file=join(root,filename)
    const body=readFileSync(file,'utf8')
    for(const [,target]of body.matchAll(/\]\(([^()\s]+)\)/g)){
      if(/^(?:https?:|#|mailto:)/.test(target))continue
      const link=target.split('#')[0]
      assert(!/(?:^|\/)(?:tests|examples|assets)\//.test(link),filename+' links to a development file')
      assert(existsSync(resolve(dirname(file),link)),filename+' links to a missing file '+link)
    }
  }
})
test('Offline export check runs with just scripts and bundled libraries',t=>{
  const base=mkdtempSync(join(tmpdir(),'ppt-breeze-cli-'))
  t.after(()=>rmSync(base,{recursive:true,force:true}))
  for(const folder of ['scripts','vendor'])cpSync(join(root,folder),join(base,folder),{recursive:true})
  const run=(...args)=>spawnSync(process.execPath,['scripts/ppt-breeze.mjs',...args],
    {cwd:base,windowsHide:true,encoding:'utf8',env:{...process.env,NODE_PATH:''}})
  const res=run('demo','check-out','--paper','gray')
  assert.equal(res.status,0,res.stderr)
  const audit=JSON.parse(res.stdout)
  assert.equal(audit.package.slides,1)
  assert.equal(audit.package.notes,1)
  assert.equal(audit.package.pictures,0)
  const verify=run('check','check-out/deck.json','check-out/slides.pptx')
  assert.equal(verify.status,0,verify.stderr)
  assert.notEqual(run('demo','check-out').status,0)
})
