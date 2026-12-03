import { useState } from 'react'
import { actOnCross, crossCandidates, crossForManager, crossStatus, pendingCross, sendCross } from '../lib/crossDepartment.js'
import { departmentName, skillLabels } from '../lib/departments.js'
import { shortDate, workLabel } from '../lib/format.js'
import { taskSkill } from '../lib/store.js'

function CrossTask({ task, request }) {
  return <>
    <h3>{workLabel(task.name)}</h3>
    <p>{departmentName(request.fromDepartmentId)} → {departmentName(request.toDepartmentId)}</p>
    <p>Due {shortDate(request.deadline)}{request.deadline===task.deadline&&task.deadlineTime?' · '+task.deadlineTime:''}</p>
    <p className="cross-required-skill">Required skill <span className="skill-tag">{skillLabels[taskSkill(task)]??taskSkill(task)}</span></p>
    {request.note&&<p>{request.note}</p>}
  </>
}

export function CrossRequestForm({ update, task, date, options, onClose, employee }) {
  const [department,setDepartment] = useState(options[0].department.id)
  const [deadline,setDeadline] = useState(task.deadline)
  const [note,setNote] = useState('')
  return <form className="office-finding" onSubmit={event=>{
    event.preventDefault()
    update(current=>sendCross(current,task.id,department,{ date,deadline,note }))
    onClose()
  }}>
    <label>Target department<select value={department} onChange={event=>setDepartment(event.target.value)}>
      {options.map(({department:option},index)=><option key={option.id} value={option.id}>{option.name}{index===0?' · Suggested':''}</option>)}
    </select></label>
    <label>Deadline<input type="date" min={date} value={deadline} onChange={event=>setDeadline(event.target.value)}/></label>
    <label>Note (optional)<input value={note} maxLength={240} onChange={event=>setNote(event.target.value)}/></label>
    <div className="office-actions"><button className="office-action">{employee?'Send to my manager':'Send department request'}</button>
      <button type="button" className="office-action secondary" onClick={onClose}>Cancel</button></div>
  </form>
}

export function CrossInboxCard({ state,update,request }) {
  const task=state.tasks.find(item=>item.id===request.taskId)
  const [reason,setReason] = useState('')
  const [date,setDate] = useState('')
  const [override,setOverride] = useState(null)
  const act=(action,payload)=>update(current=>actOnCross(current,request.id,request.revision??0,action,payload))
  if (!task) return null
  return <article className="office-message">
    <small>Cross-department handoff</small><CrossTask task={task} request={request}/>
    <p>{crossStatus(state,request)}</p>
    {request.status==='pending_home_manager'?<>
      <p>Requested by {state.users.find(user=>user.id===request.submittedBy)?.name}.</p>
      <div className="office-actions"><button className="office-action" onClick={()=>act('forward')}>Forward to {departmentName(request.toDepartmentId)}</button>
        <button className="office-action secondary" onClick={()=>act('cancel')}>Decline request</button></div>
    </>:request.status==='pending_requester'?<>
      <p>Proposed deadline {shortDate(request.proposedDeadline)}</p>
      <div className="office-actions"><button className="office-action" onClick={()=>act('accept_counter')}>Accept revised deadline</button>
        <button className="office-action secondary" onClick={()=>act('cancel')}>Cancel request</button></div>
    </>:<>
      <p>Work date {shortDate(request.date)}</p>
      <ul className="picker-list">
        {crossCandidates(state,request).filter(candidate=>candidate.level).map(candidate=><li key={candidate.user.id}>
          <div className="picker-actions"><strong>{candidate.user.name}</strong>
            <button type="button" className="office-action" disabled={!candidate.eligible||!candidate.fits&&override!==candidate.user.id}
              onClick={()=>act('assign',{userId:candidate.user.id,override:override===candidate.user.id})}>Assign</button></div>
          <p>{candidate.level ? candidate.before.total+'h → '+candidate.after.total+'h · '+candidate.after.percent+'%' :
            candidate.before.total+'h · No '+(skillLabels[taskSkill(task)]??taskSkill(task)).toLowerCase()+' skill'}</p>
          {candidate.level==='backup'&&<p>Backup, may take longer · {candidate.hours}h with 25% buffer</p>}
          {candidate.declined&&<p>Already declined this request</p>}
          {candidate.level&&candidate.before.onLeave&&<p>On leave</p>}
          {candidate.eligible&&!candidate.fits&&<label className="office-field-error">
            <input type="checkbox" checked={override===candidate.user.id} onChange={event=>setOverride(event.target.checked?candidate.user.id:null)}/>
            {' '}Confirm overload override for {candidate.user.name}
          </label>}
        </li>)}
      </ul>
      <div className="office-finding">
        <label>Propose a later deadline<input type="date" value={date} onChange={event=>setDate(event.target.value)}/></label>
        <button type="button" className="office-action secondary" disabled={!date||date<=request.deadline} onClick={()=>act('counter',{deadline:date})}>Send counter-offer</button>
        <label>Decline reason<input value={reason} maxLength={240} onChange={event=>setReason(event.target.value)}/></label>
        <button type="button" className="office-action secondary" disabled={!reason.trim()} onClick={()=>act('decline_manager',{reason})}>Decline with reason</button>
      </div>
    </>}
  </article>
}

