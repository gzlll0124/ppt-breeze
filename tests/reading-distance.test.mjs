import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {reviewReadingDistance} from '../scripts/reading-distance.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {normalize} from '../scripts/model.mjs'
const check=nodes=>{
  const codes=[]
  reviewReadingDistance(nodes,k=>codes.push(k))
  return codes
}
const picture=(step=255)=>[0,1,2].map(i=>({type:'picture',x:546+(i-1)*step,y:154,w:188,h:391}))
test('try wider spacing only when both margins are ample and the pictures form one row',()=>{
  assert.deepEqual(check(picture()),['picture-spacing'])
  assert.deepEqual(check(picture(307)),[])
  for(const mutate of [
    rows=>rows.pop(), rows=>rows[0].zoom={of:'photo'}, rows=>rows[0].h-=35,
    rows=>rows.forEach(p=>p.x-=70), rows=>rows.push({type:'text',x:0,y:188,w:220,h:180}),
    rows=>rows.push({type:'rule',y:300,y2:320}), rows=>rows[0].x-=80
  ]){
    const rows=picture();mutate(rows)
    assert.deepEqual(check(rows),[])
  }
})
test('inspect actual fitted edges without altering an approved spread',()=>{
  const media={src:'data:image/jpeg;base64,'+readFileSync(new URL('fixtures/low-rank.jpg',import.meta.url)).toString('base64')}
  function doc(step){
    const parts=[{type:'title',rect:[58,41,1164,100],size:58}]
    for(const i of [0,1,2]){
      parts.push({type:'image',rect:[528+(i-1)*step,154,224,391],media,crop:[i*200,0,188,391],alt:'Crop '+(i+1)})
    }
    return normalize({language:'en',slides:[{kind:'spread',title:'Three views',parts,notes:'Point to the edge.'}]})
  }
  const old=doc(255),next=doc(307)
  const findings=d=>critique(d).findings.filter(f=>f.code==='picture-spacing')
  assert.equal(findings(old)[0]?.priority,'P3')
  assert.equal(findings(next).length,0)
  assert.deepEqual(polish(old).doc.slides[0].parts,old.slides[0].parts)
})
test('read each subhead with the nearest body in its own column',()=>{
  const a={type:'text',role:'subhead',raw:'Measured response',fs:29,font:'Folio',color:'222222',x:60,y:190,w:360,h:42}
  const b={...a,role:'text',y:243,h:108,raw:'A short explanation.',fs:28}
  assert.deepEqual(check([a,b]),['subhead-contrast'])
  for(const change of [{font:'Folio SemiBold'},{bold:true},{fs:40},{color:'446688'},{fill:'eeeeee'},{role:'text'},{runs:[[{text:'Measured response',bold:true}]]}])
    assert.deepEqual(check([{...a,...change},b]),[])
  assert.deepEqual(check([a,{...b,x:600}]),[])
  assert.deepEqual(check([a,{...b,y:380}]),[])
})
