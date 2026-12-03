import { departmentMembers, departmentName, departmentOf, departments, mayManage, skillLevel } from './departments.js'
import { cell, isOnLeave, taskDay, taskRemaining, taskSkill } from './store.js'

const managerFor = id=>departments.find(department=>department.id===id)?.managerId
const userFor = (state,id)=>state.users.find(user=>user.id===id)
const taskFor = (state,id)=>state.tasks.find(task=>task.id===id)
const validDate = date=>typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date

export const pendingCross = request=>request.type==='cross_department'&&request.state==='pending'
export const isPending = request=>request.state==='pending'
export const crossForManager = (state,id)=>state.moveRequests.filter(request=>request.type==='cross_department' &&
  (request.requestedBy===id||request.receivingManager===id&&request.status!=='pending_home_manager'))

export function crossOptions(state,task,date=taskDay(task),fromEmployee=false) {
  const owner = userFor(state,task.owner)
  const actor = userFor(state,state.currentUserId)
  const allowed = fromEmployee ? actor?.role==='member'&&owner?.id===actor.id : mayManage(actor,owner)
  if (!allowed||task.status!=='approved'||!taskRemaining(task)||state.agentDrafts?.[task.id]?.status==='drafting'||
    state.moveRequests.some(request=>request.taskId===task.id&&(isPending(request)||request.status==='declined_by_member'))) return []
  const skill=taskSkill(task), home=departmentOf(owner)
  const available = departmentMembers(state,home).some(user=>{
    const load=cell(state,user.id,date,'all')
    return skillLevel(user,skill)&&!load.onLeave&&load.committed<load.limit
  })
  if (available) return []
  return departments.filter(department=>department.id!==home).map(department=>{
    const candidates = crossCandidates(state,{taskId:task.id,date,deadline:task.deadline,toDepartmentId:department.id})
      .filter(candidate=>candidate.level)
    return { department,candidates }
  }).filter(option=>option.candidates.length).sort((a,b)=>
    Number(b.candidates[0].fits)-Number(a.candidates[0].fits)||
    a.candidates[0].after.committed-b.candidates[0].after.committed)
}

export function crossCandidates(state,request) {
  const task=taskFor(state,request.taskId)
  if (!task) return []
  return departmentMembers(state,request.toDepartmentId).map(user=>{
    const level=skillLevel(user,taskSkill(task))
    const baseHours=task.baseHours??task.hours
    const hours=baseHours*(level==='backup'?1.25:1)
    const before=cell(state,user.id,request.date,'all')
    const moved={ ...task,owner:user.id,hours,scheduledDate:request.date,deadline:request.deadline }
    const preview={ ...state,tasks:state.tasks.map(item=>item.id===task.id?moved:item) }
    const after=cell(preview,user.id,request.date,'all')
    const declined=request.declinedUserIds?.includes(user.id)
    const eligible=Boolean(level&&!declined&&!isOnLeave(state,user.id,request.date))
    const fits=eligible&&after.committed<=after.limit+1e-8
    return { user,level,before,after,hours,eligible,fits,declined }
  }).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||Number(b.fits)-Number(a.fits)||
    Number(b.level==='primary')-Number(a.level==='primary')||a.after.committed-b.after.committed)
}

function event(state,request,action,patch,at,detail) {
  const actor=userFor(state,state.currentUserId)
  const when=new Date(at).toISOString()
  const entry={ action,actorId:actor.id,actor:actor.name,when,detail }
  const next={ ...request,...patch,updatedAt:when,revision:(request.revision??0)+1,events:[...(request.events??[]),entry] }
  const exists=state.moveRequests.some(item=>item.id===request.id)
  return { ...state,
    moveRequests:exists?state.moveRequests.map(item=>item.id===request.id?next:item):[...state.moveRequests,next],
    history:[...state.history,{ ...entry,id:crypto.randomUUID(),requestId:request.id,fromDepartmentId:request.fromDepartmentId,
      toDepartmentId:request.toDepartmentId,beforeHours:next.beforeHours,afterHours:next.afterHours }],
  }
}

