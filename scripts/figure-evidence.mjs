// Check an authored reading against one panel. Do not infer the claim from
// prose or make a screenshot, alt text or hidden workbook count as data.
import {captionWords,nodeWords} from './sketch-type.mjs'
export {figureScopeReview} from './figure-scope.mjs'
export const figureTask=Object.freeze({
  trend:'变量与读数',compare:'对照标签',relation:'相关对象',path:'直接连接',appearance:'外观与可见差异',detail:'图中细节'
})
export const shown=s=>s.normalize('NFC').trim().replace(/\s+/gu,' ')
const panels=new Set(['chart','interval','table','sketch','relations','picture','lattice'])

function labels(v){
  if(v.type==='table')return v.rows.flat()
  if(v.type==='relations')return v.vertices.map(q=>q.label)
  if(v.type==='sketch')return v.layers.map(captionWords).filter(Boolean)
  const c=v.chart
  if(!c)return []
  // A scale tick matching a hidden value does not make it a data label.
  if(c.type==='xy')return [c.xTitle,c.title,...v.plot.points.map(q=>q.label)]
  if(c.series)return [v.plot.title,c.xTitle,...c.categories,...v.plot.groups.flatMap(g=>[g.name,...g.points.map(q=>q.label)])]
  if(c.type==='interval')return v.visibleLabels||[c.title,c.rowTitle,...c.categories,...c.values.map(n=>n.toFixed(c.digits)+c.unit)]
  return v.visibleLabels
}

// Count 1, +01.0 and 1.00 once without rounding long decimals.
function settingKey(text){
  const s=shown(text),m=/^([+−-]?)(\d+)(?:\.(\d+))?$/u.exec(s)
  if(!m)return s
  const whole=m[2].replace(/^0+(?=\d)/u,''),frac=(m[3]||'').replace(/0+$/u,'')
  const value=frac?whole+'.'+frac:whole
  return value!=='0'&&m[1]&&m[1]!=='+'?'-'+value:value
}
// Grouped minima may show different settings, but one point per group
// cannot show how the outcome moved within any of the groups.
function tableSweep(rows,[x,y],by){
  const head=rows[0].map(shown),names=by?[x,y,shown(by)]:[x,y]
  const ids=names.map(n=>head.indexOf(n))
  if(ids.some((j,i)=>j<0||j!==head.lastIndexOf(names[i])))return false
  const groups=new Map()
  for(const row of rows.slice(1)){
    const [setting,result,key='']=ids.map(i=>shown(row[i]))
    if(by&&!key)return false
    if(!groups.has(key))groups.set(key,new Set())
    if(!setting||!result||[setting,result].some(s=>/^(?:[-–—−]+|N\/?A)$/i.test(s)))continue
    groups.get(key).add(settingKey(setting))
  }
  return groups.size>0&&[...groups.values()].every(set=>set.size>=2)
}
function varies(v,want,by){
  if(v.type==='table')return tableSweep(v.rows,want,by)
  if(!v.chart||by)return false
  const c=v.chart,x=c.type==='interval'?c.rowTitle:c.xTitle
  return x&&shown(x)===want[0]&&shown(v.plot?.title||c.title)===want[1]&&new Set(c.categories.map(settingKey)).size>1
}
function connected(v,want){
  const ids=[]
  for(const key of want){
    const hits=v.vertices.filter(q=>shown(q.label)===key)
    if(hits.length!==1)return false
    ids.push(hits[0].id)
  }
  return ids.slice(1).every((b,i)=>v.edges.some(e=>
    e.from===ids[i]&&e.to===b||e.to===ids[i]&&e.from===b))
}
// Check authored graph edges only. Free strokes or repeated labels cannot
// establish a unique path, so leave those cases for inspection on screen.
function sketchPath(layers,want){
  const nodes=layers.filter(u=>u.kind==='node'),edges=layers.filter(u=>u.kind==='link')
  if(!edges.length)return
  const ids=[]
  for(const key of want){
    const found=nodes.filter(n=>shown(captionWords(n))===key)
    if(found.length!==1)return
    ids.push(found[0].id)
  }
  const match=ids.slice(1).every((b,i)=>edges.some(e=>
    e.from===ids[i]&&e.to===b||e.arrow===false&&e.from===b&&e.to===ids[i]))
  if(match||!layers.some(u=>['arrow','stroke','dash'].includes(u.kind)))return match
}
function pictureLabels(v,nodes,want){
  if(v.type!=='picture')return ''
  const describe=(name,items)=>{
    const hits=new Set(items.map(q=>q.text).filter(Boolean).map(shown).filter(t=>want.includes(t)))
    return hits.size?'找到'+name+'「'+[...hits].join('、')+'」。':''
  }
  // An inset can omit a feature visible in its parent. Only its own key counts.
  const legends=v.partId?nodes.filter(n=>n.type==='legend'&&n.of===v.partId):[]
  const found=describe('图上标注',v.labels||[])+describe('对应图例',legends)
  if(!found)return ''
  const visible=new Set([...(v.labels||[]),...legends].map(q=>q.text).filter(Boolean).map(shown))
  const rest=want.filter(s=>!visible.has(s))
  return found+(rest.length?'另请看原图内能否辨认「'+rest.join('、')+'」。':'')
}

