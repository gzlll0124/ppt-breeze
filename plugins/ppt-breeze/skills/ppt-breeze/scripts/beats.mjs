// Optional presenter track. The readable end state remains the master.
import {plans,inspectPage} from './layout.mjs'
import {requireLayers} from './layers.mjs'
import {contrast} from './colors.mjs'
import {inspectRoute} from './sightline.mjs'

const types=['process','timeline','derivation','reveal']
const modes=['fade','focus','wipe']
const guides=['Title','Kicker','Source','Page number']
function check(ok,msg){if(!ok)throw Error(msg)}
function keys(v,names,label){
  check(v&&typeof v==='object'&&!Array.isArray(v),label+' 需要对象')
  for(const name of Object.keys(v))check(names.includes(name),label+' 未知字段 '+name)
}
function text(v){return typeof v==='string'&&v.trim().length>0&&!/[\u0000-\u001f]/.test(v)&&v.length<=240}
function bind(spec,slide,page,t){
  keys(spec,['page','title','kind','effect','duration_ms','animation_beats','intent','route'],'讲解页')
  check(slide.kind==='spread','请为有讲解顺序的自由页编排，其他页保持静态')
  check(spec.title===slide.title,'标题与终稿不符，请检查页序和讲解对象')
  check(types.includes(spec.kind),'只支持流程、时序、推导和对照揭示')
  if(spec.intent!=null)check(text(spec.intent),'需要一句简短的讲解意图')
  if(spec.route!=null)check(['free','right','down'].includes(spec.route),'动线只支持 right、down 或 free')
  const mode=spec.effect??'fade',ms=spec.duration_ms??320
  check(modes.includes(mode),'只允许 fade、focus 或 wipe')
  check(Number.isInteger(ms)&&ms>=250&&ms<=400,'时长应为 250 至 400 毫秒')
  const beats=spec.animation_beats
  check(Array.isArray(beats)&&beats.length>=2&&beats.length<=5,'需要入页锚点及 1 至 4 次点击')
  const refs=new Map(),cues=new Set(),later=new Set()
  for(const n of page.nodes)if(n.partId&&!guides.includes(n.name)){
    if(!refs.has(n.partId))refs.set(n.partId,[])
    refs.get(n.partId).push(n)
  }
  const prepared=beats.map((beat,i)=>{
    keys(beat,['cue','show','dim','highlight'],'第 '+i+' 拍')
    check(text(beat.cue),'每拍都应有一句具体、单行的讲解提示')
    const cue=beat.cue.trim()
    check(!cues.has(cue),'相邻操作要有不同的讲解提示')
    cues.add(cue)
    const step={cue},seen=new Set()
    for(const key of ['show','dim','highlight']){
      const ids=beat[key]??[]
      check(Array.isArray(ids),key+' 需要列出元素 id')
      if(key!=='show')check(!ids.length||(mode==='focus'&&i>0),'退暗、强调只能用于 focus 的点击步骤')
      if(key==='show'&&i&&mode==='focus')check(!ids.length,'focus 只改变可见文字或线条的颜色')
      for(const id of ids){
        check(typeof id==='string'&&refs.has(id),'找不到有效元素 '+String(id).slice(0,48)+'，标题和出处不能隐藏')
        check(!seen.has(id),'同一拍不能给元素 '+id+' 多个动作')
        seen.add(id)
        if(key==='show'&&i){
          check(!later.has(id),'同一元素只能显现一次 '+id)
          later.add(id)
          if(mode==='wipe')check(refs.get(id).every(n=>n.type==='rule'&&((n.x===n.x2)!==(n.y===n.y2))),'wipe 只用于有方向的水平或垂直连线')
        }else if(key!=='show'){
          const nodes=refs.get(id)
          check(nodes.length===1&&nodes.every(n=>n.type==='rule'||(n.type==='text'&&!n.fill&&!n.runs?.flat().some(r=>r.color!==n.color||r.highlight))),'聚焦只用于单色文字或线条，避免改变数据和图片的含义')
        }
      }
      step[key]=[...ids]
    }
    if(i)check(seen.size,'空点击没有讲解对象')
    return step
  })
  for(const id of prepared[0].show)check(!later.has(id),'入页元素不能再次显现 '+id)
  const when=id=>Math.max(0,prepared.findIndex(b=>b.show.includes(id)))
  for(const n of page.nodes)if(n.zoom)check(when(n.zoom.of)<=when(n.partId),'请先展示总览图，再揭示局部，或同拍展示')
  for(const n of page.nodes)if(n.type==='legend')check(when(n.of)<=when(n.partId),'请先展示图像，再给出图例，或同拍展示')
  const anchor=n=>!guides.includes(n.name)&&n.type!=='rule'&&!later.has(n.partId)
  check(page.nodes.some(anchor),'入页时需要标题之外的题目、示例或流程骨架')
  check(page.nodes.some(v=>!guides.includes(v.name)&&!['rule','table'].includes(v.type)),'独立表格保持静态')
  for(const key of later)if(refs.get(key).some(n=>n.type==='table'))check(spec.kind==='reveal','表格仅可作为对照结果整体揭示')
  const states=[],hidden=new Set(later),inks=new Map(),changes=[]
  for(const [i,step] of prepared.entries()){
    const actions=[]
    for(const key of step.show){
      hidden.delete(key)
      if(i)for(const node of refs.get(key))actions.push({id:key,node,action:mode})
    }
    for(const k of ['dim','highlight'])for(const key of step[k]){
      const node=refs.get(key)[0],color=k==='dim'?'717780':t.accent
      check(contrast(color,t.paper)>=3,'聚焦颜色与背景对比度不足')
      check((inks.get(key)??node.color)!==color,'这次点击没有改变 '+key+' 的颜色')
      inks.set(key,color)
      actions.push({id:key,node,action:k,color})
    }
    const nodes=page.nodes.filter(n=>!hidden.has(n.partId)).map(n=>{
      const c=inks.get(n.partId)
      if(!c)return n
      return {...n,color:c,...(n.runs?{runs:n.runs.map(line=>Array.isArray(line)?line.map(z=>({...z,color:c})):({...line,color:c}))}:{})}
    })
    states.push({...page,nodes})
    if(i)changes.push(actions)
  }
  check(!hidden.size&&states.at(-1).nodes.length===page.nodes.length,'终态未完整展示')
  return {page:spec.page,...(spec.intent?{intent:spec.intent.trim()}:{}),...(spec.route?{route:spec.route}:{}),kind:spec.kind,title:spec.title,effect:mode,duration_ms:ms,steps:prepared,states,changes}
}

