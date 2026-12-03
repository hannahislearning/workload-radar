import { useLayoutEffect, useRef } from 'react'

const branchToken={heat:'heat',inbox:'inbox',dashboard:'work',tasks:'work',handoff:'handoff'}

function curvePoint(from,to,middle,t) {
  return from.map((value,index)=>(1-t)**2*value+2*t*(1-t)*middle[index]+t*t*to[index])
}

function nodePort(from,to,[hw,hh]=[0,0]) {
  const dx=to[0]-from[0],dy=to[1]-from[1]
  const travel=Math.min(.43,hw/(Math.abs(dx)||.001),hh/(Math.abs(dy)||.001))
  return [from[0]+dx*travel,from[1]+dy*travel]
}

function edgeControl(from,to) {
  const [x,y]=from,[u,v]=to
  const dx=u-x,dy=v-y,length=Math.hypot(dx,dy)||1
  const bend=Math.min(20,Math.abs(dy)*.12)
  return [(x+u)/2+bend*dy/length,(y+v)/2-bend*dx/length]
}

function inside([x,y],{left,top,right,bottom},margin=0) {
  return x>=left-margin&&x<=right+margin&&y>=top-margin&&y<=bottom+margin
}

export function routeTransfer(fromCenter,toCenter,fromSize,toSize,obstacles,width,height) {
  const [x,y]=fromCenter,[u,v]=toCenter
  const dx=u-x,dy=v-y,length=Math.hypot(dx,dy)||1
  const centerX=(x+u)/2,centerY=(y+v)/2
  const baseBend=Math.min(64,Math.max(25,Math.abs(dy)*.22))
  const offsets=[baseBend,-baseBend,0]
  const maxBend=Math.min(560,Math.max(width,height))
  for (let bend=baseBend+32;bend<=maxBend;bend+=32) offsets.push(bend,-bend)

  let fallback
  for (const bend of offsets) {
    const middle=[centerX+bend*dy/length,centerY-bend*dx/length]
    const from=nodePort(fromCenter,middle,fromSize),to=nodePort(toCenter,middle,toSize)
    fallback??={from,to,middle,obstacles}
    const samples=Math.ceil((length+Math.abs(bend)*2)/8)
    let clear=true
    for (let step=0;step<=samples;step++) {
      const point=curvePoint(from,to,middle,step/samples)
      if (!inside(point,{left:8,top:8,right:width-8,bottom:height-8})||
          obstacles.some(box=>inside(point,box,5))) {
        clear=false
        break
      }
    }
    if (clear) return {from,to,middle}
  }
  return fallback
}

export function planTransferRoute(fromId,toId,anchors,sizes,width,height,drift) {
  // Route around the whole float range and keep the ends under their cards.
  const clearance=16+Math.ceil(drift)
  const innerSize=id=>(sizes.get(id)??[0,0]).map(half=>Math.max(0,half-drift-2))
  const obstacles=Object.entries(anchors).filter(([id])=>id!==fromId&&id!==toId).map(([id,[x,y]])=>{
    const [halfWidth,halfHeight]=sizes.get(id)??[0,0]
    return {left:x-halfWidth-clearance,top:y-halfHeight-clearance,right:x+halfWidth+clearance,bottom:y+halfHeight+clearance}
  })
  return routeTransfer(anchors[fromId],anchors[toId],innerSize(fromId),innerSize(toId),obstacles,width,height)
}

