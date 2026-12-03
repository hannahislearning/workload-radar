import { useState } from 'react'
import { CharacterAvatar } from './OfficeFloor.jsx'
import RiskFlag from './RiskFlag.jsx'
import { departmentName, skillLabels } from '../lib/departments.js'
import { shortDate, workLabel } from '../lib/format.js'
import { loggedSeconds, logProgress, timerLabel } from '../lib/officeFlow.js'
import { deadlineRisk, progressPercent, round1, startOfWeek, taskAllocations, taskRemaining, tasksFor, taskSkill, weekDates } from '../lib/store.js'

const periods = [['all','All tasks'],['week','This week'],['today','Selected day'],['backlog','Backlog']]
const lanes = [['upcoming','Upcoming tasks'],['progress','In progress'],['completed','Completed']]

export default function EmployeeTaskBoard({ state,update,user,date,mode,now,onAction,onSchedule }) {
  const [period,setPeriod] = useState('all')
  const [filter,setFilter] = useState('all')
  const [editing,setEditing] = useState(null)
  const week = weekDates(startOfWeek(date))
  const active = state.officeTimers?.[user.id]
  const tasks = tasksFor(state,user.id,mode)
  const live = tasks.find(task=>task.id===active?.taskId)
  const cards = tasks.map(task=>{
    const progress = progressPercent(task)
    const running = active?.taskId===task.id
    const lane = progress===100?'completed':running||progress>0||task.blocked?'progress':'upcoming'
    const dates = [task.deadline,...taskAllocations(state,{...task,status:'approved',progress:0}).map(entry=>entry.date)]
    const risk = deadlineRisk(state,task,date,mode)
    return { task,progress,running,lane,dates,risk }
  }).filter(({ task,lane,dates,risk })=>{
    const matchesPeriod = period==='all'||period==='today'&&dates.includes(date)||period==='week'&&dates.some(day=>week.includes(day))||
      period==='backlog'&&lane==='upcoming'&&dates.every(day=>day>week.at(-1))
    const matchesFilter = filter==='all'||filter==='risk'&&risk?.atRisk||filter==='blocked'&&task.blocked
    return matchesPeriod&&matchesFilter
  }).sort((a,b)=>Number(!!b.risk?.atRisk)-Number(!!a.risk?.atRisk)||(a.task.deadline??'').localeCompare(b.task.deadline??''))

  return <div className="employee-task-board" aria-label="Your taskboard">
    <div className="task-board-toolbar">
      <div className="task-board-periods" role="group" aria-label="Date range">{periods.map(([key,label])=><button key={key}
        type="button" aria-pressed={period===key} onClick={()=>setPeriod(key)}>{label}</button>)}</div>
      <label>Quick filter <select value={filter} onChange={event=>setFilter(event.target.value)}>
        <option value="all">All statuses</option><option value="risk">At risk</option><option value="blocked">Blocked</option>
      </select></label>
    </div>
    {live&&<div className="live-timer"><i/><div>Working on <strong>{workLabel(live.name)}</strong></div>
      <b>{timerLabel(Math.max(0,Math.floor((now-active.start)/1000)))}</b></div>}
    <div className="task-board-columns">
      {lanes.map(([key,label])=>{
        const items = cards.filter(card=>card.lane===key)
        return <section className={'task-board-lane lane-'+key} key={key} aria-label={label}>
          <h2>{label} <span>{items.length}</span></h2>
          {items.length===0&&<p className="task-board-empty">No tasks here.</p>}
          {items.map(({task,progress,running,risk})=><article className="task-board-card" key={task.id}>
            <div className="task-board-card-body">
              <span className="task-board-skill">{skillLabels[taskSkill(task)]??'Task'}</span>
              <h3>{workLabel(task.name)}</h3>
              <p>{key==='completed'?'Completed':round1(taskRemaining(task))+'h left · '+Math.round(progress)+'% complete'}</p>
              {task.requestedFromDepartmentId&&<p>Requested by {departmentName(task.requestedFromDepartmentId)}</p>}
              {task.deadline&&<span className="task-board-due">Due {shortDate(task.deadline)}{task.deadlineTime?' · '+task.deadlineTime:''}</span>}
              <RiskFlag risk={risk} deadline={task.deadline}/>
              {key!=='completed'&&<div className="office-actions">
                <button type="button" className="office-action" disabled={!!active&&!running} onClick={()=>onAction('timer',task,Date.now())}>{running?'Pause':'Start'}</button>
                <button type="button" className="office-action secondary" disabled={!!active&&!running} onClick={()=>onAction('done',task,Date.now())}>Done</button>
                <button type="button" className="office-action secondary" disabled={!!active} onClick={()=>setEditing(task.id)}>Log progress</button>
                <button type="button" className="office-action secondary" onClick={()=>update(current=>current.currentUserId!==user.id?current:
                  {...current,tasks:current.tasks.map(item=>item.id===task.id&&item.owner===user.id?{...item,blocked:!item.blocked}:item)})}>{task.blocked?'Remove blocker':'Mark blocked'}</button>
              </div>}
              {editing===task.id&&<form className="office-progress-form" onSubmit={event=>{
                event.preventDefault()
                const value=Number(new FormData(event.currentTarget).get('percent'))
                update(current=>logProgress(current,user.id,task.id,value,Date.now(),date))
                setEditing(null)
              }}>
                <label>Complete (%) <input name="percent" required type="number" min="0" max="100" step="1" defaultValue={Math.round(progress)}/></label>
                <button type="submit" className="office-action">Save</button>
                <button type="button" className="office-action secondary" onClick={()=>setEditing(null)}>Cancel</button>
              </form>}
            </div>
            <footer><CharacterAvatar userId={user.id}/><strong>{user.name}</strong>
              {loggedSeconds(state,user.id,task.id)>0&&<small>{timerLabel(loggedSeconds(state,user.id,task.id))} logged</small>}
            </footer>
          </article>)}
        </section>
      })}
    </div>
    <button type="button" className="office-action secondary" onClick={onSchedule}>View my schedule</button>
  </div>
}
