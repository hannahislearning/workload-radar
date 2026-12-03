import { approveFindings, findingsFor } from './extractor.js'

import { MEMBER_UPLOADS, SAMPLE_MESSAGES } from '../data/samples.js'
import { initialState, allocatedHours, cell, transferCandidates, round1, startOfWeek, taskRemaining, progressPercent, staleDays, STALE_DAYS, deadlineRisk, tasksFor, addDays, todayISO, weekDates } from './store.js'

import { completeCross, crossForManager } from './crossDepartment.js'
import { withDepartments, mayManage, departmentOf } from './departments.js'
import { workLabel } from './format.js'
import { agentDraftPhase, canDraftWithAgent, demoCaptionTask } from './agentDrafts.js'

export const channels = [['whatsapp','WhatsApp'], ['email','Gmail'], ['slack','Slack'], ['teams','Microsoft Teams'], ['outlook','Outlook']]
export const channelFindings = {
  slack: { id:'channel-slack', source:'slack', from:'Project updates', text:'Please check the supplier price list by Wednesday. It should take two hours.', result:[{ name:'Check the supplier price list', deadline:'2026-11-25', hours:2, skill:'vendor', confidence:'high' }] },
  teams: { id:'channel-teams', source:'teams', from:'Service team', text:'Please review the help page by Thursday. Allow two hours.', result:[{ name:'Review the help page', deadline:'2026-11-26', hours:2, skill:'web', confidence:'high' }] },
  outlook: { id:'channel-outlook', source:'outlook', from:'Scheduling', text:'Team review on Friday. Set aside an hour.', result:[{ name:'Team review', deadline:'2026-11-27', hours:1, isMeeting:true, confidence:'high' }] },
}
export const findOfficeMessage = id => SAMPLE_MESSAGES.find(message=>message.id===id) ?? Object.values(channelFindings).find(message=>message.id===id)
export const weekStart = startOfWeek(todayISO())
export const OFFICE_DEMO_KEY = 'workload-radar-ready-demo-v1'

const officePeople = new Set(['aina', 'sara', 'kumar', 'meiling', 'hafiz', 'lina', 'nadia'])
const demoMessages = ['m22', 'm21']
const confirmedDates = { m5: '2026-12-04', m7: '2026-11-26', m13: '2026-11-27' }
const demoTomorrowFindings = [
  { id: 'digest-demo-kumar', owner: 'kumar', name: 'Confirm delivery dates with the supplier', hours: 1.5, source: 'email', skill: 'vendor' },
  { id: 'digest-demo-hafiz', owner: 'hafiz', name: 'Check the staging deployment', hours: 1.5, source: 'teams', skill: 'engineering' },
  { id: 'digest-demo-audit', owner: 'meiling', name: 'Reply to audit queries', hours: 2, source: 'whatsapp', skill: 'compliance' },
  { id: 'digest-demo-notes', owner: 'meiling', name: 'Update compliance notes', hours: 1.5, source: 'email', skill: 'compliance' },
  { id: 'digest-demo-nadia', owner: 'nadia', name: 'Review the live-sale briefing', hours: 1.5, source: 'whatsapp', skill: 'content' },
  { id: 'digest-demo-farah', owner: 'lina', name: 'Review campaign banner feedback', hours: 1.5, source: 'slack', skill: 'design' },
]
export const isDemoViewpoint = owner => officePeople.has(owner)
const planningMeeting = { id: 'office-june-planning', owner: 'lina', name: 'Delivery planning',
  date: todayISO(), hours: 1.5, officeRoom: 'meeting' }

export const officeMeetingFor = (state,owner,date)=>state.meetings.find(meeting=>
  meeting.owner===owner&&meeting.date===date&&meeting.officeRoom==='meeting')

export function withOfficeScene(state) {
  return state.meetings.some(meeting => meeting.id === planningMeeting.id)
    ? state
    : { ...state, meetings: [...state.meetings, planningMeeting] }
}

export function officeDemoView(state) {
  return {
    ...withOfficeRules(state),
    currentUserId: isDemoViewpoint(state.currentUserId) ? state.currentUserId : 'sara',
    officeReports: Object.fromEntries(Object.entries(state.officeReports || {}).filter(([, report]) => isDemoViewpoint(report.owner))),
  }
}

