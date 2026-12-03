import { useLayoutEffect, useRef } from 'react'
import { CharacterAvatar } from './OfficeFloor.jsx'
import { departmentName, departmentOf, departments } from '../lib/departments.js'
import { allocatedHours, cell, round1 } from '../lib/store.js'
import { officeMeetingFor, personStatus, tasksToday } from '../lib/officeFlow.js'
import { shortDate, workLabel } from '../lib/format.js'
import { agentDraftPhase, COPYWRITING_AGENT } from '../lib/agentDrafts.js'
import PixelRobot from './PixelRobot.jsx'

import { distanceToCurve, usePublishedGraphLayout } from './usePublishedGraphLayout.js'

const mainPositions = {
  root:[[.49,.51],[.5,.49]], heat:[[.68,.50],[.66,.49]], inbox:[[.32,.28],[.32,.30]],
  channels:[[.15,.23],[.16,.20]], dashboard:[[.32,.69],[.32,.61]], daily:[[.15,.60],[.15,.75]], weekly:[[.15,.78],[.27,.89]],
}
const employeePositions = {
  root:[[.49,.49],[.47,.46]], heat:[[.68,.52],[.69,.51]], inbox:[[.32,.27],[.31,.32]], channels:[[.15,.22],[.15,.19]],
  dashboard:[[.32,.65],[.30,.59]], manager:[[.68,.25],[.68,.25]], daily:[[.15,.40],[.14,.52]],
  handoff:[[.88,.35],[.89,.37]], team:[[.87,.62],[.88,.66]],
}
const edgeLabels = { heat:'Workload',inbox:'Decisions',channels:'Sources',dashboard:'Monitoring',daily:'Reports',weekly:'Reports',manager:'Reporting line',handoff:'Handoff requests',team:'Team workload',map:'Back to network' }
const branchActions = {
  heat:'Open heatmap',inbox:'Open recent notifications',channels:'View connected channels',dashboard:'See all tasks',
  daily:'Open daily digest',weekly:'Open weekly summary',handoff:'Review handoff options',team:'View teammates',
  map:'Return to network',department:'Open department',agent:'View agent assignment',
}

function NodeAttachment({ label }) {
  return <span className="graph-attachment" aria-hidden="true"><span><span>{label}</span></span></span>
}

function GraphIcon({ kind }) {
  if (kind==='agent') return <span className="network-sprite network-robot"><PixelRobot/></span>
  const sprite = { inbox:'mail',daily:'mail',dashboard:'clipboard',weekly:'clipboard',heat:'grid',channels:'channels',handoff:'channels',map:'grid',team:'channels',department:'grid' }[kind]
  return <span className={'network-sprite sprite-'+sprite} aria-hidden="true">
    <i/><i/><i/><i/>
  </span>
}

