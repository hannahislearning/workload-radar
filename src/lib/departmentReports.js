import { addDays, allocatedHours, cell, deadlineRisk, hiddenTask, progressPercent, round1, taskRemaining, taskInMode, tasksFor, todayISO, weekDates } from './store.js'
import { nextWeekOverload, staleMembers } from './officeFlow.js'
import { departmentMembers, departmentName } from './departments.js'
import { shortDate, workLabel } from './format.js'

const pct = (numerator, denominator) => denominator ? Math.round(100 * numerator / denominator) : 0

export function taskStatus(state,task,date) {
  if (!taskRemaining(task)) return 'Done'
  if (task.deadline<date) return 'Overdue'
  return task.blocked || progressPercent(task)>0 || state.officeTimers?.[task.owner]?.taskId===task.id ? 'In progress' : 'Not started'
}

export function departmentMetrics(state,department,monday,date,mode='all') {
  const members = departmentMembers(state, department)
  const days = weekDates(monday)
  const tasksByPerson = members.map(user => ({ user, tasks:tasksFor(state,user.id,mode).filter(task => (task.deadline<days[0] && taskRemaining(task)>0 || days.includes(task.deadline) || days.some(day=>allocatedHours(state,{ ...task, progress:0 },day)>0))) }))
  const people = tasksByPerson.map(({ user,tasks }) => {
    const rows = tasks.map(task => ({
      ...task, statusLabel:taskStatus(state,task,date), user,
      planned:days.reduce((sum,day)=>sum+allocatedHours(state,{ ...task,progress:0 },day),0),
      expected:days.filter(day=>day<=date).reduce((sum,day)=>sum+allocatedHours(state,{ ...task,progress:0 },day),0),
    }))
    const planned = rows.reduce((sum,task)=>sum+task.planned,0)
    const remaining = rows.reduce((sum,task)=>sum+days.reduce((hours,day)=>hours+allocatedHours(state,task,day),0),0)
    const hidden = rows.filter(hiddenTask).reduce((sum,task)=>sum+days.reduce((hours,day)=>hours+allocatedHours(state,task,day),0),0)
    const actual = rows.reduce((sum,task)=>sum+task.planned*progressPercent(task)/100,0)
    const expected = rows.reduce((sum,task)=>sum+task.expected,0)
    const loads = days.map(day=>({ day,...cell(state,user.id,day,mode) }))
    return { user, rows, planned, remaining, hidden, actual, expected, actualPct:pct(actual,planned), expectedPct:pct(expected,planned),
      hiddenPct:pct(hidden,remaining), loads, spare:round1(loads.reduce((sum,load)=>sum+(load.onLeave?0:Math.max(0,load.limit-load.total)),0)) }
  })
  const shared = state.tasks.filter(task=>task.requestedFromDepartmentId===department &&
    !members.some(user=>user.id===task.owner) && days.includes(task.deadline) &&
    people.every(person=>!person.rows.some(row=>row.id===task.id)) && taskInMode(task,mode))
    .map(task=>({ ...task,statusLabel:taskStatus(state,task,date),user:state.users.find(user=>user.id===task.owner),
      planned:0,expected:0 }))
  return { days,members,people,tasks:[...people.flatMap(person=>person.rows),...shared] }
}

export function reportTotals(state, { tasks, people }, date, mode) {
  const due = tasks.filter(task => task.statusLabel !== 'Done' && task.deadline === date)
  const overdue = tasks.filter(task => task.statusLabel === 'Overdue')
  const risks = tasks.filter(task => !['Done', 'Overdue'].includes(task.statusLabel) && (task.blocked || deadlineRisk(state, task, date, mode)?.atRisk))
  const done = tasks.filter(task => task.statusLabel === 'Done')
  const overloaded = people.flatMap(({ user, loads }) => loads.filter(load => load.key === 'over').map(load => ({ user, ...load })))
  return { due, overdue, risks, done, overloaded }
}

