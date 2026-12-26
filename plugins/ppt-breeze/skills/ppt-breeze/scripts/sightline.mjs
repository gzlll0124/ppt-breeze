// Check only the movement the author actually declared. Free compositions,
// backtracking comparisons and unlabelled anchors need a human reading.
function center(nodes){
  if(!nodes.length)return null
  const bounds=nodes.map(v=>v.type==='rule'?[v.x,v.y,v.x2,v.y2]:[v.x,v.y,v.x+v.w,v.y+v.h])
  const mid=i=>{
    const a=bounds.flatMap(b=>[b[i],b[i+2]])
    return Math.round((Math.min(...a)+Math.max(...a))/2)
  }
  return [mid(0),mid(1)]
}
export function inspectRoute(plan,page){
  const {route='free',intent='',steps}=plan
  const stops=steps.map((s,i)=>{
    const ids=s.highlight.length?s.highlight:s.show
    const nodes=page.nodes.filter(n=>n.partId&&ids.includes(n.partId))
    return {step:i,cue:s.cue,ids,center:center(nodes)}
  })
  const notes=[]
  if(route!=='free'){
    const axis=route==='right'?0:1,slack=axis?48:72
    for(let i=1;i<stops.length;i++){
      const a=stops[i-1].center,b=stops[i].center
      if(!a||!b)continue
      if(b[axis]<a[axis]-slack)notes.push('第 '+plan.page+' 页第 '+i+' 次点击的对象中心从 '+a[axis]+' 回到 '+b[axis]+'，和预先选的'+(axis?'从上往下':'从左往右')+'顺序相反。')
    }
  }
  return {page:plan.page,intent,route,stops,notes}
}
