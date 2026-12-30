import test from 'node:test'
import assert from 'node:assert/strict'
import {parseEquation,planEquation,equationSVG} from '../scripts/equations.mjs'
import {mathFrame,equationShape} from '../scripts/equation-office.mjs'
import {review,previewDocument} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import lib from '../vendor/office.cjs'
const {JSZip,PptxGenJS}=lib
const eq=(expr,size=31)=>({type:'equation',expr,size,rect:[72,180,1120,345]})
const planned=x=>planEquation(eq(x),'182B32',0)
const one=x=>parseEquation(x).items[0]
const formulas=['L_{\\mathrm{Grad-CAM}}^c=\\max(0,\\sum_k\\alpha_k^c A^k)',
  '\\alpha_k^c=\\frac{1}{Z}\\sum_{i,j}\\frac{\\partial y^c}{\\partial A_{ij}^k}',
  '\\|v\\|_2=\\sqrt{\\sum_{i=1}^n v_i^2}', '\\nabla_x L_{\\mathrm{simple}}',
  'P_{\\mathrm{3D}}(x)', '\\mathrm{CO_2},\\mathrm{H_2O},\\mathrm{C_{60}}',
  '\\sin^2 x+\\cos^2 x=1','\\min_i x_i\\le\\max_i x_i']
const doc={language:'en',slides:formulas.map((expr,i)=>({
  kind:'spread',title:'Expression '+(i+1),notes:'Read the mathematical expression.',parts:[
    {type:'title',rect:[64,40,1150,90],size:46},eq(expr)]
}))}
test('受限正体支持名称、数字和化学下标。下标保留为结构，连字符不变成减法',()=>{
  for(const value of ['3D','Grad-CAM','ResNet-50','a1','abcdefghijklmnopqrstuvwx']){
    const label=one('P_{\\mathrm{'+value+'}}').sub
    assert.equal(label.italic,false)
    assert.equal(label.value,value)
  }
  const co=one('\\mathrm{CO_2}')
  assert.equal(co.base.value,'CO')
  assert.equal(co.sub.value,'2')
  assert.equal(co.base.italic,false)
  assert.equal(planned('\\mathrm{H_2O}').raw,'H_{2}O')
  assert.equal(planned('L_{\\mathrm{Grad-CAM}}').raw,'L_{Grad-CAM}')
  assert.match(equationShape(planned('L_{\\mathrm{Grad-CAM}}')),/<m:t>Grad‐CAM<\/m:t>/u)
  assert.match(equationSVG(planned('\\mathrm{CO_2}')),/<msub><mi mathvariant="normal">CO<\/mi><mn>2<\/mn><\/msub>/u)
})
test('求和包含乘积，与外层加号、等号、括号和下一项分开',()=>{
  const q=parseEquation('y=\\sum_{i=1}^n x_i y_i+b').items
  assert.deepEqual(q.map(n=>n.kind),['letter','operator','sum','operator','letter'])
  assert.equal(q[2].sub.items.length,3)
  assert.equal(q[2].sup.value,'n')
  assert.equal(q[2].body.items.length,2)
  assert.equal(one('\\sum_i \\sum_j x_{ij}').body.items[0].kind,'sum')
  assert.equal(one('\\sum_i{x_i+y_i}').body.kind,'fenced')
  assert.equal(one('\\sqrt{\\sum_i x_i^2}').body.items[0].kind,'sum')
  assert.deepEqual(parseEquation('∑_i x_i'),parseEquation('\\sum_i x_i'))
  assert.deepEqual(parseEquation('‖∇x‖_2'),parseEquation('\\|\\nabla x\\|_2'))
  assert.deepEqual(parseEquation('∂y'),parseEquation('\\partial y'))
  assert.equal(one('\\|x\\|_2^2').base.open,'‖')
  assert.ok(planned('\\sin{x+y}').raw.includes('(x+y)'))
})
test('花括号限定的运算范围在另存、预览、放映中均不合并',()=>{
  for(const [left,right] of [['\\ln{x/y}','\\ln{x}/y'],['\\sin{a}b','\\sin{ab}'],
    ['\\exp{x}z','\\exp{xz}'],['\\sum_i{x_i}y','\\sum_i{x_i y}']]){
    const a=planned(left),b=planned(right)
    assert.notEqual(a.raw,b.raw)
    assert.notEqual(equationSVG(a).split('<mrow>').slice(1).join(''),equationSVG(b).split('<mrow>').slice(1).join(''))
    assert.notEqual(equationShape(a).split('<m:oMath>')[1],equationShape(b).split('<m:oMath>')[1])
  }
})