export default function NetworkGraph({ state, user, members, department, notifications, chosenPanel, date, mode, now,
  onOffice, onPerson, onDepartment, onInbox, onChannels, onDashboard, onEmployeeDigest, digestDue, onPanel, onTask, onTransfer, onWorkAction, paused, focusId, onFocus }) {
  const graph = useRef(null)
  const canvas = useRef(null)
  const nodes = useRef(new Map())
  const previousFocus = useRef(null)
  const returnButton = useRef(null)
  const edgeTooltip = useRef(null)
  const team = members.filter(member=>member.id!==user.id)
  const employeeView = user.role==='member'
  const groupTeam = employeeView||team.length>8
  const homeManagerId = user.role==='member'?department?.managerId:null
  const participation = new Set([...members.map(member=>member.id),user.id,homeManagerId].filter(Boolean))
  const pending = state.moveRequests.filter(request=>{
    if (request.state!=='pending') return false
    if (user.role==='member') return request.fromUserId===user.id ||
      request.toUserId===user.id && (!request.managerApproval || request.managerApproval==='approved')
    if (request.status==='pending_home_manager') return request.requestedBy===user.id
    return [request.receivingManager,request.requestedBy].includes(user.id) || participation.has(request.fromUserId) || participation.has(request.toUserId)
  })
  const senders = new Set(pending.map(request=>request.fromUserId))
  const recipients = new Set(pending.map(request=>request.toUserId).filter(Boolean))
  const takesPart = id=>senders.has(id)||recipients.has(id)
  const transferLabel = id=>senders.has(id)
    ? (recipients.has(id)?'Sending and receiving':'Sending work')
    : (recipients.has(id)?'Receiving work':null)
  const groupedMembers = groupTeam?team.filter(member=>!takesPart(member.id)):[]
  const separateMembers = groupTeam?team.filter(member=>takesPart(member.id)):team
  const externalParticipants = state.users.filter(member=>member.id!==user.id&&takesPart(member.id)&&!participation.has(member.id))
  const shared = state.moveRequests.filter(request=>request.type==='cross_department'&&
    (request.requestedBy===user.id||request.receivingManager===user.id&&request.status!=='pending_home_manager'||
      [request.fromUserId,request.toUserId].includes(user.id)))
  const linkedDepartment = departments.find(item=>item.id!==department?.id&&
    shared.some(request=>[request.fromDepartmentId,request.toDepartmentId].includes(item.id)))
  const namedTransfers = pending.filter(request=>request.toUserId&&request.toUserId!==request.fromUserId)
  const crossCount = shared.filter(request=>request.state==='pending').length
  const unlinkedCrossCount = shared.filter(request=>request.state==='pending'&&!namedTransfers.includes(request)).length
  const overloads = members.filter(member=>cell(state,member.id,date,mode).key==='over')
  const overloaded = overloads.length
  const graphStaff = team.map(member=>({ member,...personStatus(state,member.id,date,mode,now),
    inMeeting:Boolean(officeMeetingFor(state,member.id,date)) }))
  const teamExpanded = groupedMembers.length>0&&focusId==='team'
  const manager = employeeView && state.users.find(person=>person.id===department?.managerId)
  const agent = Object.values(state.agentDrafts??{}).find(run=>run.status==='drafting'&&run.departmentId===department?.id)
  const positions = {...mainPositions,...(employeeView?employeePositions:{})}
  const edges = [['root','heat','heat'],['root','inbox','inbox'],['root','dashboard','dashboard']]
  if (user.role!=='head') edges.push(['inbox','channels','inbox'],['dashboard','daily','dashboard'])
  if (employeeView) {
    edges.push(['heat','manager','heat'],['manager','handoff','handoff'])
  } else {
    edges.push(['dashboard','weekly','dashboard'])
  }
  if (groupedMembers.length>0) {
    positions.team??=[[.86,.50],[.77,.65]]
    edges.push(['heat','team','heat'])
  }
  for (const [index,member] of separateMembers.entries()) {
    const spread=separateMembers.length===1?.5:index/(separateMembers.length-1)
    positions[member.id]=groupTeam
      ? [[index%2?.88:.74,.73+spread*.16],[index%2?.86:.66,.72+spread*.17]]
      : [[.86,.24+spread*.53],[index%2?.85:.88,.13+spread*.75]]
    edges.push(['heat',member.id,'heat'])
  }
  for (const [index,member] of externalParticipants.entries()) {
    const row=.76+index/Math.max(1,externalParticipants.length-1)*.14
    positions[member.id]=[[.72,row],[.69,row]]
  }
  if (linkedDepartment) positions.department=[[.63,.84],[.51,.78]]
  if (agent) {
    positions.agent=[[.69,.72],[.54,.65]]
    edges.push(['heat','agent','heat','Agent-assisted drafting'])
  }
  const actorId = id=>id===user.id?'root':id===homeManagerId?'manager':id
  const focused = employeeView ? (focusId===user.id?user:null) : team.find(member=>member.id===focusId)
  const focusNode = teamExpanded ? 'team' : focused ? actorId(focused.id) : null
  const taskOwner = focused??(employeeView&&!teamExpanded?user:null)
  const tasks = taskOwner ? tasksToday(state,taskOwner.id,date,mode) : []
  const taskNodes = tasks.length ? tasks.map(({task,risk})=>({ id:'task-'+task.id,task,risk })) : taskOwner?[{ id:'no-tasks' }]:[]
  if (focusNode) {
    for (const id of Object.keys(positions)) delete positions[id]
    edges.length=0
    positions.map=[[.12,.5],[.22,.31]]
    positions[focusNode]=[[.36,.5],[.22,.5]]
    edges.push(['map',focusNode,'heat'])
    if (teamExpanded) for (const [index,member] of groupedMembers.entries()) {
      const column=Math.floor(index/6),row=.2+(index%6)/Math.max(1,Math.min(groupedMembers.length,6)-1)*.63
      positions[member.id]=[[.6+column*.23,row],[.53+column*.29,row]]
      edges.push(['team',member.id,'heat'])
    }
  } else {
    if (linkedDepartment) edges.push(['heat','department','handoff','Cross-department delegation',unlinkedCrossCount||undefined])
    for (const request of namedTransfers) {
      const from=state.users.find(person=>person.id===request.fromUserId)
      const to=state.users.find(person=>person.id===request.toUserId)
      if (from&&to) edges.push([actorId(from.id),actorId(to.id),'handoff',from.name+' → '+to.name+' · Pending',0])
    }
  }
  for (const [index,{id}] of taskNodes.entries()) {
    const spread=index/Math.max(1,taskNodes.length-1)
    const y=taskNodes.length===1?.5:.21+spread*.66
    const taskSpan=Math.min(.40,(taskNodes.length-1)*.13)
    const rows=Math.ceil(taskNodes.length/2)
    const compactY=rows===1?.83:.77+Math.floor(index/2)/Math.max(1,rows-1)*.15
    positions[id]=focusNode?[[.72,y],[.73,y]]:[[.15,.65+(spread-.5)*taskSpan],[index%2?.42:.15,compactY]]
    edges.push([focusNode??'dashboard',id,'tasks','Scheduled tasks'])
  }
  const layoutKey=JSON.stringify({positions,edges})
  const activeEdges=usePublishedGraphLayout({graph,canvas,nodes,layoutKey,focusNode,paused,edgeLabels})

  useLayoutEffect(()=>{
    const previous=previousFocus.current
    if (previous!==focusNode) {
      if (focusNode) returnButton.current?.focus({preventScroll:true})
      else nodes.current.get(previous)?.focus({preventScroll:true})
    }
    previousFocus.current=focusNode
  },[focusNode])

  const attach=id=>node=>{
    if (node) {nodes.current.set(id,node);node.dataset.graphNode=id}
    else nodes.current.delete(id)
  }
  const branch = (id,title,subtitle,action,{ count, warning, quickAction=branchActions[id] }={})=>
    <button key={id} type="button" ref={id==='map'?node=>{attach(id)(node);returnButton.current=node}:attach(id)} className={'network-node network-branch network-'+(id==='department'?'cross-department':id)+(warning?' network-warning':'')}
      title={edgeLabels[id]} aria-pressed={id==='inbox'?chosenPanel==='needs':id==='channels'?chosenPanel==='inbox':undefined} aria-expanded={id==='team'?teamExpanded:undefined} onClick={action}>
      <GraphIcon kind={id}/><span><strong>{title}</strong>{subtitle&&<small>{subtitle}</small>}</span>
      {count>0&&<b className="network-count">{count}</b>}
      <NodeAttachment label={quickAction}/>
    </button>

  const Root = 'button'
  const self = employeeView?personStatus(state,user.id,date,mode,now):null
  const active = state.officeTimers?.[user.id]
  const teamTitle = 'Other '+(department?.name??'department')+' employees'
  const meetingCount = groupedMembers.filter(member=>officeMeetingFor(state,member.id,date)).length
  const transferBadge = id=>takesPart(id)&&<span className="network-waiting">{transferLabel(id)}</span>
  function showEdge(event) {
    const tip=edgeTooltip.current
    if (!tip) return
    const bounds=event.currentTarget.getBoundingClientRect()
    const x=event.clientX-bounds.left,y=event.clientY-bounds.top
    const edge=event.target.closest('.network-node,.network-legend')?null:activeEdges.current.find(item=>distanceToCurve(x,y,item)<7)
    tip.hidden=!edge
    if (!edge) return
    tip.textContent=edge.label??edgeLabels[edge.to]??'Workload'
    tip.style.left=Math.min(x+9,Math.max(0,bounds.width-165))+'px'
    tip.style.top=Math.max(2,y-29)+'px'
  }
  return <main className={'network-graph'+(focusNode?' network-graph-focused':'')+(employeeView?' network-employee':'')+(paused?' network-motion-paused':'')} ref={graph}
    onClick={event=>{if(focusNode&&!event.target.closest('button,.network-task-node,.network-staff,.network-legend'))onFocus(null)}}
    onKeyDown={event=>{ if (event.key==='Escape'&&focusNode) { event.stopPropagation();onFocus(null) } }}
    onPointerMove={showEdge} onPointerLeave={()=>{if(edgeTooltip.current)edgeTooltip.current.hidden=true}}
    aria-label={focused?focused.name+'’s task network':teamExpanded?teamTitle:'WorkLoad Radar network'}>
    <canvas ref={canvas} aria-hidden="true"/>
    <span className="network-edge-label" ref={edgeTooltip} hidden/>
    <details className="network-legend"><summary>Graph legend</summary>
      <ul className="network-key"><li data-branch="inbox"><i/>Inbox and channels</li><li data-branch="work"><i/>Tasks and reports</li>
        <li data-branch="heat"><i/>Office and people</li><li data-branch="handoff"><i/>Delegation or pending transfer</li></ul>
      <p>Select a person to see their work. Select a tool to open its workspace.</p>
    </details>
    {focusNode &&
      <div key="focus-controls" className="network-focus-bar">
        <div><h1>{focused?focused.name+'’s tasks':teamTitle}</h1><p>{department?.name??'All departments'} · {shortDate(date)} · {mode==='all'?'Actual workload':'Planned workload'}</p></div>
        {focused&&<button type="button" className="office-action secondary" onClick={()=>onPerson(focused)}>View schedule</button>}
      </div>}
    {focusNode&&branch('map','Network map',null,()=>onFocus(null))}
      {taskNodes.map(({id,task,risk})=>{
        const allocated = task ? round1(allocatedHours(state,task,date)) : 0
        const inlineTransfer = task&&user.role==='manager'
        return <article key={id} ref={attach(id)} className={'network-node network-task-node'+(risk?.atRisk?' at-risk':'')}>
          {task&&employeeView?<button type="button" className="graph-task-label" onClick={()=>onTask(task)}>{workLabel(task.name)}</button>:<strong>{task?workLabel(task.name):'No tasks for this day'}</strong>}
          {task&&<small>{allocated>0&&allocated+'h scheduled · '}Due {shortDate(task.deadline)}{risk?.overdue?' · Overdue':risk?.atRisk?' · At risk':''}</small>}
          {inlineTransfer&&<div className="card-action-reveal"><div><button className="office-action" onClick={()=>onTransfer(focused,task)}>Transfer task</button></div></div>}
          {task&&employeeView&&<div className="card-action-reveal employee-card-actions"><div>
            <button className="office-action" disabled={!!active&&active.taskId!==task.id} onClick={()=>onWorkAction('timer',task,Date.now())}>{active?.taskId===task.id?'Pause':'Start'}</button>
            <button className="office-action secondary" disabled={!!active&&active.taskId!==task.id} onClick={()=>onWorkAction('done',task,Date.now())}>Done</button>
            <button className="office-action secondary" disabled={!!active} onClick={()=>onWorkAction('hours',task)}>Log progress</button>
          </div></div>}
        </article>
      })}
    {!focusNode&&<div className="network-department"><small>Department</small><strong>{department?.name??'All departments'}</strong></div>}
    {(!focusNode||focusNode==='root')&&<Root key="network-root" ref={attach('root')} className={'network-node network-root network-owner '+(self?.workload.key??'')} type="button"
      aria-pressed={employeeView?focusNode==='root':undefined}
      onClick={()=>employeeView?onFocus(focused?null:user.id):onDashboard('metrics')}>
      <CharacterAvatar userId={user.id} frustrated={employeeView&&cell(state,user.id,date,mode).key==='over'}/>
      <strong>{user.name}</strong><small>{user.role==='head'?'Head of department':user.role==='manager'?'Manager':'Employee'}</small>
      {employeeView&&officeMeetingFor(state,user.id,date)&&<small className="network-meeting">In a meeting</small>}
      {self&&<><strong className="network-owner-load" data-load={self.workload.key}>{self.workload.onLeave?'On leave':self.workload.percent+'% · '+self.workload.label}</strong>
        {!self.workload.onLeave&&<small>{self.workload.total}h committed · {self.workload.limit}h limit</small>}
        {self.activity&&<small className="network-activity" title={self.activity}>{self.activity}</small>}
        {self.alert&&self.alert!==self.workload.label&&<small className="network-stale">{self.alert}</small>}
        {transferBadge(user.id)}</>}
      {!self&&members.length>0&&<strong className="network-owner-load" data-load={overloaded?'over':'light'}>{overloaded?overloaded+' overloaded':'Within capacity'}</strong>}
      <NodeAttachment label={employeeView?(focused?'Return to network':'See today’s tasks'):'Open overview'}/>
    </Root>}
    {(!focusNode||teamExpanded)&&groupedMembers.length>0&&branch('team',teamTitle,meetingCount?meetingCount+' in a meeting':groupedMembers.length+(groupedMembers.length===1?' teammate':' teammates'),()=>onFocus(teamExpanded?null:'team'),
      {quickAction:teamExpanded?'Return to network':undefined})}
    {!focusNode&&<>
    {branch('heat','Workload heatmap',(department?.name??'All departments')+' · '+shortDate(date)+(overloaded?' · '+overloaded+' overloaded':''),onOffice,{warning:overloaded>0,count:overloaded})}
    {branch('inbox','Inbox',notifications?notifications+' to review':null,onInbox,{count:notifications})}
    {user.role!=='head'&&branch('channels','Connected channels',null,onChannels)}
    {branch('dashboard',user.role==='manager'?'Task dashboard':user.role==='head'?'Department reports':'Tasks',employeeView?shortDate(date):null,()=>onDashboard('metrics'),
      {quickAction:user.role==='head'?'View department reports':undefined})}
    {user.role!=='head'&&branch('daily','Daily digest',employeeView&&digestDue?'Not submitted':null,employeeView?onEmployeeDigest:()=>onDashboard('daily'))}
    {manager&&<button type="button" onClick={onOffice} ref={attach('manager')} className="network-node network-staff network-manager"><CharacterAvatar userId={manager.id}/><span><strong>{manager.name}</strong><small>Manager</small></span><NodeAttachment label="Open office floor"/></button>}
    {linkedDepartment&&branch('department',linkedDepartment.name,crossCount?crossCount+' pending':'Shared workload',()=>onDepartment(linkedDepartment.id))}
    {agent&&branch('agent',COPYWRITING_AGENT,agentDraftPhase(agent,now)==='review'?'Awaiting approval':'Drafting captions',()=>{
      if (employeeView&&agent.reviewer===user.id) onInbox()
      else {
        const reviewer=team.find(member=>member.id===agent.reviewer)
        if (!employeeView&&reviewer) onPerson(reviewer)
        else onOffice()
      }
    })}
    {manager&&branch('handoff','Request cross-dept handoff',null,()=>onPanel('handoff'))}
    {user.role!=='member'&&branch('weekly','Weekly summary',null,()=>onDashboard('weekly'))}
    {externalParticipants.map(member=><article key={member.id} ref={attach(member.id)} className="network-node network-staff">
      <CharacterAvatar userId={member.id}/>
      <span><strong>{member.name}</strong><small>{departmentName(departmentOf(member))}</small>{transferBadge(member.id)}</span>
    </article>)}
    </>}
    {graphStaff.filter(({member})=>teamExpanded?groupedMembers.includes(member):focusNode?member.id===focusNode:separateMembers.includes(member)).map(({member,workload:daily,activity,alert,inMeeting})=>{
      const percent=daily.onLeave?'On leave':daily.percent+'%'
      const selected = focusNode===member.id
      return <button type="button" key={member.id} ref={attach(member.id)} title={employeeView?'Open office floor':'See today’s tasks'} aria-pressed={employeeView?undefined:selected}
        onClick={()=>employeeView?onPerson(member):onFocus(selected?null:member.id)} className={'network-node '+(selected?'network-root network-focus-person ':'network-staff ')+daily.key}>
        <CharacterAvatar userId={member.id} frustrated={daily.key==='over'}/>
        <span><strong>{member.name}</strong><small className="network-person-load">{percent} · {daily.label}</small>
          {activity?<small className="network-activity" title={activity}>{activity}</small>:inMeeting&&<small className="network-meeting">In a meeting</small>}
          {alert&&alert!==daily.label&&<small className="network-stale">{alert}</small>}
          {transferBadge(member.id)}</span>
        <NodeAttachment label={employeeView?'Open schedule':selected?'Return to network':'See today’s tasks'}/>
      </button>
    })}
    {!focusNode&&pending.length>0&&<div className="network-handoff-status" role="status"><i/>
      {pending.length===1?state.users.find(member=>member.id===pending[0].fromUserId)?.name+' → '+(state.users.find(member=>member.id===pending[0].toUserId)?.name??departmentName(pending[0].toDepartmentId)):pending.length+' handoffs'} · Pending
    </div>}
  </main>
}