export function initialOfficeDemo() {
  let state = withOfficeScene(initialState())
  const today = todayISO()
  const timestamp = today + 'T09:00:00+08:00'
  state.tasks = state.tasks.map(task =>
    ['plan-1', 'plan-2'].includes(task.id) ? { ...task, scheduledDate: task.deadline } : task)
  state.tasks.push(
    { id: 'office-supplier-notes', owner: 'kumar', name: 'Check supplier exceptions',
      deadline: today, scheduledDate: today, hours: 2, source: 'whatsapp', status: 'approved', progress: 0 },
    { id: 'office-launch-copy', owner: 'meiling', name: 'Review launch copy',
      deadline: today, scheduledDate: today, hours: 2, source: 'plan', status: 'approved', progress: 0 },
  )
  const townHall = SAMPLE_MESSAGES.find(message => message.id === 'm20').result[0]
  state.meetings.push({ id: 'office-town-hall', owner: 'everyone', name: townHall.name,
    date: townHall.deadline, hours: townHall.hours, source: 'email' })
  for (const user of state.users.filter(entry => isDemoViewpoint(entry.id) && entry.role === 'member')) {
    const existing = new Set(state.tasks.map(task => task.id))
    const results = (MEMBER_UPLOADS[user.id]??[]).filter(id => !demoMessages.includes(id)).map(messageId => {
      const sample = SAMPLE_MESSAGES.find(message => message.id === messageId)
      const tasks = findingsFor(sample, state, user.id)
      const date = confirmedDates[messageId]
      const finalTasks = date ? findingsFor({ ...sample, result: sample.result.map(task => ({ ...task, deadline: date, needsDate: false })) }, state, user.id) : tasks
      return { messageId, tasks, finalTasks }
    })
    let id = 0
    state = approveFindings(state, user, results, timestamp,()=>user.id+'-confirmed-'+(++id))
    // Previously confirmed work already has a place in the saved workplan.
    state.tasks = state.tasks.map(task => existing.has(task.id) ? task : { ...task, scheduledDate: task.deadline })
  }
  return withOfficeRules({
    ...state,
    currentUserId:'sara',
    connections: { kumar: { whatsapp: true, email: true }, meiling: { whatsapp: true, email: true } },
    officeInbox: { kumar: demoMessages },
    history: [{ id: 'office-demo-seed', when: timestamp, actor: 'Ms Aina',
      action: 'Loaded confirmed workplan', detail: 'Previously reviewed messages and meetings are already scheduled.' }],
  })
}

export function withOfficeRules(state) {
  const prepared = withDepartments(withOfficeScene(state))
  const tomorrow = addDays(todayISO(), 1)
  const scheduled = demoTomorrowFindings.filter(finding => !prepared.tasks.some(task =>
    task.id === finding.id || task.owner === finding.owner && workLabel(task.name).toLowerCase() === finding.name.toLowerCase()))
    .map(finding => ({ ...finding, status: 'approved', progress: 0, scheduledDate: tomorrow, deadline: tomorrow,
      departmentId: departmentOf(prepared.users.find(user => user.id === finding.owner)), requiredSkill: finding.skill }))
  const caption = prepared.tasks.some(task => task.id === demoCaptionTask.id) ? [] : [demoCaptionTask]
  const office = scheduled.length || caption.length ? { ...prepared, tasks: [...prepared.tasks, ...caption, ...scheduled] } : prepared
  if (office.crossDepartmentSeed) return office
  const today = todayISO()
  const future = addDays(today,8)
  return { ...office, officeRules:true, crossDepartmentSeed:true,
    users:office.users.map(user=>user.role==='member'?{ ...user,dailyLimit:8 }:user),
    tasks:office.tasks.some(task=>task.id==='office-next-week') ? office.tasks : [...office.tasks,
      { id:'office-next-week', owner:'kumar', name:'Prepare supplier review', hours:10, deadline:future,
        scheduledDate:future, source:'plan', status:'approved', progress:0, skill:'vendor', requiredSkill:'vendor', departmentId:'it' }],
  }
}

