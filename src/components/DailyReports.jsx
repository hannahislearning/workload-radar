import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { canWriteDigest, dailyTaskProgress, draftDailyReport, getDailyDraft, getDailyReport, notifyEmployee, plannedHours, saveDailyDraft, submittedDigest, submitDailyReport } from '../lib/dailyReports.js'
import { shortDate } from '../lib/format.js'

const timeLabel = time => new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function LoadText({ hours, limit, employee = false }) {
  return <p className={[employee ? 'desk-caption' : 'digest-period', hours > limit ? 'report-warning' : ''].filter(Boolean).join(' ')}>
    {employee ? 'Planned load: ' + hours + 'h of ' + limit + 'h' : 'Tomorrow · Est. ' + hours + 'h'}
    {hours > limit && ' · Above the ' + limit + 'h limit'}
  </p>
}

function DigestContent({ digest, limit, detail }) {
  const tomorrow = digest.tomorrow.filter(row => row.include)
  return <section className="report-columns digest-readout" aria-label="Daily digest details">
    <section className="report-subpanel" aria-label="Today’s progress">
      <p className="digest-period">Today · {digest.hours}h logged</p>
      {digest.done.length === 0 && digest.progress.length === 0 && <p>Nothing started yet.</p>}
      <ul className="report-rows">
        {digest.done.map(row => <li key={row.id}><span><span className="report-status-pill" data-status="Done">Done</span> {row.name}</span><span>{row.hours}h</span></li>)}
        {digest.progress.map(row => <li key={row.id}><span><span className="report-status-pill" data-status="In progress">In progress</span> {row.name}</span><span>{row.percent}%</span></li>)}
      </ul>
    </section>
    <section className="report-subpanel" aria-label="Tomorrow’s plan">
      <LoadText hours={plannedHours(tomorrow)} limit={limit}/>
      {tomorrow.length === 0 && <p>Nothing planned yet.</p>}
      <ul className="report-rows">
        {tomorrow.map(row => <li key={row.id}><span>{row.name}</span><span>{row.hours}h est.</span></li>)}
      </ul>
    </section>
    {detail && <section className="report-subpanel digest-blockers"><h4>Blockers</h4><p className="report-preserve">{digest.blockers || 'No blockers reported.'}</p></section>}
  </section>
}