export function sendCross(state,taskId,toDepartmentId,{ note='',deadline,date }={},at=Date.now()) {
  const task=taskFor(state,taskId)
  if (!task) return state
  const workDate=date??taskDay(task)
  const due=deadline||task.deadline
  const employee=userFor(state,state.currentUserId)?.role==='member'
  if (!validDate(due)||!validDate(workDate)||due<workDate||
    !crossOptions(state,task,workDate,employee).some(option=>option.department.id===toDepartmentId)) return state
  const fromDepartmentId=departmentOf(userFor(state,task.owner))
  const request={ id:crypto.randomUUID(),type:'cross_department',taskId,fromUserId:task.owner,toUserId:null,
    requestedBy:employee?managerFor(fromDepartmentId):state.currentUserId,receivingManager:managerFor(toDepartmentId),fromDepartmentId,toDepartmentId,
    submittedBy:employee?state.currentUserId:undefined,date:workDate,deadline:due,note:String(note).trim().slice(0,240),state:'pending',status:employee?'pending_home_manager':'pending_target_manager',
    revision:0,createdAt:new Date(at).toISOString(),
  }
  return event(state,request,'Requested cross-department handoff',{},at,
    task.name+' · '+departmentName(fromDepartmentId)+' → '+departmentName(toDepartmentId))
}

export function actOnCross(state,id,revision,action,payload={},at=Date.now()) {
  const request=state.moveRequests.find(item=>item.id===id&&item.type==='cross_department'&&(item.revision??0)===revision)
  if (!request) return state
  const task=taskFor(state,request.taskId), user=userFor(state,state.currentUserId)
  if (!task||!user||task.owner!==request.fromUserId||!taskRemaining(task)) return state
  const time=new Date(at).toISOString()
  const targetManager=user.role==='manager'&&user.id===request.receivingManager
  const requester=user.role==='manager'&&user.id===request.requestedBy
  const assignable=['pending_target_manager','declined_by_member'].includes(request.status)
  if (requester&&request.status==='pending_home_manager'&&action==='forward') {
    return event(state,request,'Forwarded employee handoff request',{status:'pending_target_manager'},at,task.name)
  }
  if (targetManager&&assignable&&action==='assign') {
    const candidate=crossCandidates(state,request).find(item=>item.user.id===payload.userId)
    if (!candidate?.eligible||!candidate.fits&&!payload.override) return state
    return event(state,request,'Assigned cross-department handoff',{
      status:'pending_member',state:'pending',toUserId:candidate.user.id,override:!candidate.fits&&!!payload.override,
      assignedBy:user.id,assignedAt:time,
      assignedBeforeHours:candidate.before.total,assignedAfterHours:candidate.after.total,
    },at,task.name+' · '+candidate.user.name+' · '+candidate.before.total+'h → '+candidate.after.total+'h')
  }
  if (targetManager&&assignable&&action==='decline_manager') {
    const reason=String(payload.reason??'').trim().slice(0,240)
    if (!reason) return state
    return event(state,request,'Declined cross-department handoff',{status:'declined_by_manager',state:'declined',decidedAt:time,reason},at,task.name+' · '+reason)
  }
  if (targetManager&&assignable&&action==='counter') {
    const deadline=payload.deadline
    if (!validDate(deadline)||deadline<=request.deadline) return state
    return event(state,request,'Proposed a later deadline',{
      status:'pending_requester',state:'pending',toUserId:null,proposedDeadline:deadline,
    },at,task.name+' · '+request.deadline+' → '+deadline)
  }
  if (requester&&request.status==='pending_requester'&&action==='accept_counter') {
    return event(state,request,'Accepted revised deadline',{
      status:'pending_target_manager',date:request.proposedDeadline,deadline:request.proposedDeadline,proposedDeadline:null,
    },at,task.name+' · '+request.proposedDeadline)
  }
  if (requester&&action==='cancel'&&(isPending(request)||request.status==='declined_by_member')) {
    return event(state,request,'Cancelled cross-department handoff',{status:'cancelled',state:'cancelled',decidedAt:time},at,task.name)
  }
  if (request.status!=='pending_member'||user.role!=='member'||user.id!==request.toUserId) return state
  if (action==='decline_member') {
    return event(state,request,'Employee declined cross-department handoff',{
      status:'declined_by_member',state:'declined',decidedAt:time,declinedUserIds:[...(request.declinedUserIds??[]),user.id],
    },at,task.name+' · '+user.name)
  }
  if (action!=='accept') return state
  const candidate=crossCandidates(state,request).find(item=>item.user.id===user.id)
  if (!candidate?.eligible||!candidate.fits&&!request.override) return state
  const beforeHours={from:cell(state,task.owner,request.date,'all').total,to:candidate.before.total}
  const moved={ ...state,tasks:state.tasks.map(item=>item.id===task.id?{
    ...item,owner:user.id,hours:candidate.hours,baseHours:task.baseHours??task.hours,scheduledDate:request.date,
    deadline:request.deadline,deadlineTime:request.deadline===task.deadline?task.deadlineTime:undefined,
    requestedFromDepartmentId:request.fromDepartmentId,departmentId:task.departmentId??request.fromDepartmentId,
  }:item),...(state.officeTimers?.[task.owner]?.taskId===task.id&&{officeTimers:{...state.officeTimers,[task.owner]:null}})}
  const afterHours={from:cell(moved,task.owner,request.date,'all').total,to:cell(moved,user.id,request.date,'all').total}
  const impact=[userFor(state,task.owner).name+': '+beforeHours.from+'h → '+afterHours.from+'h',user.name+': '+beforeHours.to+'h → '+afterHours.to+'h']
  return event(moved,request,'Accepted cross-department handoff',{
    status:'accepted',state:'approved',decidedAt:time,beforeHours,afterHours,impact,
  },at,task.name+' · '+impact.join(' · '))
}

