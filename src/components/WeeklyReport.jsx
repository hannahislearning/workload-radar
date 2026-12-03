import { useState } from 'react'
import { changeWeeklyDraft, draftWeeklyReport, getWeeklyDraft, sendWeeklyForm, sentWeeklyReport, weeklyCompletion, weeklyFormText, weeklyRecipients } from '../lib/weeklyReports.js'
import { weeklyBrief } from '../lib/departmentReports.js'
import { downloadReport } from '../lib/reportPdf.js'
import { shortDate } from '../lib/format.js'

function ReportExports({ title, text }) {
  const [status, setStatus] = useState('')
  return <>
    <button type="button" className="office-action secondary" onClick={() => downloadReport(title, text)}>Download PDF</button>
    <button type="button" className="office-action secondary" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setStatus('Report copied.') }
      catch { setStatus('Could not copy the report.') }
    }}>Copy report</button>
    <span role="status">{status}</span>
  </>
}

export function WeeklyDepartmentReport({ state, update, user, department, monday, date, mode }) {
  const [preview, setPreview] = useState(false)
  if (user.role === 'head') {
    const sent = sentWeeklyReport(state, department.id, monday)
    if (!sent) return <p>No weekly summary has been forwarded for {department.name} in the week of {shortDate(monday)}.</p>
    return <section className="weekly-department-report">
      <h3>Weekly summary</h3><p className="weekly-headline">{sent.brief ?? weeklyBrief(sent.text)}</p>
      <details><summary>Read full report</summary><pre>{sent.text}</pre></details>
      <div className="office-actions"><ReportExports key={sent.text} title={department.name + ' · ' + shortDate(monday)} text={sent.text}/></div>
    </section>
  }
  if (user.role !== 'manager' || user.id !== department.manager || state.currentUserId !== user.id) return null
  const form = getWeeklyDraft(state, department.id, monday, date, mode) ?? draftWeeklyReport(state, user, department, monday, date, mode)
  const text = weeklyFormText(form)
  const sent = sentWeeklyReport(state, department.id, monday, form.recipient)?.text === text
  const canSend = weeklyRecipients(state, department, form.recipient).length > 0
  const edit = change => update(current => changeWeeklyDraft(current, user, department, monday, date, mode, change))
  const set = (key, value) => edit(current => ({ ...current, [key]: value }))
  const setRow = (key, id, values) => edit(current => ({ ...current, [key]: current[key].map(row => row.id === id ? { ...row, ...values } : row) }))
  const addRow = (key, values) => {
    const row = { id: crypto.randomUUID(), ...values }
    edit(current => ({ ...current, [key]: [...current[key], row] }))
  }
  const field = (key, label, options = {}, compact = false) => <label key={key}><span className={compact ? 'report-field-label' : undefined}>{label}</span><input value={form[key]} {...options}
    onChange={event => set(key, event.target.value)}/></label>
  const number = (key, label, max, compact) => field(key, label, { type: 'number', min: 0, max, step: 1, required: true }, compact)
  const rowField = (key, row, fieldName, label, options = {}) => <label className="report-inline-field"><span className="report-field-label">{label}</span><input value={row[fieldName]} {...options}
    onChange={event => setRow(key, row.id, { [fieldName]: event.target.value })}/></label>
  const choice = (key, label, options) => <label>{label}<select value={form[key]} onChange={event => set(key, event.target.value)}>
    {options.map(option => <option key={option}>{option}</option>)}
  </select></label>
  const notes = (key, label, compact = false) => <label><span className={compact ? 'report-field-label' : undefined}>{label}</span><textarea rows={2} value={form[key]} onChange={event => set(key, event.target.value)}/></label>
  const send = () => update(current => sendWeeklyForm(current, user, department, monday, date, mode))
  if (preview) return <section className="report-stack weekly-department-report">
    <header className="dashboard-panel report-heading"><h3>Report preview</h3><button className="office-action secondary" onClick={() => setPreview(false)}>Back to edit</button></header>
    <section className="dashboard-panel"><pre>{text}</pre></section>
    <div className="office-actions"><ReportExports key={text} title={form.department + ' · ' + form.period} text={text}/>
      <button className="office-action" onClick={send} disabled={!canSend || sent}>Send to {form.recipient}</button>
      {sent && <span role="status">Sent</span>}{!canSend && <span>No {form.recipient.toLowerCase()} is configured in this demo.</span>}
    </div>
  </section>
  return <form className="report-stack weekly-department-report" aria-label="Weekly summary form" onSubmit={event => { event.preventDefault(); setPreview(true) }}>
    <header className="dashboard-panel report-heading"><div><h3>Weekly summary</h3><p>Filled in from this week’s data. Review before forwarding.</p></div>
      <div className="office-actions"><span className="report-status-pill" data-status="Done">Auto-filled</span><button className="office-action secondary" type="button" onClick={() => edit(null)}>Reset to auto</button></div>
    </header>
    <fieldset className="dashboard-panel report-fields"><legend>Report details</legend>
      <div className="report-field-grid weekly-details-grid">{field('period', 'Period', { required: true })}{field('department', 'Department', { required: true })}
        {field('preparedBy', 'Prepared by', { required: true })}{choice('recipient', 'Send to', ['Department head', 'Director', 'Team only'])}</div>
    </fieldset>
    <fieldset className="dashboard-panel report-fields"><legend>Headline</legend>
      <div className="report-field-grid weekly-headline-grid">{number('done', 'Tasks done')}{number('total', 'Total tasks')}{number('overdue', 'Overdue')}
        {number('atRisk', 'At risk')}{number('overload', 'Over-capacity person-days')}</div>
      <p role="status">{weeklyCompletion(form)}% complete</p>
    </fieldset>
    <fieldset className="dashboard-panel report-fields"><legend>Progress</legend>
      <div className="report-field-grid weekly-progress-grid">{choice('status', 'Status', ['Behind', 'On track', 'Ahead'])}{number('actual', 'Complete (%)', 100)}
        {number('expected', 'Expected (%)', 100)}</div>{notes('comment', 'Comment')}
    </fieldset>
    <fieldset className="dashboard-panel report-fields"><legend>Workload</legend>
      {form.workload.length === 0 && <p>No employees this week.</p>}
      {form.workload.map(row => <div className="weekly-workload-row" key={row.id}><span>{row.name}</span>
        {rowField('workload', row, 'committed', 'Hours committed', { type: 'number', min: 0, step: '0.1', 'aria-label': row.name + ' hours committed' })}
        <span aria-hidden="true">h committed</span>
        {rowField('workload', row, 'spare', 'Hours spare', { type: 'number', min: 0, step: '0.1', 'aria-label': row.name + ' hours spare' })}
        <span aria-hidden="true">h spare</span></div>)}
    </fieldset>
    <fieldset className="dashboard-panel report-fields"><legend>Hidden workload</legend>
      <div className="weekly-hidden-row">{number('hidden', 'Percentage', 100, true)}<span aria-hidden="true">%</span>{field('hiddenNote', 'Short note', {}, true)}</div>
    </fieldset>
    <fieldset className="dashboard-panel report-fields"><legend>Risks and blockers</legend>
      {form.risks.length === 0 && <p>No risks or blockers.</p>}
      {form.risks.map(row => <div className="report-form-row report-risk-row" key={row.id}>
        {rowField('risks', row, 'task', 'Task')}{rowField('risks', row, 'owner', 'Owner')}{rowField('risks', row, 'issue', 'Issue')}
        <button className="office-action secondary" type="button" aria-label="Remove risk" onClick={() => edit(current => ({ ...current, risks: current.risks.filter(item => item.id !== row.id) }))}>×</button>
      </div>)}
      <button className="office-action secondary" type="button" onClick={() => addRow('risks', { task: '', owner: '', issue: '' })}>+ Add risk</button>
    </fieldset>
    <fieldset className="dashboard-panel report-fields"><legend>Highlights</legend>{notes('highlights', 'Highlights for this week', true)}</fieldset>
    <fieldset className="dashboard-panel report-fields"><legend>Suggested actions for next week</legend>
      <p>Tick the actions to include.</p>
      {form.actions.map(row => <div className="report-form-row report-action-row" key={row.id}>
        <input type="checkbox" checked={row.include} aria-label={'Include ' + (row.message || 'new action')} onChange={event => setRow('actions', row.id, { include: event.target.checked })}/>
        {rowField('actions', row, 'message', 'Suggested action')}
      </div>)}
      <button className="office-action secondary" type="button" onClick={() => addRow('actions', { include: true, message: '' })}>+ Add action</button>
    </fieldset>
    <div className="dashboard-panel office-actions report-footer"><button className="office-action" type="submit">Preview report</button>
      <ReportExports key={text} title={form.department + ' · ' + form.period} text={text}/>
      <button type="button" className="office-action secondary" disabled={sent || !canSend} onClick={event => {
        if (event.currentTarget.form.reportValidity()) send()
      }}>Send to {form.recipient}</button>
      {sent && <span role="status">Sent</span>}{!canSend && <span>No {form.recipient.toLowerCase()} is configured in this demo.</span>}
    </div>
  </form>
}