export function EmployeeDigestForm({ state, update, user, date }) {
  const sent = getDailyReport(state, user.id, date)
  const limit = user.dailyLimit ?? 8
  if (!canWriteDigest(state, user.id, date)) return <section className="dashboard-panel employee-digest">
    <h2>Daily digest · {shortDate(date)}</h2>
    {sent ? <DigestContent digest={submittedDigest(state, sent)} limit={limit} detail/> : <p>No digest was submitted for this date. Select the demo’s current day to write a digest.</p>}
  </section>
  const draft = getDailyDraft(state, user.id, date)
  const save = change => update(current => saveDailyDraft(current, user.id, date, change))
  const field = (key, value) => save(current => ({ ...current, [key]: value }))
  const editRow = (key, id, values) => save(current => ({ ...current, [key]: current[key].map(row => row.id === id ? { ...row, ...values } : row) }))
  return <form className="dashboard-panel report-stack employee-digest digest-editor" aria-label="Daily digest submission" onSubmit={event => {
    event.preventDefault()
    update(current => submitDailyReport(current, user.id, date))
  }}>
    <header className="report-heading"><h2>{user.name}’s digest</h2><span className="report-status-pill" data-status="Done">Auto-drafted</span></header>
    <fieldset className="report-fields digest-editor-section">
      <legend>1. Today’s progress</legend>
      {draft.done.length === 0 && draft.progress.length === 0 && <p>No tasks started today.</p>}
      {draft.done.map(row => <div className="digest-progress-row" key={row.id}>
        <span className="report-status-pill" data-status="Done">Done</span>
        <input aria-label="Completed task" value={row.name} onChange={event => editRow('done', row.id, { name: event.target.value })}/>
        <input aria-label="Hours logged" type="number" min="0" step="0.1" value={row.hours} onChange={event => editRow('done', row.id, { hours: event.target.value })}/>
        <span aria-hidden="true">h</span>
      </div>)}
      {draft.progress.map(row => <div className="digest-progress-row" key={row.id}>
        <span className="report-status-pill" data-status="In progress">In progress</span>
        <input aria-label="Task in progress" value={row.name} onChange={event => editRow('progress', row.id, { name: event.target.value })}/>
        <input aria-label="Complete (%)" type="number" min="0" max="100" step="1" value={row.percent} onChange={event => editRow('progress', row.id, { percent: event.target.value })}/>
        <span aria-hidden="true">%</span>
      </div>)}
      <label className="report-short-field">Hours worked today<input type="number" min="0" step="0.1" value={draft.hours} onChange={event => field('hours', event.target.value)}/></label>
    </fieldset>
    <fieldset className="report-fields digest-editor-section">
      <legend>2. Blockers or help needed</legend>
      <textarea aria-label="What’s blocking you?" rows={2} value={draft.blockers} onChange={event => field('blockers', event.target.value)}/>
    </fieldset>
    <fieldset className="report-fields digest-editor-section">
      <legend>3. Tomorrow’s plan</legend>
      {draft.tomorrow.length === 0 && <p>Nothing planned yet.</p>}
      {draft.tomorrow.map(row => <div className="digest-progress-row" key={row.id}>
        <input type="checkbox" checked={row.include} aria-label={'Include ' + (row.name || 'new task')} onChange={event => editRow('tomorrow', row.id, { include: event.target.checked })}/>
        <input aria-label="Task name" value={row.name} onChange={event => editRow('tomorrow', row.id, { name: event.target.value })}/>
        <input aria-label="Est. hours" type="number" min="0" step="0.1" value={row.hours} onChange={event => editRow('tomorrow', row.id, { hours: event.target.value })}/>
        <span aria-hidden="true">h</span>
      </div>)}
      <div className="digest-plan-actions">
        <button type="button" className="office-action secondary" onClick={() => {
          const row = { id: crypto.randomUUID(), name: '', hours: '', include: true }
          save(current => ({ ...current, tomorrow: [...current.tomorrow, row] }))
        }}>+ Add task</button>
        <LoadText hours={plannedHours(draft.tomorrow)} limit={limit} employee/>
      </div>
    </fieldset>
    <div className="office-actions"><button className="office-action" type="submit">{sent ? 'Update digest' : 'Submit digest'}</button>
      <span role="status">{sent?.updatedAt ? 'Submitted at ' + timeLabel(sent.updatedAt) : sent ? 'Submitted' : ''}</span>
    </div>
  </form>
}