export function CrossMemberCard({ state,update,request }) {
  const task=state.tasks.find(item=>item.id===request.taskId)
  const candidate=crossCandidates(state,request).find(item=>item.user.id===request.toUserId)
  const canAccept=candidate?.eligible&&(candidate.fits||request.override)
  if (!task) return null
  return <article className="office-message"><small>Cross-department handoff</small><CrossTask task={task} request={request}/>
    {candidate&&<p>{shortDate(request.date)} · {candidate.before.total}h → {candidate.after.total}h</p>}
    {request.override&&<p className="office-field-error">Your manager approved an overload override.</p>}
    {!canAccept&&<p className="office-field-error">Your skill or availability changed. Decline so your manager can review the request again.</p>}
    <div className="office-actions">
      <button className="office-action" disabled={!canAccept} onClick={()=>update(current=>actOnCross(current,request.id,request.revision,'accept'))}>Accept</button>
      <button className="office-action secondary" onClick={()=>update(current=>actOnCross(current,request.id,request.revision,'decline_member'))}>Decline</button>
    </div>
  </article>
}

export function CrossRequestList({ state,update,manager,filter,department,compact=false }) {
  const [now] = useState(Date.now)
  const requests=crossForManager(state,manager.id).filter(request=>!filter||filter==='all'||
    [request.fromDepartmentId,request.toDepartmentId].includes(filter))
    .filter(request=>!department||[request.fromDepartmentId,request.toDepartmentId].includes(department))
    .filter(request=>!compact||pendingCross(request)||request.status==='declined_by_member'||request.completedAt)
  return <div className="office-message">
    <h3>Cross-department requests</h3>
    {!compact&&<p>{requests.filter(r=>r.requestedBy===manager.id).length} sent · {requests.filter(r=>r.receivingManager===manager.id).length} received</p>}
    {compact&&!requests.length&&<p>No requests to review.</p>}
    {requests.map(request=>{
      const task=state.tasks.find(item=>item.id===request.taskId)
      if (!task) return null
      const age=Math.max(0,Math.floor((now-Date.parse(request.createdAt))/86400000))
      const duration=(Date.parse(request.completedAt??request.decidedAt)-Date.parse(request.createdAt))/3600000
      return <details key={request.id}><summary>{workLabel(task.name)} · {crossStatus(state,request)}</summary>
        <p>{departmentName(request.fromDepartmentId)} → {departmentName(request.toDepartmentId)} · {Number.isFinite(age)?age+'d old':'Age unavailable'}</p>
        {Number.isFinite(duration)&&<p>Time to {request.completedAt?'completion':'decision'} · {Math.max(0,duration).toFixed(1)}h</p>}
        {request.impact&&<p>{request.impact.join(' · ')}</p>}
        {request.events?.map((entry,index)=><p key={index}>{entry.actor} · {entry.action} · {entry.when.slice(0,16).replace('T',' ')} UTC<br/>{entry.detail}</p>)}
        {request.requestedBy===manager.id&&(pendingCross(request)||request.status==='declined_by_member')&&
          <button className="office-action secondary" onClick={()=>update(current=>actOnCross(current,request.id,request.revision??0,'cancel'))}>Cancel request</button>}
      </details>
    })}
  </div>
}
