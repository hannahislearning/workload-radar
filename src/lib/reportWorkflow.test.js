import { describe, expect, it } from 'vitest'
import { departments } from './departments.js'
import { addDays, startOfWeek, todayISO } from './store.js'
import { initialOfficeDemo, logProgress, recordTimer, withOfficeRules } from './officeFlow.js'
import { dailyTaskProgress, draftDailyReport, employeeNotices, getDailyDraft, getDailyReport, notifyEmployee, plannedHours, saveDailyDraft, submittedDigest, submitDailyReport } from './dailyReports.js'
import { changeWeeklyDraft, draftWeeklyReport, getWeeklyDraft, sendWeeklyForm, sentWeeklyReport, weeklyFormText, weeklyReportsFor } from './weeklyReports.js'

const date = todayISO()
const monday = startOfWeek(date)
const at = Date.parse(date + 'T09:00:00Z')
const as = (state, id) => ({ ...state, currentUserId: id })
const department = departments.find(item => item.id === 'it')

describe('dashboard reports', () => {
  it('shows live scheduled progress before submission without using the employee’s private draft', () => {
    const owner = 'meiling', taskId = 'office-launch-copy'
    let state = as(initialOfficeDemo(), owner)
    state = saveDailyDraft(state, owner, date, draft => ({ ...draft, blockers: 'Private note' }))
    expect(dailyTaskProgress(state, owner, date)).toContainEqual(expect.objectContaining({ id: taskId, status: 'Not started', percent: 0 }))
    expect(dailyTaskProgress(state, owner, date).some(task => task.id === 'digest-demo-audit')).toBe(false)
    state = logProgress(state, owner, taskId, 40, at, date)
    expect(dailyTaskProgress(state, owner, date)).toContainEqual(expect.objectContaining({ id: taskId, status: 'In progress', percent: 40 }))
    state = logProgress(state, owner, taskId, 100, at + 1000, date)
    expect(dailyTaskProgress(state, owner, date)).toContainEqual(expect.objectContaining({ id: taskId, status: 'Done', percent: 100 }))
    expect(JSON.stringify(dailyTaskProgress(state, owner, date))).not.toContain('Private note')
    expect(getDailyReport(state, owner, date)).toBeUndefined()
  })

  it('credits the estimate once when a demo employee starts and finishes a task', () => {
    const owner = 'meiling', taskId = 'office-launch-copy'
    const seed = as(initialOfficeDemo(), owner)
    let state = logProgress(seed, owner, taskId, 25, at, date, 1800)
    state = recordTimer(state, owner, taskId, at + 1000, false, date)
    state = recordTimer(state, owner, taskId, at + 2000, true, date)
    expect(draftDailyReport(state, owner, date)).toMatchObject({
      hours: 2, done: [{ id: taskId, hours: 2 }],
    })
    expect(recordTimer(state, owner, taskId, at + 3000, true, date)).toBe(state)
  })

  it('autofills scheduled demo findings in a previously saved demo without duplicating them', () => {
    const seed = initialOfficeDemo()
    const existing = { ...seed, tasks: seed.tasks.filter(task => !task.id.startsWith('digest-demo-')) }
    const state = withOfficeRules(existing)
    expect(withOfficeRules(state)).toBe(state)
    expect(draftDailyReport(state, 'meiling', date).tomorrow.filter(row => row.id.startsWith('digest-demo-'))).toEqual([
      expect.objectContaining({ name: 'Reply to audit queries', hours: 2, include: true }),
      expect.objectContaining({ name: 'Update compliance notes', hours: 1.5, include: true }),
    ])
  })

  it('drafts from actual activity and preserves employee edits until submission', () => {
    let state = as(initialOfficeDemo(), 'kumar')
    state = logProgress(state, 'kumar', 'demo-tender', 40, at, date, 3600)
    const draft = draftDailyReport(state, 'kumar', date)
    expect(draft.hours).toBe(1)
    expect(draft.progress).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'demo-tender', percent: 40 })]))
    state = saveDailyDraft(state, 'kumar', date, current => ({ ...current, blockers: 'Waiting for a quote',
      tomorrow: [{ id: 'included', name: 'Quote follow-up', hours: 9, include: true }, { id: 'ignored', name: 'Optional', hours: 3, include: false }] }))
    expect(plannedHours(getDailyDraft(state, 'kumar', date).tomorrow)).toBe(9)
    expect(getDailyReport(state, 'kumar', date)).toBeUndefined()
    const managerView = as(state, 'sara')
    expect(submitDailyReport(managerView, 'kumar', date, at)).toBe(managerView)
    expect(submitDailyReport(state, 'hafiz', date, at)).toBe(state)
    expect(submitDailyReport(state, 'kumar', addDays(date, -1), at)).toBe(state)
    state = submitDailyReport(state, 'kumar', date, at)
    expect(plannedHours(getDailyReport(state, 'kumar', date).digest.tomorrow)).toBe(9)
    state = submitDailyReport(state, 'kumar', date, at + 1000)
    expect(getDailyReport(state, 'kumar', date)).toMatchObject({
      digest: { blockers: 'Waiting for a quote' }, submittedAt: new Date(at).toISOString(), updatedAt: new Date(at + 1000).toISOString(),
    })
  })

  it('refreshes logged hours and scheduled findings after editing or submitting a digest', () => {
    const owner = 'meiling'
    const taskId = 'office-launch-copy'
    const tomorrow = addDays(date, 1)
    let state = as(initialOfficeDemo(), owner)
    state = saveDailyDraft(state, owner, date, draft => ({ ...draft, blockers: 'Waiting for review' }))
    state = logProgress(state, owner, taskId, 50, at, date, 3600)
    state = submitDailyReport(state, owner, date, at)
    state = logProgress(state, owner, taskId, 100, at + 1000, date, 3600)
    const task = { id: 'digest-finding', owner, name: 'Review the equipment checklist', source: 'whatsapp', deadline: tomorrow, scheduledDate: tomorrow,
      hours: 2, status: 'approved' }
    state.tasks = [...state.tasks, task, { ...task, id: 'unapproved-finding', status: 'pending' },
      { ...task, id: 'someone-elses-finding', owner: 'kumar' }]
    const draft = getDailyDraft(state, owner, date)
    expect(draft).toMatchObject({ hours: 2, done: [{ id: taskId, hours: 2 }], blockers: 'Waiting for review' })
    expect(draft.tomorrow.filter(row => !row.id.startsWith('digest-demo-'))).toEqual([{ id: task.id, name: task.name, hours: 2, include: true }])
    expect(getDailyReport(state, owner, date).digest.hours).toBe(1)

    const legacy = { owner, date, sections: [['Progress and completed work', 'Review launch copy · 100%']] }
    expect(submittedDigest(state, legacy)).toMatchObject({
      hours: 2, done: [{ name: 'Review launch copy', hours: 2 }], progress: [], tomorrow: draft.tomorrow,
    })
  })

  it('limits nudges to the employee’s manager and once per hour, and keeps replies private', () => {
    const employee = as(initialOfficeDemo(), 'kumar')
    const blocked = saveDailyDraft(employee, 'kumar', date, draft => ({ ...draft, blockers: 'Need approval' }))
    const state = as(submitDailyReport(blocked, 'kumar', date, at), 'sara')
    const other = as(state, 'aina')
    expect(notifyEmployee(other, 'kumar', date, 'nudge', 'Please submit', at)).toBe(other)
    const nudged = notifyEmployee(state, 'hafiz', date, 'nudge', 'Please submit', at)
    expect(notifyEmployee(nudged, 'hafiz', date, 'nudge', 'Please submit', at + 1000)).toBe(nudged)
    const replied = notifyEmployee(nudged, 'kumar', date, 'reply', 'Approved', at)
    expect(employeeNotices(replied, 'kumar')).toEqual([expect.objectContaining({ kind: 'reply', message: 'Approved' })])
    expect(employeeNotices(replied, 'hafiz')).toEqual([expect.objectContaining({ kind: 'nudge' })])
  })

  it('persists weekly fields by date, previews those values, and delivers only on send', () => {
    const seed = as(initialOfficeDemo(), 'sara')
    const manager = seed.users.find(user => user.id === 'sara')
    const auto = draftWeeklyReport(seed, manager, department, monday, date, 'all')
    expect(auto.workload.length).toBe(4)
    let state = changeWeeklyDraft(seed, manager, department, monday, date, 'all', form => ({ ...form, recipient: 'Team only', done: 7, total: 10 }))
    expect(getWeeklyDraft(state, 'it', monday, addDays(date, 1), 'all')).toBeUndefined()
    expect(weeklyFormText(getWeeklyDraft(state, 'it', monday, date, 'all'))).toContain('7 of 10 tasks done (70%)')
    expect(sentWeeklyReport(state, 'it', monday, 'Team only')).toBeUndefined()
    const employee = as(state, 'kumar')
    expect(sendWeeklyForm(employee, manager, department, monday, date, 'all')).toBe(employee)
    state = sendWeeklyForm(state, manager, department, monday, date, 'all')
    expect(weeklyReportsFor(state, 'kumar')[0].text).toContain('7 of 10 tasks done (70%)')
    expect(weeklyReportsFor(state, 'nadia')).toEqual([])
    state = changeWeeklyDraft(state, manager, department, monday, date, 'all', null)
    expect(getWeeklyDraft(state, 'it', monday, date, 'all')).toBeUndefined()
    expect(draftWeeklyReport(state, manager, department, monday, date, 'all')).toEqual(auto)
  })
})