export function dailyDigest(state,user,date=todayISO(),mode='all') {
  const tasks = tasksFor(state,user.id,mode)
  const logs = state.progressLogs.filter(log=>log.userId===user.id && (log.date??log.at.slice(0,10))===date && tasks.some(task=>task.id===log.taskId))
  const latest = new Map(logs.map(log=>[log.taskId,log]))
  const taskList = matches => tasks.filter(task=>taskRemaining(task)>0&&matches(task)).map(task=>workLabel(task.name)).join(', ') || 'None'
  const progress = [...latest.values()].map(log=>workLabel(log.taskName ?? tasks.find(task=>task.id===log.taskId)?.name ?? 'Task')+' · '+Math.round(log.percent)+'%')
  const workload = cell(state,user.id,date,mode)
  const requests = state.moveRequests.filter(request=>request.state==='pending' && [request.fromUserId,request.toUserId].includes(user.id)).length
  return [
    ['Progress and completed work', progress.join('; ') || 'No progress logged today.'],
    ['Due today',taskList(task=>task.deadline===date)], ['Overdue',taskList(task=>task.deadline<date)],
    ['Capacity',workload.total+'h committed of '+workload.limit+'h'+(workload.key==='over'?' · Over capacity':'')],
    ['Pending requests', String(requests)],
  ]
}

