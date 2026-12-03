import { describe, expect, it } from 'vitest'
import { approveAgentDraft, initialOfficeDemo, officeDemoView, officeInboxFor, candidatesForDay, logProgress, managerRecommendations, nextWeekOverload, officeWeeks, personStatus, recordTimer, staleMembers, tasksToday } from './officeFlow.js'
import { cell, deadlineRisk, taskRemaining, todayISO, transferPreview } from './store.js'
import { sendMove, resolveMove, pendingAt } from './transfers.js'
import { departmentMetrics, dailyDigest, weeklyDigest } from './departmentReports.js'
import { agentDraftPhase, demoCaptionTask, startAgentDraft } from './agentDrafts.js'

const day = todayISO()
const actor = (state,id) => ({ ...state,currentUserId:id })
const user = (state,id) => state.users.find(item=>item.id===id)
const task = (state,id) => state.tasks.find(item=>item.id===id)
const request = state => state.moveRequests.at(-1)
const start = () => sendMove(actor(initialOfficeDemo(),'sara'),'demo-tender','meiling',day)

describe('WorkLoad Radar acceptance scenarios',()=>{
  it('alerts the responsible manager and clears handled or dismissed recommendations',()=>{
    const seed = initialOfficeDemo()
    const inbox = state=>managerRecommendations(state,user(state,state.currentUserId),day)
    const itManager = actor(seed,'sara')
    const marketingManager = actor(seed,'aina')
    const [transfer] = inbox(itManager)
    const agent = inbox(marketingManager).find(alert=>alert.type==='agent')
    expect(transfer).toMatchObject({type:'transfer',from:{id:'kumar'},to:{id:'meiling'},task:{id:'demo-tender'}})
    expect(agent).toMatchObject({type:'agent',from:{id:'nadia'},task:{id:demoCaptionTask.id}})
    expect(inbox(actor(seed,'nadia'))).toEqual([])
    expect(inbox({...itManager,dismissedOffice:{[transfer.id]:true}})).not.toContainEqual(transfer)
    expect(inbox(start())).not.toContainEqual(transfer)
    expect(inbox(startAgentDraft(marketingManager,agent.task.id,day))).not.toContainEqual(agent)
  })
  it('offers caption drafting when the team cannot help and requires the assigned reviewer',()=>{
    const seed=actor(initialOfficeDemo(),'aina'), id=demoCaptionTask.id
    const at=Date.parse(day+'T09:00:00+08:00')
    const withCapacity={...seed,users:seed.users.map(person=>person.id==='lina'?{...person,skills:[...person.skills,'content']}:person)}
    expect(startAgentDraft(withCapacity,id,day,at)).toBe(withCapacity)
    const started=startAgentDraft(seed,id,day,at)
    const draft=started.agentDrafts[id]
    expect(agentDraftPhase(draft,at)).toBe('drafting')
    expect(officeInboxFor(started,user(started,'nadia'),at).drafts).toHaveLength(0)
    expect(approveAgentDraft(actor(started,'nadia'),id,at)).toMatchObject({agentDrafts:{[id]:{status:'drafting'}}})
    expect(officeInboxFor(started,user(started,'nadia'),draft.readyAt).drafts).toContainEqual(draft)
    expect(approveAgentDraft(started,id,draft.readyAt)).toBe(started)
    const approved=approveAgentDraft(actor(started,'nadia'),id,draft.readyAt)
    expect(approved.agentDrafts[id].status).toBe('approved')
    expect(task(approved,id)).toMatchObject({owner:'nadia',progress:100})
  })
  it('shares ongoing activity from start and progress, and clears it on pause or completion',()=>{
    const seed = actor(initialOfficeDemo(),'kumar')
    const at = Date.parse(day+'T09:00:00+08:00')
    const status = state=>personStatus(state,'kumar',day,'all',at+60000)
    expect(status(seed)).toMatchObject({activity:null,alert:'Overloaded'})
    const started=recordTimer(seed,'kumar','demo-tender',at,false,day)
    expect(status(started).activity).toContain('00:01:00')
    const paused=recordTimer(started,'kumar','demo-tender',at+60000,false,day)
    expect(status(paused).activity).toBeNull()
    const progressed=logProgress(paused,'kumar','demo-tender',50,at+61000,day)
    expect(status(progressed).activity).toContain('supplier quote')
    const done=recordTimer(progressed,'kumar','demo-tender',at+62000,true,day)
    expect(status(done).activity).toBeNull()
  })
  it('uses one prioritized alert and suppresses stale progress for an empty workload',()=>{
    const seed=initialOfficeDemo()
    expect(personStatus(seed,'kumar',day,'all').alert).toBe('Overloaded')
    expect(personStatus(seed,'hafiz',day,'all').alert).toBe('Progress overdue')
    const empty={...seed,tasks:seed.tasks.filter(task=>task.owner!=='hafiz')}
    expect(personStatus(empty,'hafiz',day,'all').alert).toBeNull()
    expect(staleMembers(empty,[user(empty,'hafiz')],day)).toEqual([])
  })
  it('1. uses the same selected workload for the floor and overview',()=>{
    const state = initialOfficeDemo()
    for (const [mode,total,percent,label] of [['planned',3,38,'Light'],['all',11,138,'Overloaded']]) {
      expect(cell(state,'kumar',day,mode)).toMatchObject({ total,percent,label })
      expect(departmentMetrics(state,'it',day,day,mode).people[0].loads[0]).toMatchObject({ total,percent,label })
      expect(dailyDigest(state,user(state,'kumar'),day,mode)[3][1]).toContain(total+'h committed')
    }
  })
  it('2. picks the smallest qualifying move and lowest-loaded skilled recipient',()=>{
    const state = initialOfficeDemo()
    const suggested = candidatesForDay(actor(state,'sara'),day,'all')
    const [from,to] = transferPreview(state,suggested.task,suggested.to.id,day)
    expect(suggested.task.id).toBe('demo-tender')
    expect(suggested.to.id).toBe('meiling')
    expect(suggested.to.skills).toContain(suggested.task.skill)
    expect(from.after.total).toBeLessThanOrEqual(8)
    expect(to.after.total).toBeLessThanOrEqual(8)
    expect(candidatesForDay(state,day,'planned')).toBeNull()
    expect(candidatesForDay(state,'2026-12-01','planned')).toBeNull()
  })
  it('3. only adds a pending marker and recipient decision',()=>{
    const seed = initialOfficeDemo()
    const state = start()
    expect(state.tasks).toEqual(seed.tasks)
    expect(cell(state,'kumar',day,'all')).toEqual(cell(seed,'kumar',day,'all'))
    expect(cell(state,'meiling',day,'all')).toEqual(cell(seed,'meiling',day,'all'))
    expect(pendingAt(state,'kumar',day,'all')).toEqual(['Mei Ling'])
    expect(pendingAt(state,'meiling',day,'all')).toEqual(['Mei Ling'])
    expect(officeInboxFor(state,user(state,'meiling')).decisionCount).toBe(1)
    expect(officeInboxFor(state,user(state,'sara')).decisionCount).toBe(0)
  })
  it('4. requires the recipient and records both workloads after acceptance',()=>{
    const state = start(), id = request(state).id
    expect(resolveMove(state,id,'approved')).toBe(state)
    const accepted = resolveMove(actor(state,'meiling'),id,'approved')
    expect(task(accepted,'demo-tender').owner).toBe('meiling')
    expect(request(accepted)).toMatchObject({ state:'approved',beforeHours:{from:11,to:2},afterHours:{from:5,to:8} })
    expect(accepted.history.at(-1)).toMatchObject({ action:'Approved move',beforeHours:{from:11,to:2},afterHours:{from:5,to:8} })
    expect(departmentMetrics(accepted,'it',day,day).people[0].loads[0].total).toBe(5)
    expect(officeInboxFor(accepted,user(accepted,'meiling')).decisionCount).toBe(0)
  })
  it('5. ignores repeated and contradictory decisions',()=>{
    const state = start(), id = request(state).id
    const accepted = resolveMove(actor(state,'meiling'),id,'approved')
    expect(resolveMove(accepted,id,'approved')).toBe(accepted)
    expect(resolveMove(accepted,id,'declined')).toBe(accepted)
  })
  it('6. declines without moving work and informs the requesting manager',()=>{
    const state = start()
    const declined = resolveMove(actor(state,'meiling'),request(state).id,'declined')
    expect(declined.tasks).toBe(state.tasks)
    expect(request(declined)).toMatchObject({ state:'declined',beforeHours:{from:11,to:2},afterHours:{from:11,to:2} })
    expect(officeInboxFor(declined,user(declined,'sara')).outcomes).toContainEqual(request(declined))
  })
  it('7. logs progress once through the shared selectors',()=>{
    const seed=actor(initialOfficeDemo(),'kumar')
    const partial=logProgress(seed,'kumar','demo-tender',50,Date.UTC(2026,11,2),day)
    expect(taskRemaining(task(partial,'demo-tender'))).toBe(3)
    expect(cell(partial,'kumar',day,'all').percent).toBe(100)
    expect(dailyDigest(partial,user(partial,'kumar'),day)[0][1]).toContain('50%')
    const done=logProgress(partial,'kumar','demo-tender',100,Date.UTC(2026,11,2,1),day)
    expect(taskRemaining(task(done,'demo-tender'))).toBe(0)
    expect(deadlineRisk(done,task(done,'demo-tender'),day)).toBeNull()
    expect(tasksToday(done,'kumar',day,'all').map(row=>row.task.id)).not.toContain('demo-tender')
    expect(logProgress(seed,'meiling','office-launch-copy',50)).toBe(seed)
  })
  it('8. shows the same stale alert for the manager and employee and clears on log',()=>{
    const state = initialOfficeDemo()
    const hafiz = user(state,'hafiz')
    expect(staleMembers(state,state.users,day)).toEqual([{ user:hafiz,days:6 }])
    expect(staleMembers(state,[hafiz],day)).toHaveLength(1)
    const at = Date.UTC(2026,11,2)
    const updated = logProgress(actor(state,'hafiz'),hafiz.id,'plan-4',50,at,day)
    expect(staleMembers(updated,updated.users,day)).toEqual([])
    expect(user(updated,'hafiz').lastLoggedAt).toBe(new Date(at).toISOString())
  })
  it('9. limits navigation to three weeks and finds the first next-week overload',()=>{
    const state = initialOfficeDemo()
    expect(officeWeeks).toEqual(['2026-11-16','2026-11-23','2026-11-30'])
    expect(nextWeekOverload(state,state.users,day,'all')).toMatchObject({ user:{id:'kumar'},date:'2026-12-01',workload:{total:11} })
    expect(nextWeekOverload(state,state.users,officeWeeks.at(-1),'all')).toBeNull()
    expect(weeklyDigest(state,'it',day,day).find(section=>section[0]==='Next week')[1]).toContain('Kumar at 11h')
  })
  it('10. recreates the exact seed with no transfers pending',()=>{
    const state = initialOfficeDemo()
    expect(initialOfficeDemo()).toEqual(state)
    expect(state.moveRequests).toEqual([])
    expect(pendingAt(state,'lina','2026-11-24','all')).toEqual([])
    expect(officeInboxFor(state,user(state,'nadia')).decisionCount).toBe(0)
  })
  it('removes legacy starter requests while preserving a transfer someone actually sent',()=>{
    const state = start()
    const legacy = { ...state,compactDemoRoster:false,moveRequests:[
      { id:'office-seed-cross',state:'pending' },
      { id:'office-seed-transfer',state:'pending' },
      ...state.moveRequests,
    ] }
    expect(officeDemoView(legacy).moveRequests).toEqual(state.moveRequests)
  })
  it('rejects self transfers, duplicate transfers, done tasks, missing skills and unauthorized approvals',()=>{
    const state = initialOfficeDemo()
    expect(sendMove(state,'demo-tender','kumar',day)).toBe(state)
    expect(sendMove(state,'demo-tender','hafiz',day)).toBe(state)
    expect(sendMove(state,'demo-vendor','kumar',day)).toBe(state)
    const member=actor(state,'kumar')
    expect(sendMove(member,'demo-tender','meiling',day)).toBe(member)
    const pending = start()
    expect(sendMove(pending,'demo-tender','meiling',day)).toBe(pending)
    expect(sendMove(actor(state,'sara'),'demo-tender','arif',day).tasks).toBe(state.tasks)
  })
})
