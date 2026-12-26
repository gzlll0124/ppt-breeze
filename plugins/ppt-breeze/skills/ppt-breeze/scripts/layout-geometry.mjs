// Reduce Office parts to geometry while each slide is still in memory. No
// text, object names, relationship targets or document properties leave here.
import {openPackage} from './intake.mjs'

const child=(n,k)=>n?.children.find(c=>c.name===k)
const all=(n,k)=>n?.children.filter(c=>c.name===k)||[]
const yes=v=>/^(1|true|on)$/i.test(v)
const attr=(n,k)=>n?.a[k]??n?.a[Object.keys(n.a).find(a=>a.endsWith(':'+k))]
const num=v=>/^-?\d{1,14}$/.test(v)?Number(v):NaN
const area=b=>b.w*b.h
const requirePart=ok=>{if(!ok)throw Error('无法确认演示结构、页面顺序或内部引用。')}
const treeOf=n=>child(child(n,'cSld'),'spTree')

// Only the three kinds of structural links below may name another ZIP part.
// A relative ".." is legitimate between siblings, never above package root.
async function relations(part,file,type){
  const dir=file.slice(0,file.lastIndexOf('/')+1)
  const rels=await part(dir+'_rels/'+file.slice(dir.length)+'.rels',type!=='slide')
  requirePart(!rels||rels.name==='Relationships')
  const paths=new Map(),external=new Set(),ids=new Set()
  for(const rel of all(rels,'Relationship')){
    const {Id,Target,TargetMode,Type}=rel.a
    requirePart(Id&&!ids.has(Id))
    ids.add(Id)
    if(TargetMode&&TargetMode!=='Internal')external.add(Id)
    if(!Type?.endsWith('/'+type))continue
    requirePart(Target&&!external.has(Id))
    const target=decodeURIComponent(Target)
    requirePart(!/^\/\/|[:\\?#\0-\x1f]/.test(target))
    const parts=target.startsWith('/')?[]:dir.split('/').slice(0,-1)
    for(const segment of target.split('/')){
      if(segment==='.'||segment==='')continue
      if(segment==='..'){requirePart(parts.length);parts.pop()}
      else parts.push(segment)
    }
    requirePart(parts.length===3&&parts[0]==='ppt'&&parts[1]===type+'s'&&/\.xml$/.test(parts[2]))
    paths.set(Id,parts.join('/'))
  }
  requirePart(type==='slide'||paths.size<=1)
  return {paths,external,first:paths.values().next().value}
}

function* contents(node){
  for(const c of node?.children||[]){
    if(c.name==='AlternateContent')yield* contents(child(c,'Choice')||child(c,'Fallback'))
    else yield c
  }
}
const metaOf=n=>n.children.find(c=>/^nv(?:Sp|Pic|GraphicFrame|GrpSp|CxnSp)Pr$/.test(c.name))
const placeholder=n=>child(child(metaOf(n),'nvPr'),'ph')?.a
const xfrmOf=n=>child(child(n,'spPr')||child(n,'grpSpPr')||n,'xfrm')
const role=t=>t==='ctrTitle'?'title':/^(obj|subTitle|pic|chart|tbl|media|clipArt|dgm)$/.test(t)?'body':t
function coords(n){
  const x=xfrmOf(n),p=child(x,'off')?.a,s=child(x,'ext')?.a
  // A malformed explicit coordinate must not silently inherit a valid one.
  return {...p&&{x:num(p.x),y:num(p.y)},...s&&{w:num(s.cx),h:num(s.cy)},
    ...x?.a.rot!=null&&{angle:num(x.a.rot)},...x?.a.flipH!=null&&{flipH:yes(x.a.flipH)},
    ...x?.a.flipV!=null&&{flipV:yes(x.a.flipV)}}
}
const indexKey=ph=>num(ph.idx??'0')
function placeholders(doc,master){
  const byIndex=new Map(),byRole=new Map()
  for(const n of contents(treeOf(doc))){
    const ph=placeholder(n)
    if(!ph)continue
    const type=ph.type||'obj',index=indexKey(ph),r=role(type)
    const base=master?.byRole.get(r)
    const value={type,box:{...base?.box,...coords(n)}}
    if(Number.isInteger(index))byIndex.set(index,byIndex.has(index)?null:value)
    // The master is matched by type. Its body may have a different index.
    if(!byRole.has(r)||type===r)byRole.set(r,value)
  }
  return {byIndex,byRole}
}

// Compose transformations in physical units before normalizing x and y.
// Rotating normalized coordinates would distort a non-square slide.
function project(parent,b,source={x:0,y:0,w:1,h:1}){
  const {x,y,w,h,angle=0}=b
  if(![x,y,w,h,angle,source.x,source.y,source.w,source.h].every(Number.isFinite)||
    w<=0||h<=0||source.w<=0||source.h<=0)return null
  const radians=angle*Math.PI/10800000,co=Math.cos(radians),si=Math.sin(radians)
  return (u,v)=>{
    const dx=((u-source.x)/source.w-.5)*w*(b.flipH?-1:1)
    const dy=((v-source.y)/source.h-.5)*h*(b.flipV?-1:1)
    return parent(x+w/2+co*dx-si*dy,y+h/2+si*dx+co*dy)
  }
}
function bounds(parent,box,counters){
  const point=project(parent,box)
  if(!point){counters.invalid++;return}
  const corners=[point(0,0),point(1,0),point(1,1),point(0,1)]
  const xx=corners.map(v=>v[0]),yy=corners.map(v=>v[1])
  const l=Math.min(...xx),t=Math.min(...yy),r=Math.max(...xx),b=Math.max(...yy)
  const x=Math.max(0,l),y=Math.max(0,t),w=Math.min(1,r)-x,h=Math.min(1,b)-y
  if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0||w*h<(r-l)*(b-t)*.35){
    counters.invalid++;return
  }
  if(l<-.001||t<-.001||r>1.001||b>1.001)counters.clipped++
  return {x,y,w,h}
}

function detect(n,external){
  const graph=child(child(n,'graphic'),'graphicData')
  if(graph){
    const chart=child(graph,'chart')
    if(chart&&!external.has(attr(chart,'id')))return 'chart'
    if(child(graph,'tbl'))return 'table'
    if(child(graph,'relIds'))return 'diagram'
    return null
  }
  const fill=child(n,'blipFill')||child(child(n,'spPr'),'blipFill')
  if(n.name==='pic'||fill){
    const blip=child(fill,'blip'),embed=attr(blip,'embed')
    if((attr(blip,'link')&&!embed)||external.has(embed))return null
    return 'picture'
  }
  let text=false,math=false
  function visit(c){
    if(c.name==='oMath'||c.name==='oMathPara')math=true
    else if(c.name==='t'&&c.text.trim())text=true
    else for(const v of contents(c))visit(v)
  }
  const body=child(n,'txBody')
  if(body)visit(body)
  return math?'equation':text?'text':'shape'
}

function geometry(tree,size,layout,master,external){
  const counters={invalid:0,clipped:0,inherited:0,ignored:0,background:0}
  const objects=[]
  function visit(node,parent,depth){
    let strokes=0
    for(const n of contents(node)){
      if(!['sp','pic','graphicFrame','grpSp','cxnSp'].includes(n.name))continue
      const meta=child(metaOf(n),'cNvPr')?.a
      if(yes(meta?.hidden))continue
      if(n.name==='cxnSp'){strokes++;continue}
      const own=coords(n)
      if(n.name==='grpSp'){
        const x=xfrmOf(n),start=objects.length
        const p=child(x,'chOff')?.a,s=child(x,'chExt')?.a
        const nested=x?project(parent,own,{x:num(p?.x),y:num(p?.y),w:num(s?.cx),h:num(s?.cy)}):parent
        if(!nested||depth>24){counters.invalid++;continue}
        const primitives=visit(n,nested,depth+1)
        // A cluster of native paths and labels is useful as one diagram.
        // Never reproduce its strokes. Do not swallow data frames or photos.
        if(x&&primitives>=3&&objects.slice(start).every(v=>v.kind==='text')){
          const b=bounds(parent,own,counters)
          if(b&&area(b)>=.012&&area(b)<.85){
            objects.length=start
            objects.push({...b,kind:'diagram'})
          }
        }
        continue
      }
      const ph=placeholder(n)
      const template=ph&&layout?.byIndex.get(indexKey(ph))
      const type=ph?.type||template?.type||'obj'
      if(['dt','ftr','hdr','sldNum','sldImg'].includes(type)||/^(Page number|Source)$/.test(meta?.name))continue
      let kind=detect(n,external)
      if(!kind){counters.ignored++;continue}
      if(kind==='shape'){strokes++;continue}
      const base=ph&&master?.byRole.get(role(type))
      const box={...base?.box,...template?.box,...own}
      const b=bounds(parent,box,counters)
      if(!b)continue
      if(ph&&(own.w==null||own.x==null))counters.inherited++
      if(kind==='picture'&&area(b)>.88){counters.background++;continue}
      if(kind==='text'&&(role(type)==='title'||meta?.name==='Title'))kind='heading'
      if(area(b)<(kind==='picture'?.006:.0012)||b.w<.012||b.h<.012){
        counters.ignored++;continue
      }
      objects.push({...b,kind})
    }
    return strokes
  }
  visit(tree,(x,y)=>[x/size.w,y/size.h],0)
  return {objects,counters}
}

export async function readLayout(bytes,JSZip){
  const part=await openPackage(bytes,JSZip)
  const types=await part('[Content_Types].xml')
  const main=all(types,'Override').filter(n=>n.a.PartName==='/ppt/presentation.xml')
  requirePart(types.name==='Types'&&main.length===1&&
    main[0].a.ContentType==='application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'&&
    !types.children.some(n=>/macroEnabled|vbaProject|vbaData/i.test(n.a.ContentType)))
  const file='ppt/presentation.xml',doc=await part(file),size=child(doc,'sldSz')?.a
  const w=num(size?.cx),h=num(size?.cy),ids=all(child(doc,'sldIdLst'),'sldId')
  requirePart(doc.name==='presentation'&&w>0&&h>0&&w/h>=.25&&w/h<=4&&ids.length>0&&ids.length<=250)
  const {paths}=await relations(part,file,'slide')
  const cache=new Map(),pages=[],seen=new Set()
  async function load(name,isMaster=false){
    if(!name)return {}
    if(cache.has(name))return cache.get(name)
    const template=await part(name)
    requirePart(template.name===(isMaster?'sldMaster':'sldLayout')&&treeOf(template))
    const master=isMaster?undefined:(await load((await relations(part,name,'slideMaster')).first,true)).map
    const out={map:placeholders(template,master),master}
    cache.set(name,out)
    return out
  }
  for(const [i,id] of ids.entries()){
    const keys=Object.keys(id.a).filter(k=>k.endsWith(':id'))
    const name=paths.get(id.a[keys[0]])
    requirePart(keys.length===1&&name&&!seen.has(name))
    seen.add(name)
    const slide=await part(name),tree=treeOf(slide),page=i+1
    requirePart(slide.name==='sld'&&tree)
    if(/^(0|false|off)$/i.test(slide.a.show)){pages.push({page,skip:'hidden'});continue}
    const {first,external}=await relations(part,name,'slideLayout')
    const {map,master}=await load(first)
    const result=geometry(tree,{w,h},map,master,external)
    if(result.objects.length>120)pages.push({page,skip:'complex'})
    else pages.push({page,...result})
  }
  return {aspect:w/h,pages}
}
