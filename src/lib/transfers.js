import { crossNextAction, isPending } from './crossDepartment.js'
import { departmentOf, mayManage } from './departments.js'
import { cell, taskAllocations, transferCandidates, taskDay, taskRemaining, taskInMode, todayISO } from './store.js'

export function requestMove(update, state, task, date = taskDay(task), suggestedId) {
  const actor = state.users.find(user => user.id === state.currentUserId)
  const owner = state.users.find(user => user.id === task.owner)
  if (!mayManage(actor,owner) || task.status!=='approved' || !taskRemaining(task) || state.agentDrafts?.[task.id]?.status==='drafting') return 'forbidden'
  if (state.moveRequests.some((r) => r.taskId === task.id && (isPending(r)||r.status==='declined_by_member'))) return 'duplicate'
  const candidates = transferCandidates(state, task, date).filter(candidate=>candidate.fits&&candidate.skillMatch&&departmentOf(candidate.user)===departmentOf(owner))
  const best = candidates.find(candidate=>candidate.user.id===suggestedId)??candidates[0]
  update((s) => ({ ...s, movePicker: { taskId: task.id, date, suggestion: best?.user.id } }))
}

export function sendMove(state, taskId, targetId, date) {
  const task = state.tasks.find(item => item.id === taskId)
  const from = state.users.find(user => user.id === task?.owner)
  const target = state.users.find(user => user.id === targetId)
  const actor = state.users.find(user => user.id === state.currentUserId)
  if (!task || !from || !target || from.id === target.id || target.role !== 'member' ||
    (!mayManage(actor,from) || task.status!=='approved' || !taskRemaining(task) || state.agentDrafts?.[task.id]?.status==='drafting') ||
    state.moveRequests.some(item=>item.taskId===taskId&&(isPending(item)||item.status==='declined_by_member'))) return state
  if (!transferCandidates(state,task,date).some(candidate=>candidate.user.id===targetId && candidate.skillMatch && candidate.fits)) return state
  const fromDepartmentId=departmentOf(from), toDepartmentId=departmentOf(target)
  if (fromDepartmentId!==toDepartmentId) return state
  const request = { id:crypto.randomUUID(),taskId,date:date??taskDay(task),fromUserId:from.id,toUserId:target.id,
    fromDepartmentId,toDepartmentId,type:'internal',requestedBy:actor.id,state:'pending',status:'pending',createdAt:new Date().toISOString() }
  return { ...state, movePicker:null, moveRequests:[...state.moveRequests, request],
    history:[...state.history, { id:crypto.randomUUID(), when:request.createdAt, actor:actor.name, action:'Requested move',
      detail:task.name + ' · ' + from.name + ' to ' + target.name }] }
}

export function resolveMove(state,requestId,decision,at=Date.now()) {
  if (!['approved','declined'].includes(decision)) return state
  const actor = state.users.find(user=>user.id===state.currentUserId)
  const request = state.moveRequests.find(item=>item.id===requestId&&item.type!=='cross_department'&&item.state==='pending')
  if (!request || actor?.role!=='member' || request.toUserId!==actor.id ||
    request.managerApproval && request.managerApproval!=='approved') return state
  const task = state.tasks.find(item=>item.id===request.taskId&&item.owner===request.fromUserId)
  if (!task) return state
  const day = request.date??taskDay(task)
  const decidedAt = new Date(at).toISOString()
  const canAccept = task.status==='approved' && taskRemaining(task)>0 &&
    transferCandidates(state,task,day).some(candidate=>candidate.user.id===actor.id&&candidate.skillMatch&&candidate.fits)
  const accepted = decision==='approved'&&canAccept
  const from = request.fromUserId, to = request.toUserId
  const hours = current=>({ from:cell(current,from,day,'all').total,to:cell(current,to,day,'all').total })
  const changed = accepted ? { ...state,
    tasks:state.tasks.map(item=>item.id===task.id?{ ...item,owner:to }:item),
    ...(state.officeTimers?.[from]?.taskId===task.id && { officeTimers:{ ...state.officeTimers,[from]:null } }),
  } : state
  const beforeHours = hours(state), afterHours = hours(changed)
  const impact = Object.entries({ from,to }).map(([side,id])=>
    state.users.find(user=>user.id===id).name+': '+beforeHours[side]+'h → '+afterHours[side]+'h')
  const reason = decision==='approved'&&!canAccept ? 'The task or recipient capacity changed before approval.' : undefined
  return { ...changed,
    moveRequests:state.moveRequests.map(item=>item.id===requestId?{
      ...item,state:accepted?'approved':'declined',status:accepted?'accepted':'declined',decidedAt,beforeHours,afterHours,impact,reason,
    }:item),
    history:[...state.history,{ id:crypto.randomUUID(),when:decidedAt,actor:actor.name,
      action:accepted?'Approved move':'Declined move', detail:task.name+' · '+impact.join(' · '),
      demoDate:todayISO(),requestId,beforeHours,afterHours }],
  }
}

export function decide(update,state,req,decision) {
  if (state.currentUserId!==req.toUserId) return
  update(current=>resolveMove(current,req.id,decision))
}

export function pendingAt(state,userId,date,mode) {
  const actor = state.users.find(user=>user.id===state.currentUserId)
  return state.moveRequests.filter(request=>request.state==='pending' &&
    (actor?.role==='head' || actor?.id===userId ||
      actor?.role==='manager' && (request.requestedBy===actor.id||request.receivingManager===actor.id||request.fromDepartmentId===departmentOf(actor))) &&
    (request.fromUserId===userId || request.toUserId===userId)).filter(request=>{
    const task = state.tasks.find(item=>item.id===request.taskId)
    return task && taskInMode(task,mode) && taskAllocations(state,task,userId).some(entry=>entry.date===date)
  }).map(request=>request.type==='cross_department'?crossNextAction(state,request):state.users.find(user=>user.id===request.toUserId)?.name)
    .filter(Boolean)
}