export function approveAgentDraft(state,taskId,at=Date.now()) {
  const run=state.agentDrafts?.[taskId]
  if (!run||run.reviewer!==state.currentUserId||agentDraftPhase(run,at)!=='review') return state
  const completed=logProgress(state,run.reviewer,taskId,100,at,run.date)
  if (completed===state) return state
  return { ...completed,agentDrafts:{ ...completed.agentDrafts,[taskId]:{ ...run,status:'approved',approvedAt:at } } }
}

export function logProgress(state,owner,taskId,percent,at=Date.now(),date=todayISO(),seconds=0) {
  if (state.currentUserId!==owner || state.users.find(user=>user.id===owner)?.role!=='member') return state
  const task = tasksFor(state,owner).find(item=>item.id===taskId)
  if (!task || !taskRemaining(task) || !Number.isFinite(percent) || !Number.isFinite(at)) return state
  const progress = Math.min(100,Math.max(0,percent))
  const when = new Date(at).toISOString()
  const updated = {
    ...state,
    users:state.users.map(user=>user.id===owner?{ ...user,lastLoggedAt:when }:user),
    officeTimers:{ ...state.officeTimers,[owner]:null },
    pausedWork:{ ...state.pausedWork,[taskId]:null },
    tasks:state.tasks.map(item=>item.id===taskId?{ ...item,progress,blocked:progress===100?false:item.blocked }:item),
    progressLogs:[...state.progressLogs,{ id:crypto.randomUUID(),taskId,taskName:task.name,userId:owner,seconds,percent:progress,at:when,date }],
  }
  if (progress===100&&state.agentDrafts?.[taskId]?.status==='drafting') {
    updated.agentDrafts={ ...state.agentDrafts,[taskId]:{ ...state.agentDrafts[taskId],status:'cancelled' } }
  }
  return progress===100?completeCross(updated,taskId,at):updated
}

export function recordTimer(state,owner,taskId,at,finish=false,date=todayISO()) {
  if (state.currentUserId!==owner || state.users.find(user=>user.id===owner)?.role!=='member') return state
  const active = state.officeTimers?.[owner]
  const task = tasksFor(state,owner).find(item=>item.id===taskId)
  if (!task || !taskRemaining(task) || active && active.taskId!==taskId) return state
  if (!active && !finish) return { ...state,officeTimers:{ ...state.officeTimers,[owner]:{ taskId,start:at,date } } }
  const elapsed = active ? Math.max(0,Math.floor((at-active.start)/1000)) : 0
  // Completing a demo timer credits the estimate once, after any time already logged.
  const seconds = finish && active
    ? Math.max(0, Math.round(task.hours * 3600) - loggedSeconds(state, owner, taskId))
    : elapsed
  const updated = logProgress(state,owner,taskId,finish?100:progressPercent(task)+seconds/(task.hours*36),at,active?.date??date,seconds)
  return finish||updated===state ? updated : { ...updated,pausedWork:{ ...updated.pausedWork,[taskId]:owner } }
}

export const loggedSeconds = (state,owner,taskId)=>state.progressLogs
  .filter(log=>log.userId===owner&&log.taskId===taskId).reduce((total,log)=>total+(log.seconds||0),0)

export function logTotalHours(state,owner,taskId,hours,date) {
  const task = tasksFor(state,owner).find(item=>item.id===taskId)
  if (!task || state.officeTimers?.[owner] || !Number.isFinite(hours)) return state
  const seconds = Math.round(hours*3600)-loggedSeconds(state,owner,taskId)
  if (seconds<=0) return state
  return logProgress(state,owner,taskId,Math.max(progressPercent(task),hours/task.hours*100),Date.now(),date,seconds)
}

