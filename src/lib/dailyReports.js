import { addDays, allocatedHours, progressPercent, round1, taskRemaining, tasksFor, todayISO } from './store.js'
import { mayManage } from './departments.js'
import { taskStatus } from './departmentReports.js'
import { workLabel } from './format.js'

export const reportKey = (owner, date) => owner + '|' + date
export const getDailyReport = (state, owner, date) => state.dailyReports?.[reportKey(owner, date)]
export const nonnegative = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0
export const plannedHours = rows => round1(rows.reduce((sum, row) => sum + (row.include && row.name.trim() ? nonnegative(row.hours) : 0), 0))

export function draftDailyReport(state, owner, date) {
  const tasks = tasksFor(state, owner)
  const tomorrow = addDays(date, 1)
  const activity = new Map()
  for (const log of state.progressLogs) {
    if (log.userId !== owner || (log.date ?? log.at.slice(0, 10)) !== date) continue
    const task = state.tasks.find(item => item.id === log.taskId)
    if (!task && !log.taskName) continue
    const previous = activity.get(task.id)
    activity.set(task.id, {
      id: task.id,
      name: workLabel(log.taskName ?? task.name),
      seconds: (previous?.seconds ?? 0) + nonnegative(log.seconds),
      percent: previous?.at > log.at ? previous.percent : Math.round(log.percent),
      at: previous?.at > log.at ? previous.at : log.at,
    })
  }
  const rows = [...activity.values()]
  return {
    done: rows.filter(row => row.percent >= 100).map(({ id, name, seconds }) => ({ id, name, hours: round1(seconds / 3600) })),
    progress: rows.filter(row => row.percent < 100).map(({ id, name, percent }) => ({ id, name, percent })),
    hours: round1(rows.reduce((sum, row) => sum + row.seconds, 0) / 3600),
    blockers: tasks.filter(task => task.blocked && taskRemaining(task) > 0).map(task => workLabel(task.name)).join('\n'),
    tomorrow: tasks.flatMap(task => {
      const allocated = allocatedHours(state, task, tomorrow)
      const hours = allocated || (task.deadline <= tomorrow ? taskRemaining(task) : 0)
      return hours > 0 ? [{ id: task.id, name: workLabel(task.name), hours: round1(hours), include: true }] : []
    }),
  }
}

export function dailyTaskProgress(state, owner, date) {
  const activeId = state.officeTimers?.[owner]?.date === date ? state.officeTimers[owner].taskId : null
  return tasksFor(state, owner).filter(task => {
    if (task.id === activeId || task.deadline === date) return true
    if (taskRemaining(task)) return task.deadline < date || allocatedHours(state, task, date) > 0
    return allocatedHours(state, { ...task, status: 'approved', progress: 0 }, date) > 0
  }).map(task => ({
    id: task.id,
    name: workLabel(task.name),
    status: taskStatus(state, task, date),
    percent: Math.round(progressPercent(task)),
  }))
}

export function submittedDigest(state, report) {
  if (report.digest) return report.digest
  const baseline = draftDailyReport(state, report.owner, report.date)
  const saved = report.sections?.find(([heading]) => heading === 'Progress and completed work')?.[1] ?? ''
  const rows = saved.split('; ').flatMap((entry, index) => {
    const match = entry.match(/^(.*) · (\d+)%$/)
    return match ? [{ id: 'saved-' + index, name: match[1], percent: Number(match[2]) }] : []
  })
  if (!rows.length) return { ...baseline, blockers: '' }
  return {
    ...baseline,
    done: rows.filter(row => row.percent >= 100).map(({ id, name }) =>
      ({ id, name, hours: baseline.done.find(row => row.name === name)?.hours ?? 0 })),
    progress: rows.filter(row => row.percent < 100),
    blockers: '',
  }
}

const rowKeys = ['done', 'progress', 'tomorrow']

