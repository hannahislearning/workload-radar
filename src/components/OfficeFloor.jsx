
import { workloadBreakdown } from '../lib/store.js'
import { officeMeetingFor, personStatus } from '../lib/officeFlow.js'

import { departmentMembers, departmentOf } from '../lib/departments.js'
import { pendingAt } from '../lib/transfers.js'
import { workLabel } from '../lib/format.js'
import { agentDraftPhase, COPYWRITING_AGENT } from '../lib/agentDrafts.js'
import PixelRobot from './PixelRobot.jsx'

const profiles = {
  nadia: { role:'Live host', shirt:'#b67c94', hair:'#503240', skin:'#d99c77' },
  arif: { role:'Social media manager', shirt:'#d19248', hair:'#29242c', skin:'#c88c66' },
  lina: { role:'Graphic designer', shirt:'#558bb4', hair:'#68392b', skin:'#edb387' },
  kumar: { role: 'Backend', shirt: '#647ddd', hair: '#3e2930', skin: '#dfa57a' },
  june: { role: 'Content creator', shirt: '#d98471', hair: '#733f31', skin: '#f0bc90' },
  meiling: { role: 'QA', shirt: '#9684e6', hair: '#342c43', skin: '#f0bb91' },
  hafiz: { role: 'Frontend', shirt: '#5da8a0', hair: '#352a28', skin: '#b77a54' },
  aaron:{ role:'IT support',shirt:'#b59a64',hair:'#342b32',skin:'#d9a77e' },
  amira:{ role:'Campaign support',shirt:'#aa6e7c',hair:'#382a32',skin:'#b97c59' },
  ben:{ role:'Campaign support',shirt:'#669e79',hair:'#624039',skin:'#edba95' },
}
const managerProfile = { shirt: '#61765d', hair: '#272e32', skin: '#d79e76' }

function Desk({ helper }) {
  return <span className="employee-desk" aria-hidden="true">
    <i className="desk-screen"/><i className="desk-keyboard"/><i className="desk-mug"/><i className="desk-notes"/>
    {helper && <span className="desk-helper" title={helper}><PixelRobot/></span>}
  </span>
}

function Character({ working = false, frustrated = false }) {
  return <span className={`pixel-person${working ? ' is-working' : ''}${frustrated ? ' is-frustrated' : ''}`} aria-hidden="true">
    <i className="pixel-hair"/><i className="pixel-face"/><i className="pixel-eyes"/><i className="pixel-shirt"/><i className="pixel-feet"/>
    {frustrated && <><i className="pixel-frown"/><i className="pixel-stress"/></>}
  </span>
}

export function CharacterAvatar({ userId, frustrated = false }) {
  const profile = profiles[userId] ?? managerProfile
  return <span className="character-avatar" aria-hidden="true"
    style={{ '--shirt':profile.shirt, '--hair':profile.hair, '--skin':profile.skin }}>
    <Character frustrated={frustrated}/>
  </span>
}

function Station({ state, user, date, mode, now, meeting, selected, onSelect, bubble, canInspect, helper }) {
  const profile = profiles[user.id]
  const { workload:summary, activity:ongoing } = personStatus(state,user.id,date,mode,now)
  const percent = summary.onLeave ? null : summary.percent
  const activity = canInspect && ongoing
  const waiting = [...new Set(pendingAt(state,user.id,date,mode))]
  const line = percent === null ? 'On leave' : summary.label + ' workload · ' + percent + '%'
  return <div className={'office-station' + (meeting ? ' meeting-station' : '') + ' zone-' + (summary.key === 'free' ? 'light' : summary.key)}>
    {bubble?.owner === user.id && <button type="button" className="office-speech" onClick={bubble.onClick}>{bubble.label}</button>}
    <button type="button" className={'employee-unit' + (selected === user.id ? ' selected' : '') + (waiting.length ? ' pending' : '')}
      style={{ '--shirt':profile.shirt, '--hair':profile.hair, '--skin':profile.skin }}
      aria-disabled={!canInspect||undefined} aria-label={user.name + ', ' + line + (meeting && canInspect ? ', in meeting: ' + workLabel(meeting.name) : activity ? ', working on ' + activity : '') + (helper ? ', ' + helper : '')}
      onClick={() => { if (canInspect) onSelect(user) }}>
      <span className="employee-tooltip"><strong>{user.name}</strong><small>{profile.role}</small><b>{line}</b>
        {canInspect&&<span>{workloadBreakdown(state,user.id,date,mode)}</span>}
        {meeting&&canInspect&&<span>In meeting · {workLabel(meeting.name)} · {meeting.hours}h</span>}
        {activity && <span>Working on {activity}</span>}
        {helper && <span>{helper}</span>}</span>
      {!meeting && <Desk helper={helper}/>}
      <Character working={Boolean(activity)} frustrated={summary.key === 'over'}/>
      <span className="employee-name">{user.name}<i className={activity ? 'active-dot' : ''}/></span>
      <span className="employee-load">{percent === null ? 'Leave' : percent + '%'}</span>
      {waiting.length>0 && <span className="employee-meeting-badge">Waiting for {waiting.join(', ')}</span>}
      {meeting && <span className="employee-meeting-badge">In meeting · {meeting.hours}h</span>}
    </button>
  </div>
}

