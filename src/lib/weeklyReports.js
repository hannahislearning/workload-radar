import { departmentMetrics, reportTotals, weeklyBrief, weeklyDigest } from './departmentReports.js'
import { departmentMembers } from './departments.js'
import { deadlineRisk, round1 } from './store.js'
import { shortDate, workLabel } from './format.js'
import { nonnegative } from './dailyReports.js'

const percent = (value, total) => nonnegative(total) ? Math.round(nonnegative(value) / nonnegative(total) * 100) : 0
const weekKey = (department, monday) => department + '|' + monday
const draftKey = (department, monday, date, mode) => [department, monday, date, mode].join('|')

export function draftWeeklyReport(state, user, department, monday, date, mode) {
  const metrics = departmentMetrics(state, department.id, monday, date, mode)
  const { days, tasks, people } = metrics
  const { overdue, risks, done, overloaded } = reportTotals(state, metrics, date, mode)
  const total = field => people.reduce((sum, person) => sum + person[field], 0)
  const actual = percent(total('actual'), total('planned'))
  const expected = percent(total('expected'), total('planned'))
  const describeRisk = task => {
    const risk = deadlineRisk(state, task, date, mode)
    if (task.blocked) return 'Blocked'
    if (task.statusLabel === 'Overdue') return 'Overdue since ' + shortDate(task.deadline)
    return risk.remaining + 'h left, ' + risk.free + 'h available before the deadline'
  }
  const sections = Object.fromEntries(weeklyDigest(state, department.id, monday, date, mode))
  const actions = sections['Recommended actions'].match(/[^.]+[.]?/g) ?? []
  return {
    period: shortDate(days[0]) + '–' + shortDate(days[4]), department: department.name, preparedBy: user.name, recipient: 'Department head',
    done: done.length, total: tasks.length, overdue: overdue.length, atRisk: risks.length, overload: overloaded.length,
    status: actual < expected ? 'Behind' : actual > expected ? 'Ahead' : 'On track', actual, expected, comment: sections.Progress,
    workload: people.map(({ user, loads, spare }) => ({ id: user.id, name: user.name, committed: round1(loads.reduce((sum, load) => sum + load.total, 0)), spare })),
    hidden: percent(total('hidden'), total('remaining')), hiddenNote: 'Share of weekly task hours from connected channels.',
    risks: [...overdue, ...risks].map(task => ({ id: task.id, task: workLabel(task.name), owner: task.user?.name ?? 'Unassigned', issue: describeRisk(task) })),
    highlights: done.map(task => workLabel(task.name)).join('; '),
    actions: actions.map((message, index) => ({ id: 'action-' + index, message: message.trim(), include: true })),
    extra: [['Delegation and changes', sections['Delegation and changes']], ['Next week', sections['Next week']], ['Data notes', sections['Data notes']]],
  }
}

export function weeklyFormText(form) {
  return [
    'Report details\n' + [form.period, form.department, 'Prepared by ' + form.preparedBy, 'To ' + form.recipient].join(' · '),
    'Headline\n' + nonnegative(form.done) + ' of ' + nonnegative(form.total) + ' tasks done (' + percent(form.done, form.total) + '%). ' +
      nonnegative(form.overdue) + ' overdue, ' + nonnegative(form.atRisk) + ' at risk, ' + nonnegative(form.overload) + ' over-capacity person-days.',
    'Progress\n' + form.status + ' · ' + nonnegative(form.actual) + '% complete · ' + nonnegative(form.expected) + '% expected. ' + form.comment,
    'Workload\n' + (form.workload.map(row => row.name + ': ' + nonnegative(row.committed) + 'h committed · ' + nonnegative(row.spare) + 'h spare').join('\n') || 'No employees.'),
    'Hidden workload\n' + nonnegative(form.hidden) + '% · ' + form.hiddenNote,
    'Risks and blockers\n' + (form.risks.filter(row => row.task.trim() || row.issue.trim()).map(row => [row.task, row.owner, row.issue].filter(Boolean).join(' · ')).join('\n') || 'None reported.'),
    'Highlights\n' + (form.highlights.trim() || 'None reported.'),
    'Recommended actions\n' + (form.actions.filter(row => row.include && row.message.trim()).map(row => '• ' + row.message.trim()).join('\n') || 'None selected.'),
    ...form.extra.map(([title, content]) => title + '\n' + content),
  ].join('\n\n')
}

export const weeklyCompletion = form => percent(form.done, form.total)
export const getWeeklyDraft = (state, department, monday, date, mode) => state.weeklyDrafts?.[draftKey(department, monday, date, mode)]
export const sentWeeklyReport = (state, department, monday, recipient = 'Department head') =>
  state.weeklyDeliveries?.[weekKey(department, monday) + '|' + recipient] ??
  (recipient === 'Department head' ? state.departmentReports?.[weekKey(department, monday)] : undefined)

function canWriteWeek(state, department) {
  return state.currentUserId === department.manager && state.users.some(user => user.id === department.manager && user.role === 'manager')
}

export function changeWeeklyDraft(state, user, department, monday, date, mode, change) {
  if (!canWriteWeek(state, department)) return state
  const key = draftKey(department.id, monday, date, mode)
  const drafts = { ...state.weeklyDrafts }
  if (change) drafts[key] = change(drafts[key] ?? draftWeeklyReport(state, user, department, monday, date, mode))
  else delete drafts[key]
  return { ...state, weeklyDrafts: drafts }
}

export function weeklyRecipients(state, department, recipient) {
  if (recipient === 'Team only') return departmentMembers(state, department.id)
  const role = recipient === 'Director' ? 'director' : 'head'
  return state.users.filter(user => user.role === role)
}

export function sendWeeklyForm(state, user, department, monday, date, mode) {
  if (!canWriteWeek(state, department)) return state
  const form = getWeeklyDraft(state, department.id, monday, date, mode) ?? draftWeeklyReport(state, user, department, monday, date, mode)
  const viewers = weeklyRecipients(state, department, form.recipient)
  if (!viewers.length) return state
  const text = weeklyFormText(form)
  if (sentWeeklyReport(state, department.id, monday, form.recipient)?.text === text) return state
  const key = weekKey(department.id, monday)
  const report = { id: crypto.randomUUID(), text, brief: weeklyBrief(text), department: department.id, monday, sender: user.id,
    recipient: form.recipient, viewers: viewers.map(viewer => viewer.id), sentAt: new Date().toISOString() }
  return { ...state, weeklyDeliveries: { ...state.weeklyDeliveries, [key + '|' + form.recipient]: report },
    ...(form.recipient === 'Department head' ? { departmentReports: { ...state.departmentReports, [key]: report } } : {}) }
}

export function weeklyReportsFor(state, owner) {
  return Object.values(state.weeklyDeliveries ?? {}).filter(report => report.viewers.includes(owner) && !state.readWeeklyReports?.[owner + '|' + report.id])
}
