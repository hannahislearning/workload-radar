
import { useState } from 'react'
import { departmentMembers, departmentOf, skillLabels } from '../lib/departments.js'
import { approveFindings, findingsFor, reviewErrors } from '../lib/extractor.js'
import { taskSkill, todayISO } from '../lib/store.js'
import { channels, channelFindings, findOfficeMessage } from '../lib/officeFlow.js'

export function InboxChannels({ state, update, me }) {
  const linked = state.connections?.[me.id] || {}
  function toggle(source) {
    update(current => {
      const next = !current.connections?.[me.id]?.[source]
      const sample = channelFindings[source]
      const inbox = current.officeInbox?.[me.id] ?? []
      return { ...current, ...(next && sample && { officeInbox:{ ...current.officeInbox,
        [me.id]:[...new Set([...inbox, sample.id])] } }), connections: { ...current.connections,
        [me.id]: { ...current.connections?.[me.id], [source]: next } } }
    })
  }
  return <div className="office-feed">
    <p className="office-hint">Demo MCP channels surface sample work in Inbox for employee review.</p>
    {channels.map(([id, label]) => <article className="office-message" key={id}>
      <small>{me.role === 'manager' ? 'Team connections' : linked[id] ? 'Connected · demo' : 'Disconnected'}</small>
      <h3>{label}</h3>
      {me.role === 'manager'
        ? <p>{departmentMembers(state,departmentOf(me)).filter(user => state.connections?.[user.id]?.[id]).length} teammates connected</p>
        : <button className="office-action" onClick={() => toggle(id)}>{linked[id] ? 'Disconnect' : 'Connect ' + label}</button>}
    </article>)}
  </div>
}

export function FindingReview({ state, update, me, messageId, onClose }) {
  const message = findOfficeMessage(messageId)
  const [items, setItems] = useState(() => findingsFor(message,state,me.id).map(item=>({ ...item,needsConfirmation:!!(item.needsConfirmation||item.needsDate),skill:taskSkill(item) })))
  const [confirm, setConfirm] = useState(false)
  const requiresCheck = item=>!(item.duplicate&&!item.keepDuplicate) &&
    (item.confidence==='low' || item.needsConfirmation)
  const invalid = items.some(item=>Object.keys(reviewErrors(item)).length || requiresCheck(item)&&!item.checked)
  const labels = { name: 'Task or meeting', hours: 'Estimated hours', deadline: 'Deadline or date' }
  function edit(index, patch) {
    setItems(list => list.map((item, i) => i === index ? { ...item, ...patch } : item))
  }
  return <article className="office-message finding-review">
    <small>{channels.find(([id])=>id===message.source)?.[1] ?? message.source} · {message.from}</small>
    <h3>{confirm ? 'Confirm schedule update' : 'Review detected work'}</h3>
    {!confirm && <p className="office-snippet">{message.text}</p>}
    {items.length === 0 && <p>No work to schedule from this message.</p>}
    {items.map((item, i) => {
      const skip = item.duplicate && !item.keepDuplicate
      const errors = reviewErrors(item)
      if (confirm) return <p key={i}>{item.name} · {skip ? 'Skip duplicate' : item.hours + 'h · ' + item.deadline + (item.isMeeting ? '' : ' · ' + skillLabels[item.skill])}</p>
      if (skip) return <div className="office-finding" key={i}><p>Matches {item.duplicateOf?.name || item.name}.</p>
        <small>Duplicate will be skipped.</small><button className="office-action secondary" onClick={() => edit(i, { keepDuplicate: true })}>Add anyway</button></div>
      return <div className="office-finding" key={i}>
        <small>{item.isMeeting ? 'Meeting' : 'Task'}{requiresCheck(item) || item.needsDate ? ' · Check this finding' : ''}</small>
        {Object.entries(labels).map(([key, label]) => <label key={key}>{label}
          <input type={{ name: 'text', hours: 'number', deadline: 'date' }[key]}
            min={key === 'hours' ? '.5' : undefined} max={key === 'hours' ? '24' : undefined} step={key === 'hours' ? '.5' : undefined}
            aria-invalid={!!errors[key]} value={item[key] ?? ''}
            onChange={event => edit(i, { [key]: event.target.value, ...(key === 'deadline' && { needsDate: !event.target.value }) })}/>
          {errors[key] && <span className="office-field-error">{errors[key]}</span>}</label>)}
        {requiresCheck(item) && <label><span>Confirm this finding</span>
          <input type="checkbox" checked={!!item.checked} onChange={event=>edit(i,{checked:event.target.checked})}/>
        </label>}
        {!item.isMeeting && <label>Required skill
          <select value={item.skill} onChange={event=>edit(i,{ skill:event.target.value })}>
            {Object.entries(skillLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select>
        </label>}
        <button className="office-action secondary" onClick={() => setItems(list => list.filter((_, index) => index !== i))}>Remove finding</button>
      </div>
    })}
    <div className="office-actions">
      <button className="office-action secondary" onClick={confirm ? () => setConfirm(false) : onClose}>{confirm ? 'Back to review' : 'Close'}</button>
      <button className="office-action" disabled={invalid} onClick={() => {
        if (!confirm) { setConfirm(true); return }
        update(current => approveFindings(current, me, [{ messageId, tasks: findingsFor(message,current,me.id), finalTasks: items }], todayISO() + 'T09:00:00+08:00'))
        onClose()
      }}>{confirm ? 'Confirm and save' : 'Continue to confirm'}</button>
    </div>
  </article>
}