function refreshDraft(saved, baseline, current) {
  const result = { ...current }
  for (const key of ['hours', 'blockers']) {
    if (saved[key] !== baseline[key]) result[key] = saved[key]
  }
  for (const key of rowKeys) {
    const original = new Map(baseline[key].map(row => [row.id, row]))
    const edited = new Map(saved[key].map(row => [row.id, row]))
    result[key] = current[key].flatMap(row => {
      if (!original.has(row.id)) return [row]
      if (!edited.has(row.id)) return []
      const previous = original.get(row.id)
      const draft = edited.get(row.id)
      const values = Object.entries(draft).filter(([field, value]) => value !== previous[field])
      return [{ ...row, ...Object.fromEntries(values) }]
    })
    result[key].push(...saved[key].filter(row => !original.has(row.id)))
  }
  return result
}

export function getDailyDraft(state, owner, date) {
  const key = reportKey(owner, date)
  const generated = draftDailyReport(state, owner, date)
  const saved = state.dailyDrafts?.[key]
  const baseline = state.dailyDraftBaselines?.[key]
  if (saved && baseline) return refreshDraft(saved, baseline, generated)
  const olderDraft = saved ?? getDailyReport(state, owner, date)?.digest
  if (!olderDraft) return generated
  return {
    ...olderDraft,
    hours: olderDraft.hours || generated.hours,
    done: olderDraft.done.map(row => ({
      ...row, hours: row.hours || generated.done.find(task => task.id === row.id)?.hours || 0,
    })),
    tomorrow: [...olderDraft.tomorrow, ...generated.tomorrow.filter(row => !olderDraft.tomorrow.some(task => task.id === row.id))],
  }
}

export function canWriteDigest(state, owner, date) {
  return state.currentUserId === owner && date === todayISO() && state.users.some(user => user.id === owner && user.role === 'member')
}

export function saveDailyDraft(state, owner, date, change) {
  if (!canWriteDigest(state, owner, date)) return state
  const key = reportKey(owner, date)
  return {
    ...state,
    dailyDrafts: { ...state.dailyDrafts, [key]: change(getDailyDraft(state, owner, date)) },
    dailyDraftBaselines: { ...state.dailyDraftBaselines, [key]: draftDailyReport(state, owner, date) },
  }
}

export function submitDailyReport(state, owner, date, at = Date.now()) {
  if (!canWriteDigest(state, owner, date)) return state
  const key = reportKey(owner, date)
  const draft = getDailyDraft(state, owner, date)
  const named = rows => rows.filter(row => row.name.trim()).map(row => ({ ...row, name: row.name.trim() }))
  const digest = {
    done: named(draft.done).map(row => ({ ...row, hours: nonnegative(row.hours) })),
    progress: named(draft.progress).map(row => ({ ...row, percent: Math.min(100, nonnegative(row.percent)) })),
    hours: nonnegative(draft.hours),
    blockers: draft.blockers.trim(),
    tomorrow: named(draft.tomorrow).map(row => ({ ...row, hours: nonnegative(row.hours) })),
  }
  const time = new Date(at).toISOString()
  const submittedAt = state.dailyReports?.[key]?.submittedAt ?? time
  return {
    ...state,
    dailyDrafts: { ...state.dailyDrafts, [key]: digest },
    dailyDraftBaselines: { ...state.dailyDraftBaselines, [key]: draftDailyReport(state, owner, date) },
    dailyReports: { ...state.dailyReports, [key]: { owner, date, digest, submittedAt, updatedAt: time } },
  }
}

export function notifyEmployee(state, owner, date, kind, message, at = Date.now()) {
  const actor = state.users.find(user => user.id === state.currentUserId)
  const employee = state.users.find(user => user.id === owner)
  if (!mayManage(actor, employee) || !message.trim()) return state
  if (kind === 'reply' && !getDailyReport(state, owner, date)?.digest?.blockers) return state
  if (kind === 'nudge' && state.workNotices?.some(item => item.owner === owner && item.kind === kind && at - item.at < 3600000)) return state
  return { ...state, workNotices: [...(state.workNotices ?? []), {
    id: crypto.randomUUID(), owner, author: actor.name, date, kind, message: message.trim(), at,
  }] }
}

export const employeeNotices = (state, owner) => (state.workNotices ?? []).filter(item => item.owner === owner && !item.read)