export function tasksToday(state,userId,date,mode) {
  return tasksFor(state,userId,mode).filter(task=>taskRemaining(task)>0 &&
    (allocatedHours(state,task,date)>0 || task.deadline<=date || state.officeTimers?.[userId]?.taskId===task.id))
    .map(task=>({ task,risk:deadlineRisk(state,task,date,mode) }))
    .sort((a,b)=>Number(!!b.risk?.overdue)-Number(!!a.risk?.overdue) ||
      Number(!!b.risk?.atRisk)-Number(!!a.risk?.atRisk) || a.task.deadline.localeCompare(b.task.deadline) ||
      taskRemaining(b.task)-taskRemaining(a.task))
}

export function staleMembers(state,members,date) {
  return members.filter(user=>tasksFor(state,user.id).some(task=>taskRemaining(task)>0))
    .map(user=>({ user,days:staleDays(state,user.id,date) })).filter(item=>item.days>STALE_DAYS)
}

export function personStatus(state,userId,date,mode,now) {
  const workload=cell(state,userId,date,mode)
  const open=tasksFor(state,userId,mode).filter(task=>taskRemaining(task)>0)
  const timer=state.officeTimers?.[userId]
  const logged = new Set(state.progressLogs.filter(log=>log.userId===userId&&log.percent>0).map(log=>log.taskId))
  const ongoing=open.filter(task=>timer?.taskId===task.id||
    state.pausedWork?.[task.id]!==userId&&progressPercent(task)>0&&logged.has(task.id))
    .sort((a,b)=>a.deadline.localeCompare(b.deadline)||(a.deadlineTime??'23:59').localeCompare(b.deadlineTime??'23:59'))
  const task=ongoing[0]
  const elapsed=task&&timer?.taskId===task.id&&Number.isFinite(now)?timerLabel(Math.max(0,Math.floor((now-timer.start)/1000))):null
  const activity=task?[workLabel(task.name),elapsed,ongoing.length>1?'+'+(ongoing.length-1)+' more':null].filter(Boolean).join(' · '):null
  const overdue=open.length>0&&(open.some(task=>task.deadline<date)||staleDays(state,userId,date)>STALE_DAYS)
  const alert=workload.key==='over'?'Overloaded':overdue?'Progress overdue':workload.key==='full'?'At limit':null
  return {workload,activity,alert}
}

export const officeWeeks = [-7,0,7].map(offset=>addDays(weekStart,offset))

export function nextWeekOverload(state,members,monday,mode) {
  const next = addDays(monday,7)
  if (!officeWeeks.includes(next)) return null
  for (const date of weekDates(next)) {
    for (const user of members) {
      const workload = cell(state,user.id,date,mode)
      if (workload.key==='over') return { user,date,workload }
    }
  }
  return null
}

export const noticeKey = (id,request)=>id+'|'+request.id+(request.type==='cross_department'?'|'+(request.completedAt??request.revision):'')

export function officeInboxFor(state,user,now=Date.now()) {
  const pending = state.moveRequests.filter(request=>request.toUserId===user.id && request.state==='pending' &&
    (request.type!=='cross_department'||request.status==='pending_member'))
  const cross = user.role==='manager'?crossForManager(state,user.id):[]
  const approvals = cross.filter(request=>request.receivingManager===user.id&&['pending_target_manager','declined_by_member'].includes(request.status) ||
    request.requestedBy===user.id&&['pending_requester','pending_home_manager'].includes(request.status))
  const seen = state.uploads[user.id]?.messageIds??[]
  const messages = user.role==='member' ? (state.officeInbox?.[user.id]??[]).filter(id=>!seen.includes(id)&&findOfficeMessage(id)) : []
  const outcomes = state.moveRequests.filter(request=>request.state!=='pending' &&
    (request.fromUserId===user.id || request.requestedBy===user.id || cross.includes(request)) &&
    !state.dismissedOffice?.[noticeKey(user.id,request)] && !state.dismissedOffice?.[request.id])
  const drafts=Object.values(state.agentDrafts??{}).filter(run=>run.reviewer===user.id&&agentDraftPhase(run,now)==='review')
  return { pending,approvals,messages,outcomes,drafts,decisionCount:pending.length+approvals.length+messages.length+drafts.length }
}

