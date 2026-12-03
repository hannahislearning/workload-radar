import { useLayoutEffect, useRef, useState } from 'react'
import { cell, taskRemaining, taskDay, allocatedHours, deadlineRisk, round1, taskSkill, tasksFor, meetingsFor } from '../lib/store.js'
import { CrossRequestForm } from './CrossDepartment.jsx'
import { crossOptions, crossStatus } from '../lib/crossDepartment.js'
import { departmentName, skillLabels } from '../lib/departments.js'
import { shortDate, workLabel } from '../lib/format.js'
import { requestMove } from '../lib/transfers.js'
import MovePicker from './MovePicker.jsx'
import RiskFlag from './RiskFlag.jsx'
import { agentDraftPhase, canDraftWithAgent, COPYWRITING_AGENT } from '../lib/agentDrafts.js'

export default function DayDrawer({ state, update, selection, mode, isManager, onDismiss }) {
  const dialogRef = useRef(null)
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog.open) dialog.showModal()
  }, [])

  return <dialog className="day-drawer" ref={dialogRef} aria-labelledby="day-drawer-title" onClose={onDismiss}
    onClick={(event) => { if (event.target === event.currentTarget) dialogRef.current.close() }}>
    <DayDetails state={state} update={update} selection={selection} mode={mode} isManager={isManager}
      close={() => dialogRef.current.close()}/>
  </dialog>
}


const drawerTabs = [['tasks','Tasks'],['transfer','Transfer'],['history','History']]

function TransferHistory({ state, user }) {
  const history = state.moveRequests.filter(request=>request.state!=='pending'&&
    (request.fromUserId===user.id||request.toUserId===user.id)).toReversed()
  const who = id=>state.users.find(member=>member.id===id)?.name
  if (!history.length) return <p className="drawer-note">No previous transfers for {user.name}.</p>
  return <section className="drawer-section"><h3>Previous transfers</h3><ul className="drawer-task-list">
    {history.map(request=>{
      const date = request.completedAt??request.decidedAt??request.updatedAt??request.createdAt
      const to = who(request.toUserId)??departmentName(request.toDepartmentId)
      const status = request.type==='cross_department'?crossStatus(state,request)
        : {approved:'Approved',declined:'Declined',cancelled:'Cancelled'}[request.state]??request.state
      return <li key={request.id}>
        <div className="drawer-task-line"><strong>{workLabel(state.tasks.find(task=>task.id===request.taskId)?.name??'Task')}</strong><span>{status}</span></div>
        <p className="muted">{[who(request.fromUserId),to].filter(Boolean).join(' → ')}{date?' · '+shortDate(date.slice(0,10)):''}</p>
        {request.impact&&<p className="muted">{request.impact.join(' · ')}</p>}
        {request.reason&&<p className="muted">{request.reason}</p>}
      </li>
    })}
  </ul></section>
}

