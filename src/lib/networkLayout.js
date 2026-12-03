const TAU = 2 * Math.PI
const clamp = (value,min,max)=>Math.max(min,Math.min(max,value))
const length = (a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])

export function computeLayout({ nodes,edges,anchor },{width,height,top=0,bottom=0},pins={}) {
  const byId = new Map(nodes.map(node=>[node.id,node]))
  if (!byId.has(anchor)) return { points:{},scale:1 }
  const padding = width<850?12:16
  const children = new Map(nodes.map(node=>[node.id,[]]))
  const claimed = new Set([anchor])
  for (const [from,to] of edges) {
    if (byId.has(from)&&byId.has(to)&&!claimed.has(to)) {
      children.get(from).push(to)
      claimed.add(to)
    }
  }
  for (const node of nodes) if (!claimed.has(node.id)) children.get(anchor).push(node.id)
  for (const group of children.values()) group.sort((a,b)=>a.localeCompare(b,'en'))
  const weights = new Map()
  function weight(id) {
    const total = 1+children.get(id).reduce((sum,child)=>sum+weight(child),0)
    weights.set(id,total)
    return total
  }
  weight(anchor)
  const rings = []
  function distribute(id, depth, start, sweep) {
    const node=byId.get(id)
    const angle=start+sweep/2
    const ring=rings[depth]??=[]
    ring.push({...node,ux:Math.cos(angle),uy:Math.sin(angle),halo:Math.hypot(node.w,node.h)/2})
    const group=children.get(id)
    const share = child=>Math.sqrt(weights.get(child))
    const sum=group.reduce((total,child)=>total+share(child),0)
    let next=start
    for (const child of group) {
      const span=sweep*share(child)/sum
      distribute(child,depth+1,next,span)
      next+=span
    }
  }
  distribute(anchor,0,-Math.PI/2,TAU)
  const world={}
  const stretch=clamp(width/Math.max(1,height-top-bottom),1,1.85)
  let radius=0, previousHalo=0
  for (const [depth,ring] of rings.entries()) {
    const halo=Math.max(...ring.map(node=>node.halo))
    if (depth) {
      radius+=previousHalo+halo+padding
      for (let i=0;i<ring.length;i++) for (let j=i+1;j<ring.length;j++) {
        const a=ring[i],b=ring[j]
        const x=Math.abs(a.ux-b.ux),y=Math.abs(a.uy-b.uy)
        radius=Math.max(radius,Math.min(((a.w+b.w)/2+padding)/x,((a.h+b.h)/2+padding)/y))
      }
    }
    for (const node of ring) world[node.id]=[node.ux*radius*stretch,node.uy*radius]
    previousHalo=halo
  }
  const extentX=Math.max(...nodes.map(node=>Math.abs(world[node.id][0])+node.w/2))
  const extentY=Math.max(...nodes.map(node=>Math.abs(world[node.id][1])+node.h/2))
  const center=[width/2,(height+top-bottom)/2]
  const margin=14
  const scale=Math.max(.01,Math.min(1,(width/2-margin)/extentX,((height-top-bottom)/2-margin)/extentY))
  const boxes = []
  const points={}
  function place(node, point, fit) {
    const hw=node.w*fit/2,hh=node.h*fit/2, gap=Math.max(4,padding*fit)
    const within=([x,y])=>[clamp(x,hw+margin,width-hw-margin),clamp(y,top+hh+margin,height-bottom-hh-margin)]
    const valid=([x,y])=>boxes.every(box=>Math.abs(x-box.x)>=hw+box.hw+gap||Math.abs(y-box.y)>=hh+box.hh+gap)
    let chosen=within(point)
    if (!valid(chosen)) {
      const step=Math.max(6,gap)
      search: for (let distance=step;distance<Math.hypot(width,height);distance+=step) {
        const samples=Math.max(8,Math.ceil(TAU*distance/step))
        for (let i=0;i<samples;i++) {
          const angle=TAU*i/samples
          const test=within([point[0]+Math.cos(angle)*distance,point[1]+Math.sin(angle)*distance])
          if (valid(test)) { chosen=test;break search }
        }
      }
    }
    const isValid=valid(chosen)
    points[node.id]=chosen
    boxes.push({x:chosen[0],y:chosen[1],hw,hh})
    return isValid
  }
  if (!nodes.some(node=>node.id!==anchor&&pins[node.id])) {
    for (const node of nodes) points[node.id]=world[node.id].map((value,axis)=>center[axis]+value*scale)
    return { points,scale }
  }
  for (let fit=scale;fit>.04;fit*=.86) {
    boxes.length=0
    place(byId.get(anchor),center,fit)
    const requested=nodes.filter(node=>node.id!==anchor&&pins[node.id])
    const others=rings.flat().filter(node=>node.id!==anchor&&!pins[node.id])
    if (requested.every(node=>place(node,[pins[node.id][0]*width,pins[node.id][1]*height],fit))&&
      others.every(node=>place(node,world[node.id].map((value,axis)=>center[axis]+value*fit),fit))) return {points,scale:fit}
  }
  for (const node of nodes) points[node.id]=world[node.id].map((value,axis)=>center[axis]+value*scale)
  return {points,scale}
}

