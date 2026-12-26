// The bundled writer numbers chart parts across its module lifetime. A second
// export in the same Node process must still match the first one, including
// the separately generated step deck. Renumber only freshly authored packages.
export async function numberChartParts(zip){
  const paths=Object.keys(zip.files)
  const ids=paths.flatMap(path=>{
    const m=path.match(/^ppt\/charts\/chart(\d+)\.xml$/)
    return m?[Number(m[1])]:[]
  }).sort((a,b)=>a-b)
  if(ids.every((id,i)=>id===i+1))return
  const rank=new Map(ids.map((id,i)=>[id,i+1]))
  const remap=(_,prefix,id,suffix)=>{
    const n=rank.get(Number(id))
    if(!n)throw Error('原生图表或工作簿的关联编号不正确')
    return prefix+n+suffix
  }
  const chartRefs=xml=>xml.replace(/((?:Target|PartName)="(?:\/ppt\/|\.\.\/)charts\/chart)(\d+)(\.xml")/g,remap)
  const bookRefs=xml=>xml.replace(/(Target="(?:\/ppt\/|\.\.\/)embeddings\/Microsoft_Excel_Worksheet)(\d+)(\.xlsx")/g,remap)
  for(const path of paths.filter(k=>k==='[Content_Types].xml'||/^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(k))){
    const xml=await zip.file(path).async('string')
    const next=chartRefs(xml)
    if(next!==xml)zip.file(path,next)
  }
  // Sorted numeric IDs only move downward, so the next unread file is
  // never overwritten. Do not touch text, hyperlinks, or chart formulas.
  for(const [id,n] of rank){
    const names=i=>['ppt/charts/chart'+i+'.xml','ppt/charts/_rels/chart'+i+'.xml.rels','ppt/embeddings/Microsoft_Excel_Worksheet'+i+'.xlsx']
    const next=names(n)
    for(const [j,path] of names(id).entries()){
      const part=zip.file(path)
      if(!part)throw Error('原生图表缺少关联文件 '+path)
      const data=j===1?bookRefs(await part.async('string')):await part.async('uint8array')
      if(path!==next[j])zip.remove(path)
      zip.file(next[j],data)
    }
  }
}