function drawEdge(ctx,{from,to,middle,obstacles},color,phase,count,primary,width,height) {
  const dashed=count!==undefined
  const [x,y]=from,[u,v]=to
  if (obstacles?.length) {
    ctx.save()
    // Tight layouts can leave no clear curve. Leave a gap around each card.
    for (const {left,top,right,bottom} of obstacles) {
      ctx.beginPath()
      ctx.rect(0,0,width,height)
      ctx.rect(Math.max(0,left),Math.max(0,top),Math.min(width,right)-Math.max(0,left),Math.min(height,bottom)-Math.max(0,top))
      ctx.clip('evenodd')
    }
  }
  ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(...middle,u,v)
  ctx.lineCap='round';ctx.strokeStyle=color
  ctx.setLineDash(dashed ? [7, 7] : [])
  ctx.lineDashOffset=dashed ? -phase*20 : 0
  ctx.lineWidth=dashed||primary?2:1.4
  ctx.globalAlpha=primary?1:.88
  ctx.stroke()
  if (dashed) {
    ctx.fillStyle='#ffdc99';ctx.beginPath()
    ctx.arc(...curvePoint(from,to,middle,phase*.58%1),3,0,Math.PI*2);ctx.fill()
    if (count>0) {
      const [left,top]=curvePoint(from,to,middle,.5)
      ctx.fillStyle='#e7bd78';ctx.fillRect(left-9,top-9,18,18)
      ctx.fillStyle='#30251a';ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.fillText(String(count),left,top+4)
    }
  }
  ctx.globalAlpha=1
  if (obstacles?.length) ctx.restore()
}

export function distanceToCurve(x,y,{from,to,middle,obstacles}) {
  if (obstacles?.some(box=>inside([x,y],box))) return Infinity
  let best=Infinity
  for (let step=0;step<12;step++) {
    const [ax,ay]=curvePoint(from,to,middle,step/12)
    const [bx,by]=curvePoint(from,to,middle,(step+1)/12)
    const dx=bx-ax,dy=by-ay
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)))
    best=Math.min(best,Math.hypot(x-ax-t*dx,y-ay-t*dy))
  }
  return best
}

export function spaceGraphNodes(positions,sizes,width,height,compact,gap) {
  const occupied=[]
  const anchors={}
  for (const [id,position] of Object.entries(positions)) {
    if (!sizes.has(id)) continue
    const [halfWidth,halfHeight]=sizes.get(id)
    const insetX=Math.min(width/2,halfWidth+8)
    const insetY=Math.min(height/2,halfHeight+8)
    const clampX=x=>Math.max(insetX,Math.min(width-insetX,x))
    const clampY=y=>Math.max(insetY,Math.min(height-insetY,y))
    const [fractionX,fractionY]=position[Number(compact)]
    const targetX=clampX(fractionX*width),targetY=clampY(fractionY*height)
    const xs=new Set([targetX]),ys=new Set([targetY])
    for (const box of occupied) {
      xs.add(clampX(box.left-halfWidth-gap))
      xs.add(clampX(box.right+halfWidth+gap))
      ys.add(clampY(box.top-halfHeight-gap))
      ys.add(clampY(box.bottom+halfHeight+gap))
    }
    let best=[targetX,targetY],bestScore=Infinity
    for (const x of xs) for (const y of ys) {
      // Prefer the designed branch position, with a little more tolerance vertically.
      const distance=(1.2*(x-targetX))**2+(y-targetY)**2
      if (distance>=bestScore) continue
      const overlaps=occupied.some(box=>x+halfWidth+gap>box.left+.01&&x-halfWidth-gap<box.right-.01&&
        y+halfHeight+gap>box.top+.01&&y-halfHeight-gap<box.bottom-.01)
      if (!overlaps) {best=[x,y];bestScore=distance}
    }
    const [x,y]=best
    anchors[id]=best
    occupied.push({left:x-halfWidth,right:x+halfWidth,top:y-halfHeight,bottom:y+halfHeight})
  }
  return anchors
}