function segmentIntersects(a,b,box) {
  let low=0,high=1
  for (const [axis,min,max] of [[0,box.left,box.right],[1,box.top,box.bottom]]) {
    const d=b[axis]-a[axis]
    if (Math.abs(d)<1e-8) {
      if (a[axis]<=min||a[axis]>=max) return false
      continue
    }
    const t1=(min-a[axis])/d,t2=(max-a[axis])/d
    low=Math.max(low,Math.min(t1,t2))
    high=Math.min(high,Math.max(t1,t2))
    if (low>=high-1e-8) return false
  }
  return true
}

function edgeBoxes(nodes,points,scale) {
  return nodes.flatMap(({id,w,h})=>{
    if (!points[id]) return []
    const [x,y]=points[id],hw=w*scale/2+3,hh=h*scale/2+3
    return [{id,left:x-hw,right:x+hw,top:y-hh,bottom:y+hh}]
  })
}

export function clearAnimatedEdges(nodes,points,scale,edges) {
  const boxes=edgeBoxes(nodes,points,scale)
  return edges.filter(edge=>edge.points.every((point,i)=>i===0||boxes.every(box=>
    box.id===edge.from||box.id===edge.to||!segmentIntersects(edge.points[i-1],point,box))))
}

function badgePoint(path,obstacles) {
  const segments=path.slice(1).map((end,i)=>({from:path[i],end,size:length(path[i],end)})).sort((a,b)=>b.size-a.size)
  for (const {from,end,size} of segments) {
    for (const t of [.5,.36,.64,.22,.78]) {
      if (Math.min(t,1-t)*size<13) continue
      const point=from.map((value,i)=>value+(end[i]-value)*t)
      if (obstacles.every(box=>point[0]+10<=box.left||point[0]-10>=box.right||point[1]+10<=box.top||point[1]-10>=box.bottom)) return point
    }
  }
  return null
}

export function routeEdges(nodes, edges, points, scale) {
  const boxes=edgeBoxes(nodes,points,scale)
  return edges.flatMap(([from,to,tone,label,count])=>{
    if (from===to||!points[from]||!points[to]) return []
    const start=points[from],end=points[to]
    const obstacles=boxes.filter(box=>box.id!==from&&box.id!==to)
    const clear=(a,b)=>!obstacles.some(box=>segmentIntersects(a,b,box))
    const result=path=>({from,to,tone,label,count,points:path,badge:count>0?badgePoint(path,boxes):null})
    if (clear(start,end)) return [result([start,end])]
    const corners=[start,end,...obstacles.flatMap(({left,right,top,bottom})=>[[left,top],[left,bottom],[right,top],[right,bottom]])]
    const costs=corners.map((_,i)=>i===0?0:Infinity), prev=[],visited=new Set()
    while (visited.size<corners.length) {
      let i=-1
      for (let j=0;j<corners.length;j++) if (!visited.has(j)&&Number.isFinite(costs[j])&&(i<0||costs[j]<costs[i])) i=j
      if (i<0||i===1) break
      visited.add(i)
      for (let j=1;j<corners.length;j++) {
        if (visited.has(j)) continue
        const cost=costs[i]+length(corners[i],corners[j])+2
        if (cost<costs[j]&&clear(corners[i],corners[j])) {costs[j]=cost;prev[j]=i}
      }
    }
    if (prev[1]===undefined) return []
    const path=[]
    for (let i=1;i!==undefined;i=prev[i]) path.push(corners[i])
    return [result(path.reverse())]
  })
}
