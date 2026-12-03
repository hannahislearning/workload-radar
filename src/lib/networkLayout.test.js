import { describe,expect,it } from 'vitest'
import { clearAnimatedEdges, computeLayout, routeEdges } from './networkLayout.js'

const viewport={width:1366,height:650,top:48,bottom:26}
const node=(id,w=135,h=62)=>({id,w,h})
function fixture(count) {
  const nodes=[node('root',150,114),node('inbox'),node('dashboard'),node('heat'),node('channels'),node('manager'),node('team')]
  const edges=[['root','inbox'],['root','dashboard'],['root','heat'],['inbox','channels'],['heat','manager'],['heat','team']]
  for (let i=0;i<count;i++) {
    nodes.push(node('task-'+i,180+(i%4)*28,53+(i%5)*8))
    edges.push(['dashboard','task-'+i])
  }
  return {nodes,edges,anchor:'root'}
}
function expectClean(graph,layout,area) {
  const {points,scale}=layout
  for (const [i,a] of graph.nodes.entries()) {
    const [x,y]=points[a.id]
    expect(x-a.w*scale/2).toBeGreaterThanOrEqual(0)
    expect(x+a.w*scale/2).toBeLessThanOrEqual(area.width)
    expect(y-a.h*scale/2).toBeGreaterThanOrEqual(area.top)
    expect(y+a.h*scale/2).toBeLessThanOrEqual(area.height-area.bottom)
    for (const b of graph.nodes.slice(i+1)) {
      const [u,v]=points[b.id]
      expect(Math.abs(x-u)>=(a.w+b.w)*scale/2||Math.abs(y-v)>=(a.h+b.h)*scale/2).toBe(true)
    }
  }
  const paths=routeEdges(graph.nodes,graph.edges,points,scale)
  expect(paths.length).toBe(graph.edges.length)
  expect(clearAnimatedEdges(graph.nodes,points,scale,paths)).toHaveLength(paths.length)
}

describe('measured radial network',()=>{
  it.each([1,5,10,33])('fits varied rectangles and routes all edges for %i tasks',count=>{
    const graph=fixture(count)
    const layout=computeLayout(graph,viewport)
    expectClean(graph,layout,viewport)
    expect(computeLayout(graph,viewport)).toEqual(layout)
    const {points}=layout
    const distance=id=>Math.hypot(...points[id].map((value,i)=>value-points.root[i]))
    for (let i=0;i<count;i++) expect(distance('task-'+i)).toBeGreaterThan(distance('dashboard'))
  })
  it('returns to the same layout after removing a branch and adapts to a smaller viewport',()=>{
    const base=fixture(1),target=computeLayout(base,viewport)
    const compact={width:685,height:450,top:60,bottom:12}
    expectClean(fixture(10),computeLayout(fixture(10),compact),compact)
    expect(computeLayout(base,viewport)).toEqual(target)
  })
  it('keeps a feasible pin in place, while the anchor and unrelated rectangles remain safe',()=>{
    const graph=fixture(10),pin=[.73,.54]
    const pinned=computeLayout(graph,viewport,{'inbox':pin})
    expect(pinned.points.inbox).toEqual([viewport.width*pin[0],viewport.height*pin[1]])
    expect(pinned.points.root).toEqual(computeLayout(graph,viewport).points.root)
    expectClean(graph,pinned,viewport)
  })
  it('routes a blocked link around an unrelated rectangle',()=>{
    const nodes=[node('a',50,50),node('b',50,50),node('obstacle',80,100)]
    const points={a:[60,100],b:[350,100],obstacle:[200,100]}
    const paths=routeEdges(nodes,[['a','b','handoff','Pending',1]],points,1)
    expect(paths[0].points.length).toBeGreaterThan(2)
    expect(clearAnimatedEdges(nodes,points,1,paths)).toHaveLength(1)
  })
})
