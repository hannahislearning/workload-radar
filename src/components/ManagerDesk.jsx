import { useState } from 'react'
import { CharacterAvatar } from './OfficeFloor.jsx'
import { TeamDigests } from './DailyReports.jsx'
import { WeeklyDepartmentReport } from './WeeklyReport.jsx'
import { departmentMetrics, reportTotals } from '../lib/departmentReports.js'
import { getDailyReport, notifyEmployee } from '../lib/dailyReports.js'
import { departmentMembers, departments, mayManage } from '../lib/departments.js'
import { cell, deadlineRisk, progressPercent, staleDays } from '../lib/store.js'
import { shortDate, workLabel } from '../lib/format.js'

const statuses = ['All', 'Not started', 'In progress', 'Overdue', 'Done']
const sourceLabel = { plan: 'Plan', whatsapp: 'WhatsApp', email: 'Email', slack: 'Slack', teams: 'Teams' }

function StatusBoard({ tasks, members }) {
  const [status, setStatus] = useState('All')
  const [owner, setOwner] = useState('all')
  const [query, setQuery] = useState('')
  const filtered = tasks.filter(task => (owner === 'all' || task.owner === owner) &&
    workLabel(task.name).toLowerCase().includes(query.trim().toLowerCase()))
  const visible = status === 'All' ? filtered : filtered.filter(task => task.statusLabel === status)
  return <section className="dashboard-panel dashboard-status" aria-label="Weekly task status">
    <h2>Task status</h2>
    <div className="status-table-toolbar">
    <div className="office-actions digest-filters" role="group" aria-label="Task status filters">{statuses.map(group =>
      <button type="button" key={group} className="office-action secondary" aria-pressed={status === group} onClick={() => setStatus(group)}>
        {group}{group === 'All' ? '' : ' ' + filtered.filter(task => task.statusLabel === group).length}
      </button>)}</div>
    <div className="dashboard-task-filters">
      <label>Assignee <select value={owner} onChange={event => setOwner(event.target.value)}><option value="all">Everyone</option>
        {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
      <label>Search <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Task name"/></label>
    </div></div>
    {visible.length ? <div className="dashboard-table-wrap" role="region" aria-label="Filtered tasks" tabIndex={0}><table className="dashboard-task-table">
      <thead><tr>{['Task', 'Owner', 'Due', 'Status', 'Progress', 'Source'].map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
      <tbody>{visible.map(task => {
        const progress = Math.round(progressPercent(task))
        return <tr key={task.id}>
        <th scope="row">{workLabel(task.name)}</th><td>{task.user?.name ?? 'Unassigned'}</td><td>{shortDate(task.deadline)}</td>
        <td><span className="report-status-pill" data-status={task.statusLabel}>{task.statusLabel}</span></td>
        <td><progress max={100} value={progress} aria-label={'Progress for ' + workLabel(task.name)} title={progress + '%'}>{progress}%</progress></td>
        <td>{sourceLabel[task.source] ?? (task.source || 'Plan')}</td>
      </tr>})}</tbody>
    </table></div> : <p>No tasks match.</p>}
  </section>
}

function Attention({ state, totals, date, mode, manager, update, onOpenTask, onReviewTransfer }) {
  const [notice, setNotice] = useState('')
  const late = [...totals.overdue].sort((a, b) => a.deadline.localeCompare(b.deadline))
  const overloadedToday = totals.overloaded.filter(item => item.day === date)
  const overloaded = [...overloadedToday, ...totals.overloaded.filter(item => item.day !== date)]
    .filter((item, index, entries) => entries.findIndex(value => value.user.id === item.user.id) === index)
    .filter(item => mayManage(manager, item.user))
  const buildOverload = item => ({
    id: 'load-' + item.user.id,
    title: item.user.name + ' is over capacity',
    reason: shortDate(item.day) + ' · ' + item.total + 'h committed of ' + item.limit + 'h',
    label: 'Review transfer',
    action: () => onReviewTransfer(item.user, item.day),
  })
  const completeLate = late.map(task => {
    const days = staleDays(state, task.owner, date)
    const stale = days > 3 && mayManage(manager, task.user)
    return { id: task.id, title: workLabel(task.name), reason: (task.user?.name ?? 'Unassigned') + ' · Due ' + shortDate(task.deadline) +
      (stale && Number.isFinite(days) ? ' · No progress for ' + days + ' days' : ' · Overdue'),
      label: stale ? 'Nudge' : 'Open task', action: () => {
        if (!stale) { onOpenTask(task); return }
        update(current => notifyEmployee(current, task.owner, date, 'task', 'Please update your progress on “' + workLabel(task.name) + '”.'))
        setNotice('Nudge sent to ' + task.user.name + '.')
      } }
  })
  const items = [...completeLate, ...overloaded.map(buildOverload), ...totals.risks.map(task => {
    const risk = deadlineRisk(state, task, date, mode)
    return { id: task.id, title: workLabel(task.name), reason: task.blocked ? 'Marked blocked' : risk.remaining + 'h left, ' + risk.free + 'h available before the deadline',
      label: 'Open task', action: () => onOpenTask(task) }
  })].slice(0, 5)
  return <section className="dashboard-panel"><h2>Needs attention</h2>
    {items.length ? <ul className="report-rows attention-rows">{items.map(item => <li key={item.id}>
      <div><strong>{item.title}</strong><p>{item.reason}</p></div><button className="office-action secondary" onClick={item.action}>{item.label}</button>
    </li>)}</ul> : <p>Nothing needs attention.</p>}
    <span role="status">{notice}</span>
  </section>
}

function DashboardMetrics({ people }) {
  return <div className="desk-metrics">
    <section className="dashboard-panel"><h3>Progress vs expected</h3><p className="desk-caption">Completed effort vs scheduled effort by this date.</p>
      {people.map(({ user, actualPct, expectedPct }) => <div key={user.id} className="desk-metric-row">
        <strong>{user.name}</strong><span>{actualPct}% actual · {expectedPct}% expected</span>
        <div className="progress-track" aria-hidden="true"><i style={{ width: Math.min(100, actualPct) + '%' }}/><b style={{ left: Math.min(100, expectedPct) + '%' }}/></div>
      </div>)}
    </section>
    <section className="dashboard-panel"><h3>Hidden workload</h3><p className="desk-caption">Share of weekly task hours from connected channels.</p>
      {people.map(({ user, hiddenPct }) => <div key={user.id} className="desk-metric-row hidden-workload-row">
        <strong>{user.name}</strong><span>{hiddenPct}%</span>
        <div className="progress-track" aria-hidden="true"><i style={{ width: Math.min(100, hiddenPct) + '%' }}/></div>
      </div>)}
    </section>
  </div>
}

export function DashboardTabs({ state, department, date, screen, onChange }) {
  const sent = departmentMembers(state, department.id).filter(member => getDailyReport(state, member.id, date)).length
  return <nav className="dashboard-nav manager-dashboard-nav" aria-label="Dashboard views">
    <button aria-pressed={screen === 'metrics'} onClick={() => onChange('metrics')}>Overview</button>
    <button aria-pressed={screen === 'daily'} onClick={() => onChange('daily')}>Daily digest {sent > 0 && <b aria-label={sent + ' submitted'}>{sent}</b>}</button>
    <button aria-pressed={screen === 'weekly'} onClick={() => onChange('weekly')}>Weekly summary</button>
  </nav>
}

export function ManagerDashboard({ state, update, user, department, monday, date, mode, screen, onOpenTask, onReviewTransfer }) {
  if (user.role !== 'manager' || state.currentUserId !== user.id || department.manager !== user.id) return null
  const metrics = departmentMetrics(state, department.id, monday, date, mode)
  const { people, members, tasks } = metrics
  const totals = reportTotals(state, metrics, date, mode)
  return <div className="manager-dashboard">
    {screen === 'metrics' && <>
      <div className="dashboard-insights report-kpis" aria-label="Workload insights">
        <div><b>{totals.due.length}</b><span>Due today</span></div>
        <div className="report-alert"><b>{totals.overdue.length}</b><span>Overdue</span></div>
        <div className="report-risk"><b>{totals.risks.length}</b><span>At risk</span></div>
        <div className="report-alert"><b>{totals.overloaded.length}</b><span>Overload days</span></div>
        <div><b>{totals.done.length}/{tasks.length}</b><span>Done this week</span></div>
      </div>
      <Attention state={state} totals={totals} date={date} mode={mode} manager={user} update={update}
        onOpenTask={onOpenTask} onReviewTransfer={onReviewTransfer}/>
      <StatusBoard tasks={tasks} members={members}/>
      <DashboardMetrics people={people}/>
    </>}
    {screen === 'daily' && <TeamDigests key={date} state={state} update={update} members={members} date={date}/>}
    {screen === 'weekly' && <WeeklyDepartmentReport key={[monday,date,mode].join('|')} state={state} update={update} user={user} department={department} monday={monday} date={date} mode={mode}/>}
  </div>
}
export function DepartmentMap({ state, date, mode, onSelect }) {
  return <div className="department-map" aria-label="All departments">
    {departments.map(department=>{
      const members = departmentMembers(state,department.id)
      const overloaded = members.filter(user=>cell(state,user.id,date,mode).key==='over').length
      return <button type="button" key={department.id} className="department-map-room" style={{ '--room-color':department.color }} onClick={()=>onSelect(department.id)}>
        <strong>{department.name}</strong><span className="department-mini-desks">{members.map(user=><span key={user.id}><i/><CharacterAvatar userId={user.id}/></span>)}</span>
        <small>{members.length} teammates · {overloaded ? overloaded+' over capacity' : 'Within capacity'}</small>
      </button>
    })}
    <div className="department-map-hall" aria-hidden="true"/>
  </div>
}