function ReplyDialog({ name, onClose, onSend }) {
  const dialog = useRef(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return createPortal(<dialog className="network-drawer report-reply-dialog" aria-label={'Reply to ' + name} ref={dialog} onCancel={event => { event.preventDefault(); onClose() }}>
    <form className="report-fields" onSubmit={event => {
      event.preventDefault()
      const message = new FormData(event.currentTarget).get('reply').trim()
      if (message) onSend(message)
    }}>
      <h3>Reply to {name}</h3>
      <label>Message<textarea name="reply" required maxLength={500} rows={4}/></label>
      <div className="office-actions"><button className="office-action" type="submit">Send reply</button><button className="office-action secondary" type="button" onClick={onClose}>Cancel</button></div>
    </form>
  </dialog>, document.body)
}

export function TeamDigests({ state, members, date, update }) {
  const [selected, setSelected] = useState(null)
  const [reply, setReply] = useState(null)
  const [notice, setNotice] = useState('')
  const records = members.map(user => {
    const report = getDailyReport(state, user.id, date)
    const digest = report ? submittedDigest(state, report) : null
    const schedule = report ? [] : dailyTaskProgress(state, user.id, date)
    return { user, report, digest, schedule }
  })
  const shown = selected ? records.filter(({ user }) => user.id === selected) : records
  const submitted = records.filter(({ report }) => report)
  const blockers = submitted.filter(({ report }) => report.digest?.blockers)
  const completed = records.reduce((sum, { user, digest }) => sum + (digest ?? draftDailyReport(state, user.id, date)).done.length, 0)
  const inProgress = records.reduce((sum, { digest, schedule }) =>
    sum + (digest?.progress.length ?? schedule.filter(task => task.status === 'In progress').length), 0)
  const nudge = user => {
    if (state.workNotices?.some(item => item.owner === user.id && item.kind === 'nudge' && Date.now() - item.at < 3600000)) {
      setNotice(user.name + ' was already nudged in the past hour.')
      return
    }
    update(current => notifyEmployee(current, user.id, date, 'nudge', 'Please submit your daily digest for ' + shortDate(date) + '.'))
    setNotice('Nudge sent to ' + user.name + '.')
  }
  return <div className="report-stack" aria-label="Read-only daily digests">
    <section className="dashboard-panel"><h3>Daily digest</h3><p className="desk-caption">{shortDate(date)} · Drafted from task activity and submitted by each employee.</p>
      <strong>Filter by employee</strong>
      <div className="office-actions digest-filters" role="group" aria-label="Filter by employee">
        <button className="office-action secondary" aria-pressed={!selected} onClick={() => setSelected(null)}>All employees</button>
        {records.map(({ user, report }) => <button className="office-action secondary" key={user.id} aria-pressed={selected === user.id} onClick={() => setSelected(user.id)}>{user.name} · {report ? 'Submitted' : 'Not submitted'}</button>)}
      </div>
    </section>
    {!selected && <div className="dashboard-insights report-kpis" aria-label="Digest totals">
      <div><b>{submitted.length}/{members.length}</b> Digests submitted</div><div><b>{completed}</b> Tasks completed today</div>
      <div><b>{inProgress}</b> In progress</div><div><b>{blockers.length}</b> Blockers</div>
    </div>}
    {!shown.length && <p className="dashboard-panel">No employees to display.</p>}
    {shown.map(({ user, report, digest, schedule }) => <article className="dashboard-panel report-stack digest-person-card" key={user.id}>
      <header className="report-heading"><div className="report-employee"><h3>{user.name}</h3>
        <span className="report-status-pill" data-status={report ? 'Done' : 'Not submitted'}>{report ? 'Submitted' : 'Not submitted'}</span></div>
        {report && !selected ? <button className="office-action secondary" onClick={() => setSelected(user.id)}>View full digest</button>
          : !report && <button className="office-action secondary" onClick={() => nudge(user)}>Nudge</button>}
      </header>
      {report ? <>
        {selected && report.updatedAt && <p>Submitted at {timeLabel(report.updatedAt)}</p>}
        <DigestContent digest={digest} limit={user.dailyLimit ?? 8} detail={Boolean(selected)}/>
        {selected && report.digest?.blockers && <button className="office-action secondary" onClick={() => setReply(user)}>Reply to blocker</button>}
      </> : <section className="report-subpanel digest-schedule" aria-label={user.name + '’s tasks for ' + shortDate(date)}>
        <p className="digest-period">Scheduled work · {shortDate(date)}</p>
        {schedule.length ? <ul className="report-rows">{schedule.map(task => <li key={task.id}>
          <span><span className="report-status-pill" data-status={task.status}>{task.status}</span> {task.name}</span>
          <span>{task.percent}%</span>
        </li>)}</ul> : <p>No tasks scheduled for this day.</p>}
      </section>}
    </article>)}
    {!selected && <section className="dashboard-panel"><h3>Blockers and requests</h3>
      {blockers.length === 0 ? <p>No blockers reported.</p> : <ul className="report-rows">{blockers.map(({ user, report }) =>
        <li key={user.id}><span className="report-preserve"><strong>{user.name}</strong> · {report.digest.blockers}</span>
          <button className="office-action secondary" onClick={() => setReply(user)}>Reply</button></li>)}</ul>}
    </section>}
    <span role="status">{notice}</span>
    {reply && <ReplyDialog name={reply.name} onClose={() => setReply(null)} onSend={message => {
      update(current => notifyEmployee(current, reply.id, date, 'reply', message))
      setNotice('Reply sent to ' + reply.name + '.')
      setReply(null)
    }}/>}
  </div>
}
