import { useLayoutEffect, useRef } from 'react'
import { clearAnimatedEdges, computeLayout, routeEdges } from '../lib/networkLayout.js'

const palette={ heat:'#79caaa',inbox:'#9daff4',dashboard:'#e2b270',tasks:'#e2b270',handoff:'#d69cdc' }
const pinKey='workload-radar-layout-pins'
const duration=380

function readPins() {
  try { return JSON.parse(localStorage.getItem(pinKey))??{} } catch { return {} }
}

function drawEdge(ctx, edge, badge=true) {
  const path=edge.points
  ctx.beginPath()
  ctx.moveTo(...path[0])
  for (const point of path.slice(1)) ctx.lineTo(...point)
  const dashed=edge.count!==undefined
  ctx.lineWidth=dashed?2:1
  ctx.strokeStyle=dashed?'#f0c57d':palette[edge.tone]
  ctx.setLineDash(dashed?[7,7]:[])
  ctx.stroke()
  if (badge&&edge.badge) {
    const [x,y]=edge.badge
    ctx.fillStyle='#e7bd78';ctx.fillRect(x-9,y-9,18,18)
    ctx.fillStyle='#30251a';ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.fillText(String(edge.count),x,y+4)
  }
}

export function distanceToPath(x,y,points) {
  let best=Infinity
  for (let i=1;i<points.length;i++) {
    const [ax,ay]=points[i-1],[bx,by]=points[i]
    const dx=bx-ax,dy=by-ay
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)))
    best=Math.min(best,Math.hypot(x-ax-t*dx,y-ay-t*dy))
  }
  return best
}

