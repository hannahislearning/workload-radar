import { describe,expect,it } from 'vitest'
import { cell,todayISO } from './store.js'
import { actOnCross,crossCandidates,crossForManager,crossNextAction,crossOptions,sendCross } from './crossDepartment.js'
import { departmentMembers,departments } from './departments.js'
import { departmentMetrics,weeklyDigest } from './departmentReports.js'
import { initialOfficeDemo,logProgress,officeInboxFor } from './officeFlow.js'
import { pendingAt } from './transfers.js'

const thursday='2026-11-26'
const edit=(state,id)=>({...state,currentUserId:id})
const task=(state,id='marketing-landing-price')=>state.tasks.find(item=>item.id===id)
const person=(state,id)=>state.users.find(item=>item.id===id)
const active=state=>state.moveRequests.find(item=>item.taskId==='marketing-landing-price')
const create=state=>sendCross(edit(state,'aina'),task(state).id,'it',{date:thursday,note:'For the live sale'})
const act=(state,role,action,values)=>{
  const request=active(state)
  return actOnCross(edit(state,role),request.id,request.revision,action,values)
}
const assignHafiz=state=>act(state,'sara','assign',{userId:'hafiz',override:true})

describe('Cross-department acceptance',()=>{
  it('1. offers the department request only when the owning team cannot cover the skill',()=>{
    const state=edit(initialOfficeDemo(),'aina')
    expect(crossOptions(state,task(state),thursday).map(option=>option.department.id)).toEqual(['it'])
    expect(crossOptions(state,task(state,'service-site'),thursday)).toEqual([])
  })
  it('2. creates a department-only request without moving work',()=>{
    const seed=initialOfficeDemo(), state=create(seed)
    expect(state.tasks).toBe(seed.tasks)
    expect(cell(state,'hafiz',thursday,'all')).toEqual(cell(seed,'hafiz',thursday,'all'))
    expect(active(state)).toMatchObject({type:'cross_department',status:'pending_target_manager',toUserId:null,fromDepartmentId:'marketing',toDepartmentId:'it'})
    expect(pendingAt(state,'nadia',thursday,'all')).toContain('IT manager')
    expect(crossForManager(state,'aina')).toContainEqual(active(state))
    expect(crossForManager(state,'sara')).toContainEqual(active(state))
  })
  it('3. restricts assignment to the target manager and decisions to the employee',()=>{
    const state=create(initialOfficeDemo()), request=active(state)
    expect(actOnCross(state,request.id,request.revision,'assign',{userId:'hafiz',override:true})).toBe(state)
    const assigned=assignHafiz(state), target=edit(assigned,'sara'), pending=active(assigned)
    expect(actOnCross(target,pending.id,pending.revision,'accept')).toBe(target)
    const requester=edit(assigned,'aina')
    expect(actOnCross(requester,pending.id,pending.revision,'accept')).toBe(requester)
  })
  it('4. ranks skilled employees, projects both loads and gates overload and backup work',()=>{
    const state=create(initialOfficeDemo()), request=active(state)
    const choices=crossCandidates(state,request)
    expect(choices.find(item=>item.user.id==='hafiz')).toMatchObject({level:'primary',eligible:true,fits:false,before:{key:'over'}})
    expect(choices.find(item=>item.user.id==='kumar')).toMatchObject({level:null,eligible:false})
    expect(choices.find(item=>item.user.id==='meiling')).toMatchObject({level:'backup',hours:2.5})
    const manager=edit(state,'sara')
    expect(actOnCross(manager,request.id,request.revision,'assign',{userId:'kumar',override:true})).toBe(manager)
    expect(actOnCross(manager,request.id,request.revision,'assign',{userId:'hafiz'})).toBe(manager)
  })
  it('5. assigns Hafiz without changing the owner or workload and enables one employee decision',()=>{
    const requested=create(initialOfficeDemo()), assigned=assignHafiz(requested)
    expect(active(assigned)).toMatchObject({status:'pending_member',toUserId:'hafiz',assignedBy:'sara'})
    expect(assigned.tasks).toBe(requested.tasks)
    expect(officeInboxFor(assigned,person(assigned,'hafiz')).decisionCount).toBe(1)
    expect(crossNextAction(assigned,active(assigned))).toBe('Hafiz')
  })
  it('6. accepts, recomputes both workloads, and notifies both managers on completion',()=>{
    const seed=initialOfficeDemo()
    const accepted=act(assignHafiz(create(seed)),'hafiz','accept')
    const record=active(accepted)
    expect(task(accepted)).toMatchObject({owner:'hafiz',requestedFromDepartmentId:'marketing'})
    expect(record.beforeHours.from-record.afterHours.from).toBe(2)
    expect(record.afterHours.to-record.beforeHours.to).toBe(2)
    expect(departmentMetrics(accepted,'it',todayISO(),thursday).people.find(row=>row.user.id==='hafiz').loads.find(load=>load.day===thursday).total).toBe(record.afterHours.to)
    expect(record.events.map(entry=>entry.actorId)).toEqual(['aina','sara','hafiz'])
    const done=logProgress(accepted,'hafiz',task(accepted).id,100)
    for(const manager of ['aina','sara']) expect(officeInboxFor(done,person(done,manager)).outcomes).toContainEqual(active(done))
    for(const department of ['marketing','it']) expect(departmentMetrics(done,department,todayISO(),thursday).tasks.find(item=>item.id===task(done).id).statusLabel).toBe('Done')
    expect(weeklyDigest(done,'marketing',todayISO(),thursday).find(item=>item[0]==='Delegation and changes')[1]).toContain('completed in')
  })
  it('7. records manager decline and permits reassignment after an employee declines',()=>{
    const state=create(initialOfficeDemo())
    const closed=act(state,'sara','decline_manager',{reason:'Release work is due'})
    expect(active(closed)).toMatchObject({status:'declined_by_manager',reason:'Release work is due'})
    expect(officeInboxFor(closed,person(closed,'aina')).outcomes).toContainEqual(active(closed))
    const declined=act(assignHafiz(state),'hafiz','decline_member')
    expect(active(declined).status).toBe('declined_by_member')
    expect(officeInboxFor(declined,person(declined,'sara')).approvals).toContainEqual(active(declined))
    const reassigned=act(declined,'sara','assign',{userId:'meiling'})
    expect(active(reassigned)).toMatchObject({status:'pending_member',toUserId:'meiling'})
    expect(task(act(reassigned,'meiling','accept')).hours).toBe(2.5)
  })
  it('8. returns deadline counter-offers to the requester for acceptance or cancellation',()=>{
    const requested=create(initialOfficeDemo())
    const counter=act(requested,'sara','counter',{deadline:'2026-11-30'})
    expect(task(counter).deadline).toBe('2026-11-27')
    expect(officeInboxFor(counter,person(counter,'aina')).approvals).toContainEqual(active(counter))
    const agreed=act(counter,'aina','accept_counter')
    expect(active(agreed)).toMatchObject({status:'pending_target_manager',deadline:'2026-11-30',date:'2026-11-30'})
    expect(act(counter,'aina','cancel').moveRequests.at(-1).status).toBe('cancelled')
  })
  it('9. blocks duplicates, done tasks and replayed actions',()=>{
    const initial=initialOfficeDemo()
    const requested=create(initial), request=active(requested)
    expect(create(requested)).toEqual(requested)
    const done={...initial,tasks:initial.tasks.map(item=>item.id===task(initial).id?{...item,progress:100}:item)}
    expect(create(done)).toEqual(edit(done,'aina'))
    const assigned=assignHafiz(requested)
    expect(active(act(assigned,'sara','assign',{userId:'meiling'})).toUserId).toBe('hafiz')
    const accepted=act(assigned,'hafiz','accept')
    expect(actOnCross(accepted,request.id,active(assigned).revision,'accept')).toBe(accepted)
  })
  it('10. scopes both departments and starts clean',()=>{
    const state=initialOfficeDemo()
    expect(departments.map(item=>item.name)).toEqual(['Marketing','IT'])
    expect(departmentMembers(state,'marketing')).toHaveLength(4)
    expect(departmentMembers(state,'it')).toHaveLength(4)
    expect(departmentMembers(state,'all')).toHaveLength(8)
    expect(initialOfficeDemo()).toEqual(state)
    expect(officeInboxFor(state,person(state,'sara')).decisionCount).toBe(0)
    expect(state.moveRequests).toEqual([])
  })
  it('requires the home manager to forward an employee request before IT can assign Hafiz',()=>{
    const seed=initialOfficeDemo(), id='demo-marketing-handoff', date=todayISO()
    const submitted=sendCross(edit(seed,'nadia'),id,'it',{date})
    const request=submitted.moveRequests.at(-1)
    expect(request).toMatchObject({status:'pending_home_manager',requestedBy:'aina',submittedBy:'nadia'})
    expect(officeInboxFor(submitted,person(submitted,'sara')).approvals).toEqual([])
    const receiver=edit(submitted,'sara')
    expect(actOnCross(receiver,request.id,request.revision,'assign',{userId:'hafiz'})).toBe(receiver)
    const forwarded=actOnCross(edit(submitted,'aina'),request.id,request.revision,'forward')
    expect(crossCandidates(forwarded,forwarded.moveRequests.at(-1))[0].user.id).toBe('hafiz')
    expect(officeInboxFor(forwarded,person(forwarded,'sara')).approvals).toHaveLength(1)
  })
})