export function weeklyReport(state, owner, monday = weekStart) {
  const days = weekDates(monday)
  const logs = state.progressLogs.filter(log => log.userId === owner && days.includes(log.at.slice(0,10)))
  const ids = new Set(logs.map(log => log.taskId))
  const tasks = state.tasks.filter(task => task.status === 'approved' && (ids.has(task.id) ||
    (task.owner === owner && (days.includes(task.deadline) || days.some(day => allocatedHours(state, task, day) > 0)))))
  return {
    id: owner + '|' + monday,
    owner, monday, end: days.at(-1),
    items: tasks.map(task => ({
      id: task.id, name: task.name, due: task.deadline,
      remaining: round1(taskRemaining(task)),
      seconds: logs.filter(log => log.taskId === task.id).reduce((sum, log) => sum + (log.seconds || 0), 0),
      planned: round1(days.reduce((sum, day) => sum + allocatedHours(state, { ...task, progress: 0 }, day), 0)),
    })),
    meetings: state.meetings.filter(meeting => (meeting.owner === owner || meeting.owner === 'everyone') && days.includes(meeting.date))
      .map(meeting => ({ id: meeting.id, name: meeting.name, date: meeting.date, hours: meeting.hours })),
  }
}

export function timerLabel(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':')
}

export function candidatesForDay(state, date, mode, owner) {
  const actor = state.users.find(user=>user.id===state.currentUserId)
  const owners = state.users.filter(user=>mayManage(actor,user) && (!owner || owner===user.id) &&
    cell(state,user.id,date,mode).key==='over')
  const plans = owners.flatMap(from=>tasksFor(state,from.id,mode).filter(task=>
    allocatedHours(state,task,date)>0 && state.agentDrafts?.[task.id]?.status!=='drafting' &&
    !state.moveRequests.some(request=>request.taskId===task.id&&(request.state==='pending'||request.status==='declined_by_member')))
    .flatMap(task=>transferCandidates(state,task,date).filter(candidate=>departmentOf(candidate.user)===departmentOf(from) && candidate.fits && candidate.skillMatch &&
      cell(state,candidate.user.id,date,'all').key!=='over')
      .map(candidate=>{
        const remaining = cell(state,from.id,date,mode).committed-allocatedHours(state,task,date)
        return { task,from,to:candidate.user,remaining,limit:cell(state,from.id,date,mode).limit,
          recipientLoad:cell(state,candidate.user.id,date,'all').committed }
      })))
  const best = plans.filter(plan=>plan.remaining<=plan.limit+1e-8)
    .sort((a,b)=>(a.limit-a.remaining)-(b.limit-b.remaining)||a.recipientLoad-b.recipientLoad)[0]
  if (best) return best
  return null
}

export function managerRecommendations(state,manager,date) {
  if (manager.role!=='manager'||state.currentUserId!==manager.id) return []
  const alerts = []
  for (const from of state.users.filter(user=>mayManage(manager,user))) {
    const workload = cell(state,from.id,date,'all')
    const transfer = workload.key==='over' ? candidatesForDay(state,date,'all',from.id) : null
    if (transfer) alerts.push({...transfer,type:'transfer',workload})
    const task = tasksFor(state,from.id,'all').find(task=>allocatedHours(state,task,date)>0&&canDraftWithAgent(state,task,date))
    if (task) alerts.push({from,task,type:'agent',workload})
  }
  return alerts.map(alert=>({...alert,id:[manager.id,'recommendation',date,alert.type,alert.task.id,alert.to?.id??'agent'].join('|')}))
    .filter(alert=>!state.dismissedOffice?.[alert.id])
}

export function closeOfficeWeek(state, now, simulate = false) {
  const opened = state.officeWeekOpened ?? now
  if (!simulate && now - opened < 7 * 86400000) {
    return state.officeWeekOpened == null ? { ...state, officeWeekOpened: opened } : state
  }
  if (state.officeWeekClosed) return state
  const reports = { ...state.officeReports }
  for (const user of state.users.filter(entry => isDemoViewpoint(entry.id) && entry.role === 'member')) {
    const report = weeklyReport(state, user.id)
    reports[report.id] ??= report
  }
  return { ...state, officeWeekOpened: opened, officeWeekClosed: true, officeReports: reports }
}