export function prepareBeats(doc,score){
  const {d,t,pages}=plans(doc)
  requireLayers(d)
  keys(score,['version','pages'],'节拍表')
  check(score.version===1&&Array.isArray(score.pages)&&score.pages.length,'按 version 1 提供 pages，未编排的页保持静态')
  const byPage=new Map()
  for(const spec of score.pages){
    const n=spec?.page
    check(Number.isInteger(n)&&n>=2&&n<=pages.length,'封面或不存在的页不能设置节拍')
    check(!byPage.has(n),'第 '+n+' 页只能有一组节拍')
    try{byPage.set(n,bind(spec,d.slides[n-1],pages[n-1],t))}
    catch(e){throw Error('第 '+n+' 页，'+e.message)}
  }
  const expanded=[],slides=[],guide=[],warnings=[],native=[]
  for(const [i,page] of pages.entries()){
    const s=d.slides[i],plan=byPage.get(i+1),issues=inspectPage(page)
    check(!issues.length,'第 '+(i+1)+' 页，'+issues[0])
    const en=d.language==='en'
    const cues=plan?.steps.map((b,k)=>(k?(en?'[Click ':'[点击 ')+k+'] ':(en?'[On entry] ':'[入页] '))+b.cue)??[]
    const full=cues.length?{...s,notes:[...cues,s.notes].filter(Boolean).join('\n')}:s
    check((full.notes||'').length<=20000,'讲稿超过长度限制')
    native.push(full)
    for(const [k,state] of (plan?.states||[page]).entries()){
      expanded.push(state)
      const entry={...s}
      if(plan)entry.notes=[cues[k],cues[k+1]?(en?'[Next] ':'[下一步] ')+plan.steps[k+1].cue:'',s.notes].filter(Boolean).join('\n')
      if(!state.nodes.some(n=>['chart','interval'].includes(n.type)))delete entry.chart
      slides.push(entry)
      guide.push({physical:expanded.length,page:i+1,step:k,last:k===(plan?.changes.length||0),cue:cues[k]||'',duration_ms:k?plan.duration_ms:0})
    }
  }
  if(byPage.size*2>pages.length)warnings.push('超过一半的内容页设置了点击。请重新检查哪些步骤直接展示更容易读。')
  check(expanded.length<=360,'分步页超过 360 张，请减少节拍或分章导出')
  const motion=[...byPage.values()].sort((a,b)=>a.page-b.page).map(p=>inspectRoute(p,pages[p.page-1]))
  warnings.push(...motion.flatMap(p=>p.notes))
  const report={motion,logical:pages.length,animated:byPage.size,clicks:expanded.length-pages.length,physical:expanded.length,warnings,
    pages:[...byPage.values()].map(({states,changes,steps,...m})=>({...m,animation_beats:steps})),guide}
  return {base:{d,t,pages},native:{d:{...d,slides:native},t,pages},frames:{d:{...d,slides},t,pages:expanded},byPage,report}
}
