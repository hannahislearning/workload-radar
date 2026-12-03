import { taskRemaining, taskSkill, todayISO, transferCandidates } from './store.js'
import { departmentOf, mayManage } from './departments.js'
import { crossOptions } from './crossDepartment.js'

export const COPYWRITING_AGENT = 'Copywriting Agent'
export const demoCaptionTask = {
  id:'demo-live-sale-captions',owner:'nadia',departmentId:'marketing',name:'Write captions for Friday’s live sale',
  status:'approved',source:'plan',requiredSkill:'content',hours:4,progress:0,scheduledDate:todayISO(),deadline:'2026-11-27',
}

export function teamTransferCandidates(state,task,date) {
  const department = departmentOf(state.users.find(user=>user.id===task.owner))
  return transferCandidates(state,task,date).filter(candidate=>candidate.skillMatch&&departmentOf(candidate.user)===department)
}

export function canDraftWithAgent(state, task, date, candidates) {
  const owner = state.users.find(user=>user.id===task.owner)
  const actor = state.users.find(user=>user.id===state.currentUserId)
  return task.id===demoCaptionTask.id&&taskSkill(task)==='content'&&task.status==='approved'&&taskRemaining(task)>0&&
    mayManage(actor,owner)&&!state.agentDrafts?.[task.id]&&
    !state.moveRequests.some(request=>request.taskId===task.id&&['pending','declined_by_member'].some(status=>request.state===status||request.status===status))&&
    !(candidates??teamTransferCandidates(state,task,date)).some(candidate=>candidate.fits)&&
    !crossOptions(state,task,date).some(option=>option.candidates.some(candidate=>candidate.fits))
}

export function startAgentDraft(state,taskId,date,at=Date.now()) {
  const task = state.tasks.find(item=>item.id===taskId)
  if (!task||!canDraftWithAgent(state,task,date)) return state
  return { ...state,movePicker:null,agentDrafts:{ ...state.agentDrafts,[taskId]:{
    taskId,reviewer:task.owner,departmentId:task.departmentId,date,readyAt:at+12000,status:'drafting',
    english:'Friday live sale is coming! Join us live to see the featured picks and ask questions as we go. Save the date and invite a friend.',
    malay:'Jualan langsung Jumaat ini! Sertai kami secara langsung untuk melihat pilihan istimewa dan bertanya soalan. Tandakan tarikh dan ajak rakan anda.',
  } } }
}

export function agentDraftPhase(run, now) {
  return run.status==='drafting'&&now>=run.readyAt?'review':run.status
}
