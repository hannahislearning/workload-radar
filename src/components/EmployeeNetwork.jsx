import { useLayoutEffect, useRef } from 'react'
import { CrossRequestForm } from './CrossDepartment.jsx'
import { crossOptions } from '../lib/crossDepartment.js'
import { loggedSeconds, logTotalHours, tasksToday } from '../lib/officeFlow.js'
import { allocatedHours, round1, taskDay, taskRemaining, taskSkill } from '../lib/store.js'
import { skillLabels } from '../lib/departments.js'
import { shortDate, workLabel } from '../lib/format.js'
import RiskFlag from './RiskFlag.jsx'

export function EmployeeTaskDetails({ state,user,date,mode,selected }) {
  const tasks = tasksToday(state,user.id,date,mode)
  return <div className="office-feed">{tasks.length===0&&<p className="office-hint">No open tasks for {shortDate(date)}.</p>}
    {tasks.map(({task,risk})=><article className={'office-message'+(task.id===selected?' selected-task-detail':'')} key={task.id}>
      <h3>{workLabel(task.name)}</h3>
      <p>Due {shortDate(task.deadline)}{task.deadlineTime?' · '+task.deadlineTime:''} · {round1(allocatedHours(state,task,date))}h scheduled</p>
      <p>{round1(taskRemaining(task))}h left · {Math.round(task.progress||0)}% complete</p>
      <p>Required skill · {skillLabels[taskSkill(task)]}</p><RiskFlag risk={risk} deadline={task.deadline}/>
    </article>)}
  </div>
}

export function EmployeeHandoff({ state,update,user,date,mode,onClose }) {
  const eligible = tasksToday(state,user.id,date,mode).flatMap(({task})=>{
    const workDate = date<=task.deadline ? date : taskDay(task)
    const options = crossOptions(state,task,workDate,true)
    return options.length ? [{ task,workDate,options }] : []
  })
  return <div className="office-feed"><p className="office-hint">Ask your manager to forward work that requires a skill from another department.</p>
    {!eligible.length&&<p className="office-hint">No eligible tasks for {shortDate(date)}.</p>}
    {eligible.map(({task,workDate,options})=><article className="office-message" key={task.id}><h3>{workLabel(task.name)}</h3>
      <CrossRequestForm employee update={update} task={task} date={workDate} options={options} onClose={onClose}/>
    </article>)}
  </div>
}

export function HoursDialog({ state,update,user,task,date,onClose }) {
  const dialog = useRef(null)
  const previous = loggedSeconds(state,user.id,task.id)/3600
  useLayoutEffect(()=>{dialog.current.showModal()},[])
  return <dialog className="network-hours-dialog" ref={dialog} aria-labelledby="hours-title" onClose={onClose}
    onKeyDown={event=>{if(event.key==='Escape')event.stopPropagation()}}>
    <form onSubmit={event=>{
      event.preventDefault()
      const hours=Number(new FormData(event.currentTarget).get('hours'))
      update(current=>logTotalHours(current,user.id,task.id,hours,date))
      onClose()
    }}>
      <h2 id="hours-title">Log progress</h2><p>{workLabel(task.name)}</p>
      <label>Total hours worked<input required autoFocus name="hours" type="number" inputMode="decimal" min={Math.floor(previous*100)/100+.01} step=".01"/></label>
      <p>Already logged {round1(previous)}h. Enter the total including those hours.</p>
      <div className="office-actions"><button className="office-action">Save hours</button>
        <button type="button" className="office-action secondary" onClick={onClose}>Cancel</button></div>
    </form>
  </dialog>
}