export function completeCross(state,taskId,at) {
  const request=state.moveRequests.findLast(item=>item.type==='cross_department'&&item.taskId===taskId&&item.status==='accepted'&&!item.completedAt)
  if (request) return event(state,request,'Completed cross-department handoff',{completedAt:new Date(at).toISOString()},at,taskFor(state,taskId).name)
  const open=state.moveRequests.find(item=>item.taskId===taskId&&(pendingCross(item)||item.status==='declined_by_member'))
  return open ? event(state,open,'Cancelled completed task request',{
    status:'cancelled',state:'cancelled',decidedAt:new Date(at).toISOString(),reason:'The original owner completed the task.',
  },at,taskFor(state,taskId).name) : state
}

export function crossNextAction(state,request) {
  if (['pending_requester','pending_home_manager'].includes(request.status)) return userFor(state,request.requestedBy)?.name
  if (request.status==='pending_member') return userFor(state,request.toUserId)?.name
  if (request.status==='pending_target_manager'||request.status==='declined_by_member') return departmentName(request.toDepartmentId)+' manager'
  return null
}

const labels = {
  pending_target_manager:'Waiting for department manager', pending_member:'Waiting for employee',
  pending_requester:'Deadline counter-offer', accepted:'Accepted', declined_by_manager:'Declined by manager',
  declined_by_member:'Declined by employee', cancelled:'Cancelled',
}

export function crossStatus(state,request) {
  if (request.completedAt) return 'Completed'
  const next = crossNextAction(state,request)
  return (request.status==='declined_by_member'?'Employee declined · ':request.status==='pending_requester'?'Deadline counter-offer · ':'')+
    (next?'Waiting for '+next:labels[request.status]??request.state)
}