export function checkFigure(f,nodes){
  const {page,of,task,anchors,by}=f
  const pick=nodes.filter(n=>panels.has(n.type)&&(!of||n.partId===of))
  const warn=(code,priority,evidence,impact,fix)=>({
    page,code,priority,track:'logic',source:'图证核对',where:figureTask[task]+(of?' · '+of:''),evidence,impact,fix
  })
  if(task==='appearance'){
    // A score and an example of a method's output answer different questions.
    // A single image may already contain a valid paired comparison.
    const examples=pick.filter(v=>['picture','sketch','lattice','relations'].includes(v.type))
    if(!examples.length)return warn('figure-example','P2','本页要求辨认「'+anchors.join('、')+'」，没有对应的图像或示意图。',
      '统计量能说明差距，听众仍看不到它长什么样。','对照同一输入下的输出，或把主张收窄到可核对的读数。')
    return warn('figure-view','P3','请在成图上指出「'+anchors.join('、')+'」。',
      '仅凭图名、文件数量或备注无法确认这些细节可见。','按同一尺度核对对象、参照和结果。已能辨认就保留，别为凑对而加图。')
  }
  if(pick.length!==1)return warn('figure-target','P2',
    pick.length?'本页有多幅图表，尚未指定要看的那一幅。':'未找到指定的图表或示意图。',
    '无法确定判断依据属于哪一幅图。','核对页码，为要看的图表设置 id 并在 of 中指定。跨图比较时分别核对。')
  const v=pick[0],want=anchors.map(s=>shown(v.type==='sketch'?nodeWords(s):s))
  if(v.type==='sketch'&&task==='path'){
    const linked=sketchPath(v.layers,want)
    if(linked)return
    if(linked===false)return warn('figure-path','P1','「'+anchors.join(' → ')+'」缺少相应方向的直接连接。',
      '箭头可能反向，或跳过了一个必要步骤。','按原文逐段核对节点顺序、from 和 to。无向关系才用 arrow:false。')
  }
  if(v.type==='picture'||v.type==='lattice'||task==='detail'||(v.type==='sketch'&&task==='trend')||
     (task==='path'&&v.type!=='relations')){
    const rel=task==='relation'||task==='path',local=rel&&!!(v.zoom||v.crop)
    const evidence=(local?'指定的图只展示局部。':'')+(pictureLabels(v,nodes,want)||'请在图中核对「'+anchors.join('、')+'」。')
    const edge=v.type==='picture'&&v.crop?'放大看四边、轴名与单位，清理残留的子图字母或杂点。裁去共用图例时补回必要的颜色与形状映射。':''
    return warn('figure-view',local?'P2':'P3',evidence,
      rel?'单看标签或局部可能漏掉相邻节点的连接。':'图注、题名和替代文字无法证明画面中的细节或读数。',
      (rel?'沿连线核对每一端。局部就能说明时保留，否则换总览或补一幅简化连接图。':
      task==='trend'?'对照原图的两轴、单位和每组取值。看不到变化过程时，保留曲线或分组原表。':'对照原件核查标记所指、尺度与可读性。')+edge)
  }
  if(task==='trend'){
    if(!varies(v,want,by))return warn('figure-variable','P1',
      '未能在同一图表中'+(by?'按「'+by+'」分组':'')+'核对不同「'+anchors[0]+'」对应的「'+anchors[1]+'」读数。',
      '若只保留各组最优值，听众就看不到同一组内的变化。',
      '先核对轴名、列名与单位。每组至少展示两个设置，判断最优点时还要看相邻读数。若只需比较端点，改用 compare。')
    return
  }
  const visible=new Set(labels(v).filter(Boolean).map(shown))
  const missing=anchors.filter((_,i)=>!visible.has(want[i]))
  if(missing.length)return warn('figure-anchor','P1','未在指定对象的可见标签中找到「'+missing.join('、')+'」。',
    '说明文字里出现的对象或数值可能没有画在图里。','复核标签和单位。要比较的数值应在图上可读，也可以用表格对照。')
  if(task==='path'&&!connected(v,want))return warn('figure-path','P1','无法逐段核对「'+anchors.join(' — ')+'」的直接连线。',
    '标签虽在，但相邻对象没有直接连线，或标签有重名。','回到原图核对节点、连线与路径的先后顺序。只需定位对象时改用 relation。')
}
