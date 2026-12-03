
import { useCallback, useEffect, useRef, useState } from 'react'
import OfficeFloor, { CharacterAvatar } from './components/OfficeFloor.jsx'
import RadarBackdrop from './components/RadarBackdrop.jsx'
import { DayDetails } from './components/DayDrawer.jsx'
import { AccountSwitcher } from './components/OfficeNavigation.jsx'
import NetworkGraph from './components/NetworkGraph.jsx'
import { EmployeeHandoff, EmployeeTaskDetails, HoursDialog } from './components/EmployeeNetwork.jsx'
import EmployeeTaskBoard from './components/EmployeeTaskBoard.jsx'
import { FindingReview, InboxChannels } from './components/OfficeInbox.jsx'
import { DashboardTabs, DepartmentMap, ManagerDashboard } from './components/ManagerDesk.jsx'
import { EmployeeDigestForm } from './components/DailyReports.jsx'
import { WeeklyDepartmentReport } from './components/WeeklyReport.jsx'
import { departmentMembers, departmentOf, departments, mayManage } from './lib/departments.js'
import { allocatedHours, cell, DAY_NAMES, deadlineRisk, progressPercent, round1, startOfWeek, taskDay, taskRemaining, todayISO, useAppStore, weekDates } from './lib/store.js'
import { employeeNotices, getDailyReport } from './lib/dailyReports.js'
import { weeklyReportsFor } from './lib/weeklyReports.js'
import { approveAgentDraft, candidatesForDay, findOfficeMessage, initialOfficeDemo, isDemoViewpoint, managerRecommendations, nextWeekOverload, officeDemoView, officeInboxFor, noticeKey, OFFICE_DEMO_KEY, officeWeeks, personStatus, recordTimer, staleMembers, withOfficeRules } from './lib/officeFlow.js'
import { decide, requestMove } from './lib/transfers.js'
import { shortDate, workLabel } from './lib/format.js'
import { CrossInboxCard, CrossMemberCard, CrossRequestList } from './components/CrossDepartment.jsx'
import { crossStatus } from './lib/crossDepartment.js'
import { COPYWRITING_AGENT } from './lib/agentDrafts.js'
import './published.css'

function TeamWatch({ state, me, now, onSelect, date, mode, filter, onFilter }) {
  const members = departmentMembers(state,filter??departmentOf(me))
  const pending = state.moveRequests.filter(request => request.state==='pending' && request.date===date &&
    members.some(user=>user.id===request.fromUserId||user.id===request.toUserId))
  return <aside className="office-side office-tasks" aria-label="Team workload">
    <div className="side-heading"><h2>Team watch</h2><p>{shortDate(date)} · Capacity</p></div>
    <DepartmentFilter value={filter} onChange={onFilter}/>
    <div className="office-feed">
      {members.map(user => {
        const {activity,alert,workload:daily} = personStatus(state,user.id,date,mode,now)
        return <button className={'watch-person ' + daily.key} key={user.id} onClick={() => onSelect(user,date)}>
          <CharacterAvatar userId={user.id} frustrated={daily.key === 'over'}/><span><strong>{user.name}</strong>
            {mayManage(me,user)&&activity&&<small>{activity}</small>}{alert&&alert!==daily.label&&<small>{alert}</small>}</span>
          <b>{daily.onLeave?'Leave':daily.percent+'% · '+daily.total+'h · '+daily.label}</b>
        </button>
      })}
      <div className="watch-transfers"><p>{pending.length ? 'Transfers: ' + pending.length + ' awaiting acceptance' : 'Transfers: none awaiting acceptance'}</p>
        {state.moveRequests.filter(request=>request.requestedBy===me.id&&request.decidedAt&&request.impact).map(request=>
          <p key={request.id}>{workLabel(state.tasks.find(task=>task.id===request.taskId)?.name??'Task')} · {request.impact.join(' · ')}</p>)}
      </div>
    </div>
  </aside>
}

function DepartmentFilter({ value,onChange }) {
  return <label className="office-department-filter">Department <select value={value} onChange={event=>onChange(event.target.value)}>
    <option value="all">All</option>
    {departments.map(department=><option key={department.id} value={department.id}>{department.name}</option>)}
  </select></label>
}