export function usePublishedGraphLayout({graph,canvas,nodes,layoutKey,focusNode,paused,edgeLabels}) {
  const last=useRef({focusNode:null,centers:{}})
  const activeEdges=useRef([])
  useLayoutEffect(()=>{
    const {positions,edges}=JSON.parse(layoutKey)
    const element=graph.current,surface=canvas.current,ctx=surface.getContext('2d')
    if (!ctx) return
    const reduced=matchMedia('(prefers-reduced-motion: reduce)')
    const list=matchMedia('(max-width: 600px)')
    const style=getComputedStyle(element)
    const colors=Object.fromEntries(Object.entries(branchToken).map(([tone,token])=>[tone,style.getPropertyValue('--radar-branch-'+token).trim()||'#6c584c']))
    const previous=last.current,focusChanged=focusNode!==previous.focusNode
    let frame=0,lastFrame=0,width=0,height=0,dpi=0,started,drift=0,anchors={}
    const sizes=new Map()
    const transferRoutes=new Map()

    function draw(time) {
      if (list.matches) return
      started??=time
      const still=paused||reduced.matches
      const phase=still?0:time/1000
      const progress=focusChanged&&!still?1-(1-Math.min(Math.max(0,time-started)/320,1))**3:1
      const centers={}
      ctx.clearRect(0,0,width,height)
      for (const [index,[id,[x,y]]] of Object.entries(anchors).entries()) {
        const node=nodes.current.get(id)
        if (!node) continue
        const nx=x+(phase?Math.sin(phase*.74+index*1.6)*drift:0)
        const ny=y+(phase?Math.cos(phase*.68+index*.94)*drift:0)
        const [px,py]=previous.centers[id]??previous.centers[focusNode]??[nx,ny]
        const positionX=px+(nx-px)*progress,positionY=py+(ny-py)*progress
        centers[id]=[positionX,positionY]
        node.style.translate=positionX+'px '+positionY+'px'
      }
      activeEdges.current=edges.flatMap(([fromId,toId,tone,label,count])=>{
        const a=centers[fromId],b=centers[toId]
        if (!a||!b||fromId===toId) return []
        let route
        if (count===undefined) {
          const from=nodePort(a,b,sizes.get(fromId)),to=nodePort(b,a,sizes.get(toId))
          route={from,to,middle:edgeControl(from,to)}
        } else {
          const key=JSON.stringify([fromId,toId])
          if (!transferRoutes.has(key)) {
            transferRoutes.set(key,planTransferRoute(fromId,toId,anchors,sizes,width,height,drift))
          }
          route=transferRoutes.get(key)
        }
        drawEdge(ctx,route,count===undefined?colors[tone]:colors.handoff,phase,count,fromId==='root'||fromId===focusNode,width,height)
        return [{...route,label:label??edgeLabels[toId]??(tone==='tasks'?'Scheduled tasks':'Workload')}]
      })
      last.current={focusNode,centers}
    }
    function animate(time) {
      if (time-lastFrame>30) {draw(time);lastFrame=time}
      frame=requestAnimationFrame(animate)
    }
    function measure() {
      transferRoutes.clear()
      const nextWidth=element.clientWidth,nextHeight=element.clientHeight,nextDpi=Math.min(devicePixelRatio,2)
      if (width!==nextWidth||height!==nextHeight||dpi!==nextDpi) {
        width=nextWidth;height=nextHeight;dpi=nextDpi
        surface.width=Math.round(width*dpi);surface.height=Math.round(height*dpi)
        ctx.setTransform(dpi,0,0,dpi,0,0)
      }
      sizes.clear()
      for (const [id,node] of nodes.current) sizes.set(id,[node.offsetWidth/2,node.offsetHeight/2])
      const compact=width<1080
      drift=compact||height<480?1.7:4.5
      anchors=list.matches?{}:spaceGraphNodes(positions,sizes,width,height,compact,8+2*drift)
      draw(performance.now())
    }
    function restart() {
      cancelAnimationFrame(frame)
      measure()
      if (!paused&&!reduced.matches&&!list.matches) frame=requestAnimationFrame(animate)
    }
    restart()
    const observer=new ResizeObserver(measure)
    observer.observe(element)
    for (const node of nodes.current.values()) observer.observe(node)
    reduced.addEventListener('change',restart);list.addEventListener('change',restart)
    return ()=>{
      cancelAnimationFrame(frame);observer.disconnect()
      reduced.removeEventListener('change',restart);list.removeEventListener('change',restart)
    }
  },[graph,canvas,nodes,layoutKey,focusNode,paused,edgeLabels])
  return activeEdges
}