export function useNetworkLayout({ graph,canvas,nodes,layoutKey,scope,paused }) {
  const rendered=useRef({points:{},scale:1})
  const drag=useRef(null)
  const suppressed=useRef(false)
  const saved=useRef(null)
  const controls=useRef(null)
  const activeEdges=useRef([])

  useLayoutEffect(()=>{
    const element=graph.current,surface=canvas.current
    const ctx=surface.getContext('2d')
    if (!ctx) return
    if (!saved.current) saved.current=readPins()
    const pins=saved.current[scope]??={}
    const {anchor,edges,secondary}=JSON.parse(layoutKey)
    const drawn=[...edges,...secondary]
    const reduced=matchMedia('(prefers-reduced-motion: reduce)')
    const list=matchMedia('(max-width: 600px)')
    const overlays=[...element.querySelectorAll('.network-controls,.network-department:not(.network-node),.network-focus-bar,.network-handoff-status')]
    let frame=0,queued=0,lastKey='',viewport,measured=[],target

    function paint(points,scale,routes,entries,progress=1) {
      rendered.current={points,scale}
      ctx.clearRect(0,0,viewport.width,viewport.height)
      for (const item of measured) {
        const node=nodes.current.get(item.id),point=points[item.id]
        if (!node||!point) continue
        node.style.translate=point[0]+'px '+point[1]+'px'
        const entering=entries.has(item.id)
        node.style.setProperty('--network-scale',scale*(entering ? .78+.22*progress : 1))
        node.style.opacity=entering?String(Math.min(1,progress*1.6)):''
      }
      const paths=routes.map(edge=>{
        const path=edge.points.map((point,index)=>index===0?points[edge.from]:index===edge.points.length-1?points[edge.to]:point)
        return {...edge,points:path}
      })
      activeEdges.current=progress===1?paths:clearAnimatedEdges(measured,points,scale,paths)
      for (const edge of activeEdges.current) drawEdge(ctx,edge,progress===1)
    }

    function refresh(force=false) {
      if (list.matches) {cancelAnimationFrame(frame);activeEdges.current=[];return}
      if (drag.current?.moved) return
      const width=element.clientWidth,height=element.clientHeight
      if (!width||!height) return
      const top=Math.max(0,...overlays.filter(item=>!item.classList.contains('network-handoff-status')).map(item=>item.offsetTop+item.offsetHeight))
      const bottom=Math.max(0,...overlays.filter(item=>item.classList.contains('network-handoff-status')).map(item=>height-item.offsetTop))
      viewport={ width,height,top,bottom }
      measured=[...nodes.current].map(([id,node])=>{
        const badge=node.querySelector('.network-count')
        return {id,w:node.offsetWidth+(badge?12:0),h:node.offsetHeight+(badge?12:0)}
      })
      const dpi=Math.min(window.devicePixelRatio||1,2)
      const key=JSON.stringify([viewport,measured,dpi])
      if (key===lastKey&&!force) return
      lastKey=key
      cancelAnimationFrame(frame)
      if (surface.width!==Math.round(width*dpi)||surface.height!==Math.round(height*dpi)) {
        surface.width=Math.round(width*dpi);surface.height=Math.round(height*dpi)
      }
      ctx.setTransform(dpi,0,0,dpi,0,0)
      target=computeLayout({nodes:measured,edges,anchor},viewport,pins)
      const routes=routeEdges(measured,drawn,target.points,target.scale)
      const previous=rendered.current
      const entries=new Set(measured.filter(node=>!previous.points[node.id]).map(node=>node.id))
      if (paused||reduced.matches||!Object.keys(previous.points).length) {paint(target.points,target.scale,routes,new Set());return}
      const origin={...previous.points}
      for (const id of entries) {
        const parent=edges.find(edge=>edge[1]===id)?.[0]
        origin[id]=previous.points[parent]??target.points[parent]??target.points[id]
      }
      let started
      function animate(time) {
        started??=time
        const progress=1-(1-Math.min(1,(time-started)/duration))**3
        const points=Object.fromEntries(Object.entries(target.points).map(([id,point])=>[id,
          point.map((value,i)=>origin[id][i]+(value-origin[id][i])*progress)]))
        paint(points,previous.scale+(target.scale-previous.scale)*progress,routes,entries,progress)
        if (progress<1) frame=requestAnimationFrame(animate)
      }
      animate(performance.now())
    }
    function schedule() {
      window.clearTimeout(queued)
      queued=window.setTimeout(()=>refresh(),75)
    }
    function persist() {
      try {localStorage.setItem(pinKey,JSON.stringify(saved.current))} catch { /* Keep the current session usable. */ }
    }
    controls.current={
      anchor,list,
      move(id,point) {
        if (!viewport||!target) return
        cancelAnimationFrame(frame)
        const current=rendered.current
        const points={...current.points,[id]:point}
        paint(points,current.scale,routeEdges(measured,drawn,points,current.scale),new Set())
      },
      pin(id,point) {
        if (!viewport) return
        pins[id]=[point[0]/viewport.width,point[1]/viewport.height]
        refresh(true)
        if (target?.points[id]) pins[id]=[target.points[id][0]/viewport.width,target.points[id][1]/viewport.height]
        persist()
      },
      reset() {
        for (const id of Object.keys(pins)) delete pins[id]
        persist();refresh(true)
      },
    }
    refresh()
    const observer=new ResizeObserver(schedule)
    for (const item of [element,...nodes.current.values(),...overlays]) observer.observe(item)
    const preferencesChanged=()=>refresh(true)
    reduced.addEventListener('change',preferencesChanged)
    list.addEventListener('change',preferencesChanged)
    return ()=>{
      cancelAnimationFrame(frame);window.clearTimeout(queued);observer.disconnect()
      reduced.removeEventListener('change',preferencesChanged);list.removeEventListener('change',preferencesChanged)
    }
  },[graph,canvas,nodes,layoutKey,scope,paused])

  function pointerDown(event) {
    suppressed.current=false
    const node=event.target.closest('.network-node')
    const id=node?.dataset.graphNode
    const controller=controls.current
    if (event.button!==0||!id||id===controller?.anchor||controller?.list.matches||
      (event.target.closest('button')&&event.target.closest('button')!==node)||!rendered.current.points[id]) return
    drag.current={id,pointerId:event.pointerId,x:event.clientX,y:event.clientY,start:rendered.current.points[id],moved:false}
  }
  function pointerMove(event) {
    const current=drag.current
    if (!current||current.pointerId!==event.pointerId) return
    if (!event.buttons) {drag.current=null;return}
    const dx=event.clientX-current.x,dy=event.clientY-current.y
    if (!current.moved&&Math.hypot(dx,dy)<5) return
    if (!current.moved) event.currentTarget.setPointerCapture(event.pointerId)
    current.moved=true
    controls.current?.move(current.id,[current.start[0]+dx,current.start[1]+dy])
  }
  function pointerUp(event) {
    const current=drag.current
    if (!current||current.pointerId!==event.pointerId) return
    drag.current=null
    if (!current.moved) return
    suppressed.current=event.type==='pointerup'
    controls.current?.pin(current.id,rendered.current.points[current.id])
  }
  function clickCapture(event) {
    if (!suppressed.current) return
    suppressed.current=false
    event.preventDefault();event.stopPropagation()
  }
  return { activeEdges,pointerDown,pointerMove,pointerUp,clickCapture,reset:()=>controls.current?.reset() }
}