test('根号、求和与范数在浏览器和 Office 导出保留原生结构，不得改写求和范围',async()=>{
  assert.deepEqual(review(doc).issues,[])
  const html=previewDocument(doc)
  for(const fragment of ['<msqrt>','<munderover>','<msub><mo largeop=','<mo>‖</mo>','>sin</mi>','>cos</mi>','>max</mi>','>min</mi>'])
    assert.ok(html.includes(fragment),fragment)
  const data=await makePptx(doc,PptxGenJS,JSZip),pack=await verify(data,doc,JSZip)
  assert.equal(pack.nativeEquations,formulas.length)
  const zip=await JSZip.loadAsync(data),file='ppt/slides/slide3.xml'
  const xml=await zip.file(file).async('string')
  for(const fragment of ['<m:rad>','<m:degHide m:val="1"/>','<m:nary>','<m:limLoc m:val="undOvr"/>','<m:begChr m:val="‖"/>'])
    assert.ok(xml.includes(fragment),fragment)
  assert.doesNotMatch(xml,/<p:pic\b/)
  const single=await zip.file('ppt/slides/slide2.xml').async('string')
  assert.ok(single.includes('<m:limLoc m:val="subSup"/>')&&single.includes('<m:supHide m:val="1"/>'))
  for(const bad of [xml.replace('<m:t>n</m:t>','<m:t>m</m:t>'),xml.replace('<m:rad>','<m:rad><m:deg/>')]){
    assert.notEqual(xml,bad)
    zip.file(file,bad)
    await assert.rejects(verify(await zip.generateAsync({type:'uint8array'}),doc,JSZip),/原生公式/)
  }
})
test('复杂结构需要自然宽高。宽槽位、预览和不同对齐方式不能改变字号',()=>{
  for(const expr of formulas){
    const v=planned(expr),b=mathFrame(v)
    assert.ok(b.w>0&&b.h>0&&b.w<=v.w&&b.h<=v.h)
    for(const align of ['left','center','right']){
      const larger=mathFrame({...v,align,w:v.w+34,h:v.h+116})
      assert.equal(b.w,larger.w)
      assert.equal(b.h,larger.h)
    }
    assert.throws(()=>planEquation({...eq(expr),rect:[0,0,16,24]},'000000',0),/放不下/)
  }
  const sum=mathFrame(planned('\\sum_{i=1}^n x_i'))
  assert.ok(sum.h>mathFrame(planned('\\sum_i x_i')).h)
  assert.ok(mathFrame(planned('\\sqrt{\\sum_{i=1}^n x_i}')).h>sum.h)
})
test('扩展命令仍拒绝未知宏、标签注入、空操作数、不成对的范数和过深嵌套',()=>{
  for(const expr of ['\\mathrm{a/2}','\\mathrm{a b}','\\mathrm{a-}','\\mathrm{a_2_3}',
    '\\mathrm{a^b}','\\mathrm{a_{i}}','\\mathrm{a_{2+1}}','\\mathrm{<m:r/>}','\\mathrm{a_b}',
    '\\mathrm{'+('1'.repeat(25))+'}','\\mathrm{a\\input{b}}','\\mathrm{x_2}_3',
    '\\sqrt','\\sqrt[]{}','\\sqrt{}','\\sqrt[3]{z}','\\sqrt{x','\\sqrt{\\evil{v}}',
    '\\sum','\\sum_i','\\sum_{i=1}^n','\\sum_{i=} x','\\sum_i_i x','\\sum_i=x',
    '\\|x','x\\|','\\|\\|','\\|\\min\\|','\\cos','\\sin=2','\\max_i','\\min{}',
    '\\sqrt{'.repeat(9)+'x'+'}'.repeat(9),'\\sum_i '.repeat(9)+'x','\\sqrt{<b>}'])
    assert.throws(()=>parseEquation(expr),/公式/,expr)
})