export function DayDetails({ state, update, selection, mode, isManager, close, suggestion, tabbed=false, now }) {
  const pickerRef = useRef(null)
  const [crossForm,setCrossForm] = useState(null)
  const { user, date } = selection
  const summary = cell(state,user.id,date,mode)
  const tasks = tasksFor(state,user.id,mode).filter(task=>taskRemaining(task)>0&&
    (allocatedHours(state,task,date)>0||task.deadline===date))
  const meetings = meetingsFor(state,user.id,date)
  const requests = state.moveRequests.filter(request=>request.state==='pending'||request.status==='declined_by_member')
  const groups = [
    ['Tasks due this day',tasks.filter(task=>task.deadline===date)],
    ['Scheduled tasks',tasks.filter(task=>task.deadline!==date)],
  ]
  const pickerTask = isManager&&state.movePicker?.date===date ? tasks.find(task=>task.id===state.movePicker.taskId) : null
  const activePicker = pickerTask&&!requests.some(request=>request.taskId===pickerTask.id)&&state.agentDrafts?.[pickerTask.id]?.status!=='drafting'
  const [activeTab,setActiveTab] = useState(pickerTask?'transfer':'tasks')
  const [transferTaskId,setTransferTaskId] = useState(pickerTask?.id)
  const transferTask = pickerTask??tasks.find(task=>task.id===transferTaskId)
  const tabs = isManager?drawerTabs:drawerTabs.filter(([id])=>id!=='transfer')
  const showTasks = !tabbed||activeTab==='tasks'
  const showTransfers = isManager&&(!tabbed||activeTab==='transfer')
  const agentSuggestion = isManager&&showTasks&&tasks.find(task=>canDraftWithAgent(state,task,date))

  function openTransfer(task) {
    if (tabbed) {
      setTransferTaskId(task.id)
      setCrossForm(null)
      setActiveTab('transfer')
    }
    requestMove(update,state,task,date)
  }

  useLayoutEffect(()=>{
    if (activePicker&&showTransfers) pickerRef.current?.focus({preventScroll:false})
  },[activePicker,showTransfers,state.movePicker?.taskId,state.movePicker?.date])

  function navigateTabs(event,index) {
    const targets = { ArrowRight:(index+1)%tabs.length,ArrowLeft:(index+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1 }
    const next = targets[event.key]
    if (next===undefined) return
    event.preventDefault()
    setActiveTab(tabs[next][0])
    event.currentTarget.parentElement.children[next]?.focus()
  }

  function transferChoices(task,showMove=true) {
    const draft=state.agentDrafts?.[task.id]
    if (draft?.status==='drafting') return <p className="drawer-note">{agentDraftPhase(draft,now)==='review'?'Waiting for caption approval':'Copywriting Agent is drafting'}</p>
    const pending = requests.find(request=>request.taskId===task.id)
    if (pending) return <p className="drawer-note">{pending.type==='cross_department'?crossStatus(state,pending):
      'Waiting for '+state.users.find(member=>member.id===pending.toUserId)?.name+'’s approval'}</p>
    if (!isManager) return null
    const options = crossOptions(state,task,date)
    return <>
      {(showMove||options.length>0)&&<div className="office-actions">
        {showMove&&<button type="button" className="btn tiny" onClick={()=>openTransfer(task)}>Move task</button>}
        {options.length>0&&<button type="button" className="btn tiny" onClick={()=>setCrossForm(task.id)}>Request from another department</button>}
      </div>}
      {crossForm===task.id&&options.length>0&&<CrossRequestForm update={update} task={task} date={date} options={options} onClose={()=>setCrossForm(null)}/>}
    </>
  }

  const overview = <div className={tabbed?'schedule-overview':undefined}>
    <header className="drawer-header">
      <div><h2 id="day-drawer-title">{user.name}</h2><p>{shortDate(date)} · {mode==='all'?'Actual workload':'Planned workload'}</p></div>
      {close&&<button type="button" className="btn ghost" autoFocus onClick={close}>Close</button>}
    </header>
    <div className={'drawer-summary workload-'+summary.key}><strong>{summary.total}h committed</strong><span>{summary.label} · {summary.available}h work capacity of {summary.limit}h</span></div>
  </div>

  return <>{tabbed&&overview}<div className={tabbed?'network-person-details schedule-tabs-card':undefined}><div className="drawer-content">
    {tabbed&&<div className="office-detail-tabs" role="tablist" aria-label="Employee details">{tabs.map(([id,label],index)=><button
      type="button" role="tab" key={id} id={'details-tab-'+id} aria-controls="details-tab-panel" aria-selected={activeTab===id}
      tabIndex={activeTab===id?0:-1} onKeyDown={event=>navigateTabs(event,index)} onClick={()=>setActiveTab(id)}>
      <span aria-hidden="true">{index+1}</span>{label}
    </button>)}</div>}
    {!tabbed&&overview}
    <div id={tabbed?'details-tab-panel':undefined} role={tabbed?'tabpanel':undefined} aria-labelledby={tabbed?'details-tab-'+activeTab:undefined}>
      {showTasks&&suggestion&&<article className="office-recommendation">
        <small>AI RECOMMENDS</small><strong>{workLabel(suggestion.task.name)}</strong><p>Move to {suggestion.to.name}.</p>
        <button type="button" className="office-action" onClick={()=>openTransfer(suggestion.task)}>Review transfer</button>
      </article>}
      {agentSuggestion&&<article className="office-recommendation agent-recommendation">
        <small>AI RECOMMENDS</small><strong>{COPYWRITING_AGENT}</strong>
        <p>{workLabel(agentSuggestion.name)} · English and Malay drafts for {user.name} to approve.</p>
        <button type="button" className="office-action" onClick={()=>openTransfer(agentSuggestion)}>Review agent suggestion</button>
      </article>}
      {!tabbed&&showTransfers&&summary.key==='over'&&!suggestion&&<p className="drawer-note">No same-department transfer is recommended for this day.</p>}
      {showTasks&&summary.onLeave&&<p className="drawer-note">On leave · 0h available for work</p>}
      {showTasks&&groups.filter(([,items])=>items.length).map(([heading,items])=><section className="drawer-section" key={heading}>
        <h3>{heading}</h3>
        <ul className="drawer-task-list">{items.map(task=>{
          const allocated = allocatedHours(state,task,date)
          return <li key={task.id}>
            <div className="drawer-task-line"><strong>{workLabel(task.name)}</strong><span>{task.hours}h est.</span></div>
            <p className="muted">{round1(taskRemaining(task))}h left · Due {shortDate(task.deadline)}{task.deadlineTime?' · '+task.deadlineTime:''}
              {allocated>0?' · '+round1(allocated)+'h allocated today':' · Scheduled '+shortDate(taskDay(task))}</p>
            {tabbed&&<p className="muted drawer-required-skill">Required skill <span className="skill-tag">{skillLabels[taskSkill(task)]??taskSkill(task)}</span></p>}
            {task.requestedFromDepartmentId&&<p className="drawer-note">Requested by {departmentName(task.requestedFromDepartmentId)}</p>}
            {task.blocked&&<p className="drawer-note">Marked blocked</p>}
            <RiskFlag risk={deadlineRisk(state,task,date,mode)} deadline={task.deadline}/>
            {!tabbed&&transferChoices(task)}
            {tabbed&&isManager&&(state.agentDrafts?.[task.id]?.status==='drafting'||requests.some(request=>request.taskId===task.id)
              ? <p className="drawer-note">{state.agentDrafts?.[task.id]?.status==='drafting'?'Agent draft in progress':'Transfer requested'}</p>
              : <div className="card-action-reveal"><div><button type="button" className="office-action" onClick={()=>openTransfer(task)}>Transfer task</button></div></div>)}
          </li>
        })}</ul>
      </section>)}
      {showTasks&&meetings.length>0&&<section className="drawer-section"><h3>Meetings</h3>
        <ul className="drawer-task-list">{meetings.map(meeting=><li key={meeting.id} className="drawer-task-line"><strong>{workLabel(meeting.name)}</strong><span>{meeting.hours}h</span></li>)}</ul>
      </section>}
      {showTasks&&!tasks.length&&!meetings.length&&<p className="drawer-note">No tasks or meetings on this day.</p>}
      {tabbed&&showTransfers&&(transferTask
        ? <section className="drawer-section selected-transfer" aria-label="Selected task transfer">
          {activePicker?<MovePicker state={state} update={update} headingRef={pickerRef}/>
            : <h3>{workLabel(transferTask.name)} · {round1(taskRemaining(transferTask))}h left</h3>}
          {transferChoices(transferTask,!activePicker)}
        </section>
        : <p className="drawer-note">Choose a task in the Tasks tab to see its transfer options.</p>)}
      {!tabbed&&activePicker&&<section className="drawer-section"><MovePicker state={state} update={update} headingRef={pickerRef}/></section>}
      {tabbed&&activeTab==='history'&&<TransferHistory state={state} user={user}/>}
    </div>
  </div></div></>
}