export function weeklyDigest(state,department,monday,date,mode='all') {
  const { days, people, members, tasks } = departmentMetrics(state,department,monday,date,mode)
  const roster = new Set(members.map(user=>user.id))
  const completed = tasks.filter(task=>task.statusLabel==='Done')
  const overdue = tasks.filter(task=>task.statusLabel==='Overdue')
  const risks = tasks.filter(task=>taskRemaining(task)>0 && (task.blocked || deadlineRisk(state,task,date,mode)?.atRisk))
  const total = field=>people.reduce((sum,person)=>sum+person[field],0)
  const actual = pct(total('actual'),total('planned'))
  const expected = pct(total('expected'),total('planned'))
  const overloaded = people.flatMap(person=>person.loads.filter(load=>load.key==='over').map(load=>({ ...load,user:person.user })))
  const list = (items, empty) => items.length ? items.join('; ') + '.' : empty
  const nextDays = weekDates(addDays(monday,7)).slice(0,5)
  const warning = nextWeekOverload(state,members,monday,mode)
  const next = warning ? [{ ...warning, day:warning.date,total:warning.workload.total }] : []
  const clusters = nextDays.map(day=>[day,tasks.filter(task=>task.deadline===day&&taskRemaining(task)).length]).filter(([,count])=>count>1)
  const stale = staleMembers(state,members,date)
  const moves = state.moveRequests.filter(request=> (roster.has(request.fromUserId)||roster.has(request.toUserId)) &&
    (request.date ?? request.createdAt?.slice(0,10))>=days[0] && (request.date ?? request.createdAt?.slice(0,10))<=days.at(-1))
  const cross = state.moveRequests.filter(request=>request.type==='cross_department' &&
    [request.fromDepartmentId,request.toDepartmentId].includes(department) && days.includes(request.date))
  const elapsed = request=>{
    const end = request.completedAt??request.decidedAt
    const hours = (Date.parse(end)-Date.parse(request.createdAt))/3600000
    return Number.isFinite(hours)?round1(Math.max(0,hours))+'h':null
  }
  const crossText = cross.length+' cross-department requests. '+list(cross.map(request=>{
    const duration=elapsed(request)
    return departmentName(request.fromDepartmentId)+' → '+departmentName(request.toDepartmentId)+' · '+
      (request.completedAt?'completed':request.status.replaceAll('_',' '))+(duration?' in '+duration:'')
  }),'')
  const unconfirmed = members.reduce((sum,user)=>sum+(state.officeInbox?.[user.id]??[]).filter(id=>!state.uploads[user.id]?.messageIds?.includes(id)).length,0)
  const quietTasks = tasks.filter(task=>taskRemaining(task) && task.deadline<=addDays(date,2) &&
    !state.progressLogs.some(log=>log.taskId===task.id && (log.date??log.at.slice(0,10))>=addDays(date,-3) && (log.date??log.at.slice(0,10))<=date) &&
    (task.deadline<date || task.scheduledDate && task.scheduledDate<=addDays(date,-3)))
  const repeat = people.filter(person=>person.loads.some((load,i)=>load.key==='over' && person.loads[i-1]?.key==='over'))
  const describe = task=>workLabel(task.name)+' ('+task.user.name+')'
  const actions = [
    overloaded.length && 'Review a handoff for '+overloaded[0].user.name+' on '+shortDate(overloaded[0].day)+'.',
    stale.length && 'Check in with '+stale[0].user.name+' about progress.',
    (risks.length||overdue.length) && 'Review the deadline for '+workLabel((overdue[0]??risks[0]).name)+'.',
    next.length && 'Review next week’s workload for '+next[0].user.name+'.',
    clusters.length && 'Spread the deadlines on '+shortDate(clusters[0][0])+'.',
  ].filter(Boolean).slice(0,3)
  return [
    ['Headline',completed.length+' of '+tasks.length+' tasks done ('+pct(completed.length,tasks.length)+'%). '+overdue.length+' overdue, '+risks.length+' at risk. '+overloaded.length+' over-capacity person-days.'],
    ['Progress',actual+'% complete vs '+expected+'% expected · '+(actual>expected?'Ahead':actual<expected?'Behind':'On track')+'. '+list(overdue.map(task=>describe(task)+' · '+Math.round((Date.parse(date)-Date.parse(task.deadline))/86400000)+' days late'),'No overdue tasks.')],
    ['Workload',list(overloaded.map(load=>load.user.name+' '+shortDate(load.day)+' ('+load.total+'h)'),'No overload.')+' '+list(people.filter(person=>person.spare).map(person=>person.user.name+' has '+person.spare+'h spare'),'No spare hours.')+(repeat.length?' Repeated overload: '+repeat.map(person=>person.user.name).join(', ')+'.':'')],
    ['Hidden workload',pct(total('hidden'),total('remaining'))+'% of weekly task hours came from messages outside the project plan.'],
    ['Risks and blockers',list(risks.map(task=>{const risk=deadlineRisk(state,task,date,mode);return describe(task)+' · '+(task.blocked?'Blocked':(risk?.remaining??0)+'h left, '+(risk?.free??0)+'h available before deadline')}),'No deadline risks flagged.')+' '+list(stale.map(({user,days})=>user.name+': no progress logged in '+days+' days'),'No stale progress flags.')+' '+list(quietTasks.map(task=>describe(task)+': no recent task update'),'')],
    ['Delegation and changes',moves.length+' requests · '+['approved','declined','pending'].map(status=>moves.filter(request=>request.state===status).length+' '+status).join(' · ')+'. '+list(moves.filter(request=>request.state==='approved').map(request=>workLabel(state.tasks.find(task=>task.id===request.taskId)?.name??'Task')+' · '+(request.impact??[]).join(', ')),'No completed handoffs.')+' '+crossText],
    ['Next week',list(next.map(load=>load.user.name+' at '+load.total+'h on '+shortDate(load.day)),'No overload forecast.')+' '+list(clusters.map(([day,count])=>count+' deadlines on '+shortDate(day)),'No deadline clusters.')],
    ['Recommended actions',actions.length ? actions.join(' ') : 'Keep reviewing planned work and new findings as they arrive.'],
    ['Data notes',unconfirmed+' findings await confirmation. Workload is based on approved tasks, meetings, and recorded progress.'],
  ]
}

export const digestText = sections => sections.map(([title,body])=>title+'\n'+body).join('\n\n')

export function weeklyBrief(report) {
  const preferred = ['Headline', 'Hidden workload', 'Risks and blockers', 'Next week', 'Recommended actions', 'Data notes']
  const blocks = report.trim().split(/\n\s*\n/)
  const selection = blocks.filter(block=>preferred.includes(block.split('\n')[0]))
  const words = (selection.length ? selection.join('\n\n') : report).match(/\S+\s*/g) ?? []
  return words.slice(0,225).join('').trim() + (words.length>225?'…':'')
}