export default function App() {
  const [stored, changeStored, reset] = useAppStore(OFFICE_DEMO_KEY, initialOfficeDemo)
  const state = officeDemoView(stored)
  const update = useCallback(fn=>changeStored(current=>fn(withOfficeRules(current))),[changeStored])
  const [date, setDate] = useState(todayISO)
  const [mode, setMode] = useState('all')
  const [panel, setPanel] = useState(null)
  const [view,setView] = useState('graph')
  const [graphFocus,setGraphFocus] = useState(null)
  const [selectedTask,setSelectedTask] = useState(null)
  const [hoursTask,setHoursTask] = useState(null)
  const [personOrigin,setPersonOrigin] = useState('office')
  const [deskScreen,setDeskScreen] = useState('metrics')
  const rightPanel = useRef(null)
  const [selection, setSelection] = useState(null)
  const [review, setReview] = useState(null)
  const [zoomDepartment, setZoomDepartment] = useState(null)
  const [departmentFilter,setDepartmentFilter] = useState(null)
  const [now, setNow] = useState(Date.now)
  const [backgroundPaused, setBackgroundPaused] = useState(false)
  const me = state.users.find(user => user.id === state.currentUserId)
  const manager = me.role === 'manager'
  const head = me.role === 'head'
  const ownDepartment = departments.find(item=>item.id===departmentOf(me))
  const filter = manager ? departmentFilter??ownDepartment.id : head ? zoomDepartment??'all' : ownDepartment.id
  const department = departments.find(item=>item.id===filter)
  const selectedDepartments = department?[department]:departments
  const members = departmentMembers(state,filter)
  const ownMembers = ownDepartment?departmentMembers(state,ownDepartment.id):[]
  const anyTimer = Object.values(state.officeTimers || {}).some(Boolean)||Object.values(state.agentDrafts??{}).some(run=>run.status==='drafting'&&now<run.readyAt)
  const monday = startOfWeek(date)
  const days = weekDates(monday).filter((day,i)=>i<5||state.meetings.some(item=>item.date===day)||state.tasks.some(task=>task.deadline===day))
  const { pending,approvals:crossRequests,messages,outcomes:outgoing,drafts,decisionCount } = officeInboxFor(state,me,now)
  const recommendations = managerRecommendations(state,me,date)
  const digestDue = me.role==='member'&&!getDailyReport(state,me.id,todayISO())
  const workNotices = me.role==='member'?employeeNotices(state,me.id):[]
  const weeklyNotices = weeklyReportsFor(state,me.id)
  const needsCount = decisionCount+recommendations.length+workNotices.length+weeklyNotices.length
  const overloadAlerts = manager ? members.map(user=>({ user,workload:cell(state,user.id,date,mode) })).filter(({ workload })=>workload.key==='over') : []
  const staleAlerts = staleMembers(state,manager?members:me.role==='member'?[me]:[],date)
  const forecast = nextWeekOverload(state,members,monday,mode)

  useEffect(() => {
    if (!anyTimer) return
    const ticker = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(ticker)
  }, [anyTimer])
  function reviewMessage(id) { setPanel('needs'); setReview(id) }
  function refreshDemo() {
    if (!window.confirm('Restore the starting demo? This clears changes you made in the demo.')) return
    reset()
    setDate(todayISO())
    setMode('all')
    setPanel(null)
    setSelection(null)
    setReview(null)
    setView('graph')
    setGraphFocus(null)
    setDeskScreen('metrics')
    setZoomDepartment(null)
    setDepartmentFilter(null)
  }
  function changeUser(id) {
    if (!isDemoViewpoint(id)) return
    if (id === me.id) return
    setPanel(null);setReview(null);setSelection(null);setView('graph');setGraphFocus(null);setDeskScreen('metrics');setZoomDepartment(null);setDepartmentFilter(null)
    update(current => ({ ...current, currentUserId:id, movePicker:null }))
  }
  const alertBubble = me.role === 'member' && (pending.length || messages.length || drafts.length) ? {
    owner:me.id,label:drafts.length?'Caption draft · Review':pending.length?'Transfer · Review first':'New work · Review first',
    onClick:()=>drafts.length?reviewMessage(null):pending.length?(setPanel('needs'),setReview('transfer:'+pending[0].id)):reviewMessage(messages[0]),
  } : null
  const suggestion = manager&&(filter==='all'||filter===ownDepartment.id) ? candidatesForDay(state,date,mode) : null
  const details = selection && cell(state,selection.id,date,mode)
  const detailSuggestion = manager && selection ? candidatesForDay(state,date,mode,selection.id) : null

  function goBack() {
    setPanel(null)
    setReview(null)
    if (view==='office'&&selection) { setSelection(null);return }
    if (view==='person') setSelection(null)
    setView(view==='person'?personOrigin:'graph')
  }

  function openOffice() {
    setPanel(null)
    setSelection(null)
    if (head) setZoomDepartment(null)
    setView('office')
  }

  function goHome() {
    setPanel(null);setSelection(null);setGraphFocus(null);setView('graph')
  }

  function openPersonOnFloor(user) {
    setPanel(null)
    setDepartmentFilter(departmentOf(user))
    setSelection(user)
    setView('office')
  }

  function openDashboard(section='metrics') {
    setPanel(null)
    setDeskScreen(section)
    setView('dashboard')
  }

  function openEmployeeDigest() {
    setDate(todayISO())
    openDashboard('daily')
  }

  function openDashboardTask(task) {
    setSelectedTask(task.id)
    setPanel('managerTask')
  }

  function reviewDashboardTransfer(owner, day) {
    const proposal = candidatesForDay(state,day,mode,owner.id)
    setDate(day)
    openPersonOnFloor(owner)
    if (proposal) requestMove(update,state,proposal.task,day,proposal.to?.id)
  }

  function transferFromGraph(owner,task,suggestedId) {
    const day = allocatedHours(state,task,date)>0||task.deadline===date ? date : taskDay(task)
    setPanel(null)
    setDepartmentFilter(departmentOf(owner))
    setDate(day)
    setSelection(owner)
    setView('office')
    requestMove(update,state,task,day,suggestedId)
  }

  function taskAction(action,task,at) {
    if (action==='hours') {setHoursTask(task);return}
    setNow(at)
    update(current=>recordTimer(current,me.id,task.id,at,action==='done',date))
  }

  function openDetails(user, day=date) {
    if (me.role==='member'&&user.id!==me.id || manager&&!mayManage(me,user)) return
    setDate(day)
    setPanel(null)
    setSelection(user)
    if (view!=='office') {
      if (view!=='person') setPersonOrigin(view)
      setView('person')
    }
    if (state.movePicker && (user.id!==selection?.id || day!==date)) {
      update(current=>({ ...current,movePicker:null }))
    }
  }

  useEffect(()=>{
    if (panel || view==='person' || view==='office'&&selection) rightPanel.current?.focus({ preventScroll:true })
  },[panel,view,selection])

  useEffect(()=>{
    if (view!=='office'||!selection||panel) return
    function resetFloor(event) {
      if (event.defaultPrevented||!(event.target instanceof Element)||
        event.target.closest('button,a,input,select,textarea,label,summary,.office-day-details,.office-account,[contenteditable]')) return
      setSelection(null)
    }
    document.addEventListener('click',resetFloor)
    return ()=>document.removeEventListener('click',resetFloor)
  },[view,selection,panel])
  const over = members.filter(user=>cell(state,user.id,date,mode).key==='over').length

  const weekIndex = officeWeeks.indexOf(monday)
  const jumpWeek = offset=>{
    const week = officeWeeks[weekIndex+offset]
    if (week) setDate(week)
  }
  const modeControls = <div className="floor-modes" aria-label="Workload source">
    {[['all','Actual'],['planned','Planned']].map(([key,label])=><button key={key} aria-pressed={mode===key} onClick={()=>setMode(key)}>{label}</button>)}
  </div>
  const calendar = <div className="floor-calendar">
    <button className="office-action secondary" aria-label="Previous week" disabled={weekIndex<=0} onClick={()=>jumpWeek(-1)}>‹</button>
    <div role="group" aria-label="Office date">{days.map(day=><button key={day} aria-pressed={day===date} onClick={()=>setDate(day)}>
      <small>{DAY_NAMES[weekDates(monday).indexOf(day)]}</small><b>{shortDate(day)}</b>
    </button>)}</div>
    <button className="office-action secondary" aria-label="Next week" disabled={weekIndex>=officeWeeks.length-1} onClick={()=>jumpWeek(1)}>›</button>
  </div>
  const dashboardDates = <div className="dashboard-date-filters">
    <label><span className="report-field-label">Week</span><select value={monday} onChange={event=>setDate(event.target.value)}>
      {officeWeeks.map(week=><option key={week} value={week}>Week of {shortDate(week)}</option>)}
    </select></label>
    <label><span className="report-field-label">As of</span><select value={date} onChange={event=>setDate(event.target.value)}>
      {days.map(day=><option key={day} value={day}>As of {shortDate(day)}</option>)}
    </select></label>
  </div>
  const panelTitle = { needs:'Inbox',inbox:'Connected channels',tasks:'Today’s tasks',managerTask:'Task details',handoff:'Request cross-dept handoff' }[panel]
  const dashboardTask = manager && panel==='managerTask' && state.tasks.find(task=>task.id===selectedTask &&
    (task.requestedFromDepartmentId===ownDepartment.id || mayManage(me,state.users.find(user=>user.id===task.owner))))
  const dashboardRisk = dashboardTask&&deadlineRisk(state,dashboardTask,date,mode)

  const notices = (staleAlerts.length+overloadAlerts.length+outgoing.length>0 || forecast) && <div className="office-feed workload-notices" aria-label="Workload updates">
          <h2>Workload updates</h2>
          {staleAlerts.map(({ user,days })=><article className="office-message office-overload-alert" key={'stale-'+user.id}>
            <h3>{user.id===me.id?'You haven’t logged progress':user.name+' hasn’t logged progress'}</h3>
            <p>{days} days without a progress log · {shortDate(date)}</p>
          </article>)}
          {overloadAlerts.map(({ user, workload }) => (
            <article key={user.id} className="office-message office-overload-alert">
              <h3>{user.name} is overloaded</h3>
              <p>{shortDate(date)} · {workload.total}h committed · {workload.limit}h daily limit</p>
              {mayManage(me,user)&&<><p>Open {user.name}’s tasks to review transfer options.</p>
                <button type="button" className="office-action" onClick={()=>openDetails(user,date)}>View {user.name}’s tasks</button></>}
            </article>
          ))}
          {outgoing.map(request => <article key={request.id} className="office-message"><small>WORKLOAD UPDATE</small>
            <h3>{workLabel(state.tasks.find(task=>task.id===request.taskId)?.name)}</h3><p>{request.type==='cross_department'?crossStatus(state,request):(request.state==='approved'?'Transferred to ':'Transfer '+request.state+' · ')+(state.users.find(user=>user.id===request.toUserId)?.name??'')}</p>
            {request.impact && <p>{request.impact.join(' · ')}</p>}
            {request.reason && <p>{request.reason}</p>}
            <button className="office-action secondary" onClick={()=>update(current=>({...current,dismissedOffice:{...current.dismissedOffice,[noticeKey(me.id,request)]:true}}))}>Dismiss</button></article>)}
          {forecast&&<article className="office-message office-overload-alert"><h3>Next week</h3>
            <p>{forecast.user.name} is already at {forecast.workload.total}h on {shortDate(forecast.date)}.</p>
          </article>}
  </div>
  const officeSidebar = (notices||manager) && <aside className="office-left-sidebar" aria-label="Office updates">
    {notices}
    {manager&&<CrossRequestList state={state} update={update} manager={me} filter={filter} compact/>}
  </aside>
  const scheduleDetails = selection && (me.id===selection.id||head||mayManage(me,selection)) && <aside className="office-day-details office-schedule-sidebar" aria-label="Scheduled work" ref={panel?null:rightPanel} tabIndex={-1}>
    <DayDetails key={selection.id+date} state={state} update={update} selection={{user:selection,date}} mode={mode}
      isManager={mayManage(me,selection)} suggestion={detailSuggestion} tabbed now={now}/>
  </aside>

  const dockedInbox = view==='office'&&panel==='needs'
  const panelDrawer = panel && <aside className={dockedInbox?"network-person-details office-day-details office-inbox-docked":"network-drawer"} ref={rightPanel} aria-label={panelTitle} tabIndex={-1}>
      <div className="network-drawer-header"><div><h2>{panelTitle}</h2>{panel==='needs'&&<small className="office-hint">{shortDate(date)}</small>}</div>
        <button type="button" className="office-action secondary" onClick={()=>setPanel(null)}>Close</button>
      </div>
      <div className="office-panel-content" key={panel}>
        {panel==='tasks'&&<EmployeeTaskDetails state={state} user={me} date={date} mode={mode} selected={selectedTask}/>}
        {panel==='handoff'&&<EmployeeHandoff state={state} update={update} user={me} date={date} mode={mode} onClose={()=>setPanel(null)}/>}
        {dashboardTask&&<article className="office-message"><h3>{workLabel(dashboardTask.name)}</h3>
          <p>{state.users.find(user=>user.id===dashboardTask.owner)?.name} · Due {shortDate(dashboardTask.deadline)}</p>
          <p>{Math.round(progressPercent(dashboardTask))}% complete · {round1(taskRemaining(dashboardTask))}h left</p>
          {dashboardTask.blocked&&<p>Marked blocked</p>}
          {dashboardRisk?.atRisk&&<p className="report-warning">{dashboardRisk.free}h available before the deadline</p>}
        </article>}
        {panel==='inbox' && <InboxChannels state={state} update={update} me={me}/>}
        {panel==='needs' && <div className="office-feed">
          {!needsCount && <p className="office-hint">You’re caught up. New work and requests will appear here.</p>}
          {workNotices.map(notice=><article key={notice.id} className="office-message">
            <small>{notice.author} · {shortDate(notice.date)}</small>
            <h3>{notice.kind==='reply'?'Reply to your blocker':notice.kind==='task'?'Progress reminder':'Daily digest reminder'}</h3>
            <p className="report-preserve">{notice.message}</p>
            {notice.kind==='nudge'&&<button className="office-action" onClick={openEmployeeDigest}>Open daily digest</button>}
            <button className="office-action secondary" onClick={()=>update(current=>current.currentUserId!==me.id?current:{
              ...current,workNotices:current.workNotices.map(item=>item.id===notice.id&&item.owner===me.id?{...item,read:true}:item),
            })}>Mark read</button>
          </article>)}
          {weeklyNotices.map(report=><article key={report.id} className="office-message">
            <small>Week of {shortDate(report.monday)}</small><h3>Weekly summary</h3>
            <details><summary>Read report</summary><pre className="report-preserve">{report.text}</pre></details>
            <button className="office-action secondary" onClick={()=>update(current=>current.currentUserId!==me.id?current:{
              ...current,readWeeklyReports:{...current.readWeeklyReports,[me.id+'|'+report.id]:true},
            })}>Mark read</button>
          </article>)}
          {recommendations.map(({id,type,from,to,task,workload,remaining})=><article className="office-message office-recommendation manager-recommendation" key={id}>
            <small>{type==='agent'?'AI RECOMMENDS · AGENT SUPPORT':'AI RECOMMENDS · WORKLOAD TRANSFER'}</small>
            <h3>{workLabel(task.name)}</h3>
            {type==='agent'
              ? <p>The {COPYWRITING_AGENT} can draft the captions for {from.name} to review. No eligible teammate has room for the task.</p>
              : <p>{from.name} is overloaded on {shortDate(date)} ({workload.committed}h). Moving this task to {to.name} would bring {from.name} down to {round1(remaining)}h.</p>}
            <div className="office-actions">
              <button type="button" className="office-action" onClick={()=>{setMode('all');transferFromGraph(from,task,to?.id)}}>{type==='agent'?'Review agent suggestion':'Review transfer'}</button>
              <button type="button" className="office-action secondary" onClick={()=>update(current=>({...current,dismissedOffice:{...current.dismissedOffice,[id]:true}}))}>Dismiss</button>
            </div>
          </article>)}
          {drafts.map(run=><article className="office-message agent-review" key={run.taskId}>
            <small>{COPYWRITING_AGENT} · READY FOR REVIEW</small>
            <h3>{workLabel(state.tasks.find(task=>task.id===run.taskId)?.name)}</h3>
            <div><strong>English</strong><p>{run.english}</p></div>
            <div><strong>Malay</strong><p>{run.malay}</p></div>
            <p>Approve the draft for handoff to your publishing workflow.</p>
            <button className="office-action" onClick={()=>update(current=>approveAgentDraft(current,run.taskId))}>Approve captions</button>
          </article>)}
          {Object.values(state.agentDrafts??{}).filter(run=>run.reviewer===me.id&&run.status==='approved').map(run=><article className="office-message" key={run.taskId}>
            <small>{COPYWRITING_AGENT}</small><h3>Captions approved</h3><p>The English and Malay drafts are ready for handoff.</p>
          </article>)}
          {me.role==='member' && messages.map(id => {
            const sample = findOfficeMessage(id)
            const finding = sample.result[0]
            return review===id ? <FindingReview key={id} state={state} update={update} me={me} messageId={id} onClose={()=>setReview(null)}/> :
              <article className="office-message" key={id}><small>NEW DETECTION · {sample.source}</small><h3>{workLabel(finding?.name) || 'New message to check'}</h3>
                <p>{finding?.isMeeting ? 'Meeting' : finding ? 'Task' : 'Message'}{finding?.hours ? ' · '+finding.hours+'h' : ''}</p>
                <button className="office-action" onClick={()=>reviewMessage(id)}>Review first</button></article>
          })}
          {!manager && pending.map(request => {
            const task = state.tasks.find(item=>item.id===request.taskId)
            const checking = review==='transfer:'+request.id
            if (request.type==='cross_department') return <CrossMemberCard key={request.id} state={state} update={update} request={request}/>
            return <article key={request.id} className="office-message"><small>INCOMING TRANSFER</small><h3>{workLabel(task?.name)}</h3>
              <p>From {state.users.find(user=>user.id===request.fromUserId)?.name}{checking&&task?' · Due '+shortDate(task.deadline)+' · '+round1(taskRemaining(task))+'h left':''}</p>
              <div className="office-actions">{!checking&&<button className="office-action secondary" onClick={()=>setReview('transfer:'+request.id)}>Review first</button>}
                <button className="office-action" onClick={()=>decide(update,state,request,'approved')}>Accept</button>
                <button className="office-action secondary" onClick={()=>decide(update,state,request,'declined')}>Decline</button></div></article>
          })}
          {crossRequests.map(request=><CrossInboxCard key={request.id+'|'+request.revision} state={state} update={update} request={request}/>)}
        </div>}
      </div>
    </aside>

  return <><RadarBackdrop paused={backgroundPaused}/><div className={'office-app network-app'+(view==='graph'?' graph-page':'')} onKeyDown={event=>{
    if (event.key!=='Escape'||event.defaultPrevented) return
    if (panel) setPanel(null)
    else if (view!=='graph') goBack()
  }}>
    <header className="office-top">
      <div className="office-brand"><span className="office-logo" aria-hidden="true"><i/><i/><i/><i/></span><strong>WorkLoad Radar</strong></div>
      <nav className="workspace-links" aria-label="Main navigation">
        <button type="button" aria-current={!panel&&view==='graph'?'page':undefined} onClick={goHome}>Home</button>
        <button type="button" aria-current={!panel&&view==='office'?'page':undefined} onClick={openOffice}>Office floor</button>
        <button type="button" aria-current={panel==='needs'?'page':undefined} onClick={()=>setPanel('needs')}>Inbox {needsCount>0&&<b>{needsCount}</b>}</button>
        <button type="button" aria-current={!panel&&view==='dashboard'&&(me.role==='member'||deskScreen==='metrics')?'page':undefined} onClick={()=>openDashboard('metrics')}>{manager?'Manager overview':'Task overview'}</button>
        <button type="button" aria-current={me.role!=='member'&&!panel&&view==='dashboard'&&deskScreen!=='metrics'?'page':undefined}
          onClick={()=>manager||head?openDashboard('weekly'):openEmployeeDigest()}>Reports</button>
      </nav>
      <AccountSwitcher users={state.users.filter(user=>isDemoViewpoint(user.id))} current={me} onChange={changeUser}>
        <button type="button" onClick={()=>setBackgroundPaused(value=>!value)}>{backgroundPaused?'Resume motion':'Pause motion'}</button>
        <button type="button" onClick={refreshDemo}>Refresh demo</button>
      </AccountSwitcher>
    </header>

    <div className={'network-workspace'+(view==='graph'?' graph-workspace':'')+(view==='graph'&&panel?' has-panel':'')}>
    {view==='graph' ? <NetworkGraph key={me.id} state={state} user={me} members={ownMembers} department={ownDepartment} notifications={needsCount} now={now}
      chosenPanel={panel} onOffice={openOffice} onPerson={openPersonOnFloor} date={date} mode={mode}
      onDepartment={id=>{openOffice();if(manager)setDepartmentFilter(id);else if(head)setZoomDepartment(id)}}
      focusId={graphFocus} onFocus={id=>{setPanel(null);setGraphFocus(id)}}
      onInbox={()=>setPanel('needs')}
      onChannels={()=>setPanel(previous=>previous==='inbox'?null:'inbox')}
      onPanel={id=>{setSelectedTask(null);setPanel(previous=>previous===id?null:id)}}
      onTask={task=>{setSelectedTask(task.id);setPanel('tasks')}} onTransfer={transferFromGraph} onWorkAction={taskAction}
      onDashboard={openDashboard} onEmployeeDigest={openEmployeeDigest} digestDue={digestDue} paused={backgroundPaused}/>
      : <main className={'network-scene network-scene-'+view} key={view} aria-label={view==='office'?'Office heatmap':view==='person'?'Employee details':'Task dashboard'}>
        <nav className="scene-nav" aria-label="Workspace navigation">
          <button type="button" className="office-action secondary" onClick={goBack}>‹ {view==='office'&&selection?'Office heatmap':view==='person'&&personOrigin==='dashboard'?'Task dashboard':'Network'}</button>
          {view!=='person'&&<button type="button" className="office-action secondary" onClick={()=>setPanel('needs')}>Inbox {needsCount||''}</button>}
        </nav>
        {view==='office' && <>
          <div className="floor-header office-workspace-header"><div><h1>{head&&!department?'Department floor':'Workload heatmap'}</h1><p>{department?.name??'All departments'} · {shortDate(date)}</p></div>
            <div className="floor-modes">
              {modeControls}
              {manager&&<DepartmentFilter value={filter} onChange={value=>{setSelection(null);setDepartmentFilter(value)}}/>}
              {head&&department&&<button type="button" onClick={()=>{setSelection(null);setZoomDepartment(null)}}>All departments</button>}
            </div>
          </div>
          <div className={'network-office-layout'+(officeSidebar?' has-notices':'')+(scheduleDetails||dockedInbox?' has-focus':'')}><div className="network-feature">
          <div className="office-floor-calendar">{calendar}</div>
          {head&&!department ? <DepartmentMap state={state} date={date} mode={mode} onSelect={setZoomDepartment}/>
            : <div className="department-floors">{selectedDepartments.map(room=><div key={room.id}>
              <OfficeFloor state={state} date={date} mode={mode} now={now} department={room} selected={selection?.id}
                onSelect={openDetails} onManager={manager&&ownDepartment.id===room.id?()=>openDashboard():undefined} bubble={alertBubble}/>
            </div>)}</div>}
          {(!head||department)&&<div className="floor-footer"><div className="office-legend"><span><i/>Light</span><span><i/>Medium</span><span><i/>At limit</span><span><i/>Overloaded</span></div>
            <span>{over?over+' overloaded':'Within capacity'}</span>
          </div>}
          {manager&&!selection&&over>0&&!suggestion&&<p className="office-hint">Nobody can take this without overloading them.</p>}
          {!selection&&suggestion&&<div className="office-suggestion"><span><strong>Suggested transfer</strong><br/>{workLabel(suggestion.task.name)} · {suggestion.from.name} to {suggestion.to.name}</span>
            <button className="office-action" onClick={()=>{openDetails(suggestion.from);requestMove(update,state,suggestion.task,date)}}>Review transfer</button>
          </div>}
        </div>{officeSidebar}{dockedInbox?panelDrawer:scheduleDetails}</div></>}
        {view==='person' && selection && <div className="network-person-view">
          <div className={'network-person-stage '+details.key}>
            <div className="person-halo" aria-hidden="true"/>
            <CharacterAvatar userId={selection.id} frustrated={details.key==='over'}/>
            <div className="person-platform" aria-hidden="true"/>
            <h1>{selection.name}</h1>
            <p>{details.onLeave?'On leave':details.percent+'% workload · '+details.total+'h committed'}</p>
          </div>
          {scheduleDetails}
        </div>}
        {view==='dashboard' && <div className="network-feature">
          <div className="floor-header task-workspace-header"><div><h1>{manager?'Task dashboard':head?'Department reports':'Your tasks'}</h1>
            <p>{department?.name??'All departments'} · {shortDate(date)}</p></div>
            <div className="task-workspace-controls">{modeControls}{(manager||head) && dashboardDates}</div>
          </div>
          {!manager&&!head && calendar}
          {manager&&(filter==='all'||filter===ownDepartment.id)&&<DashboardTabs state={state} department={ownDepartment} date={date} screen={deskScreen} onChange={setDeskScreen}/>}
          {manager&&<div className="dashboard-layout">
            <div className="dashboard-main">{(filter==='all'||filter===ownDepartment.id)&&<ManagerDashboard mode={mode} screen={deskScreen} state={state} update={update} onOpenTask={openDashboardTask} onReviewTransfer={reviewDashboardTransfer}
              user={me} department={ownDepartment} monday={monday} date={date}/>}
            {filter!=='all'&&filter!==ownDepartment.id&&<p className="office-hint">Only shared requests are shown for {department.name}.</p>}</div>
            <div className="dashboard-notes" aria-label="Dashboard updates">
            <CrossRequestList state={state} update={update} manager={me} filter={filter}/>
            <TeamWatch state={state} me={me} now={now} onSelect={openDetails} date={date} mode={mode}
              filter={filter} onFilter={setDepartmentFilter}/>
            </div>
          </div>}
          {head && <div className="network-reports">{departments.map(item=><article className="office-message" key={item.id}>
            <h2>{item.name}</h2><WeeklyDepartmentReport state={state} update={update} user={me} department={item} monday={monday} date={date} mode={mode}/>
          </article>)}</div>}
          {me.role==='member' && <>
            <nav className="dashboard-nav employee-dashboard-nav" aria-label="Your Tasks views">
              <button type="button" aria-pressed={deskScreen!=='daily'} onClick={()=>setDeskScreen('metrics')}>Tasks</button>
              <button type="button" aria-pressed={deskScreen==='daily'} onClick={()=>setDeskScreen('daily')}>Daily digest {digestDue&&<span className="skill-tag">Not submitted</span>}</button>
            </nav>
            {deskScreen==='daily' ? <EmployeeDigestForm key={me.id+date} state={state} update={update} user={me} date={date}/>
              : <EmployeeTaskBoard key={me.id} state={state} update={update} user={me} now={now} date={date} mode={mode} onAction={taskAction} onSchedule={()=>openDetails(me)}/>}
          </>}
        </div>}
      </main>}
    {panel && !dockedInbox && panelDrawer}
    </div>
    {hoursTask&&<HoursDialog key={hoursTask.id} state={state} update={update} user={me} task={hoursTask} date={date} onClose={()=>setHoursTask(null)}/>}
  </div></>
}