export default function OfficeFloor({ state, date, mode, now, selected, onSelect, bubble, department, onManager }) {
  const manager = state.users.find(user => user.id === department.manager)
  const staff = departmentMembers(state,department.id)
  const meetingFor = user => officeMeetingFor(state,user.id,date)
  const attendees = staff.filter(user => meetingFor(user))
  const viewer=state.users.find(user=>user.id===state.currentUserId)
  const canInspect = user=>viewer.role==='head'||(viewer.role==='manager'?departmentOf(viewer)===department.id:viewer.id===user.id)
  const helpers = new Map(Object.values(state.agentDrafts??{})
    .filter(run=>run.status==='drafting'&&run.departmentId===department.id)
    .map(run=>[run.reviewer,COPYWRITING_AGENT+(agentDraftPhase(run,now)==='review'?' awaiting approval':' drafting captions')]))
  const stationProps = { state, date, mode, now, selected, onSelect, bubble }
  return <div className="office-floor" aria-label="2D department floor plan">
    <div className="floor-windows" aria-hidden="true"><i/><i/><i/><i/></div>
    <div className="office-room operations-room" role="group" aria-label={department.name}>
      <div className="room-title"><span/>{department.name}</div>
      <div className="room-fixtures" aria-hidden="true"><i className="office-shelf"/><i className="office-wall-print"/></div>
      <div className="room-desks">
        {staff.map(user => meetingFor(user)
          ? <div className="vacant-station" key={user.id}><Desk helper={helpers.get(user.id)}/><span>{user.name}’s desk</span></div>
          : <Station key={user.id} user={user} helper={helpers.get(user.id)} canInspect={canInspect(user)} {...stationProps}/>)}
      </div>
    </div>
    <div className="office-hall" aria-hidden="true"><span className="floor-plant">✿</span><span className="floor-rug"/><span className="floor-plant">✿</span></div>
    <div className="office-shared">
      <div className="office-meeting-room" role="group" aria-label="Meeting room">
        <div className="room-title"><span/>Meeting room</div>
        <div className="meeting-layout"><div className="meeting-furniture" aria-hidden="true">
          <i className="meeting-chair"/><i className="meeting-chair"/><i className="meeting-table"/><i className="meeting-chair"/><i className="meeting-chair"/>
        </div><div className="meeting-seats">
          {attendees.map(user => <Station key={user.id} user={user} helper={helpers.get(user.id)} canInspect={canInspect(user)} meeting={meetingFor(user)} {...stationProps}/>)}
        </div></div>
      </div>
      <div className="office-manager-room" role="group" aria-label="Manager’s office">
        <div className="room-title"><span/>Manager’s office</div>
        <div className="manager-workstation">
          <i className="office-shelf" aria-hidden="true"/>
          {onManager ? <button type="button" className="manager-seat manager-seat-button" aria-label="Open Manager overview" onClick={onManager}>
            <Desk/><CharacterAvatar userId={manager.id}/><span className="employee-name">{manager.name}</span>
          </button> : <div className="manager-seat"><Desk/><CharacterAvatar userId={manager.id}/><span className="employee-name">{manager.name}</span></div>}
          <span className="floor-plant" aria-hidden="true">✿</span>
        </div>
      </div>
    </div>
  </div>
}
