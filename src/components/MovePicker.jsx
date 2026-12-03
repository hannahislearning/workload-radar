import { sendMove } from '../lib/transfers.js'
import { skillLabels } from '../lib/departments.js'
import { canDraftWithAgent, COPYWRITING_AGENT, startAgentDraft, teamTransferCandidates } from '../lib/agentDrafts.js'
import { shortDate, candidateDetail, workLabel } from '../lib/format.js'

export default function MovePicker({ state, update, headingRef }) {
  const pick = state.movePicker
  if (!pick) return null
  const task = state.tasks.find((t) => t.id === pick.taskId)
  if (!task) return null
  const from = state.users.find((u) => u.id === task.owner)
  const candidates = teamTransferCandidates(state,task,pick.date)
  const agent = canDraftWithAgent(state,task,pick.date,candidates)
  function close() { update((s) => ({ ...s, movePicker: null })) }
  function choose(id) {
    update(current => sendMove(current, task.id, id, pick.date))
  }
  return (
    <div className="drawer-picker" aria-labelledby="transfer-picker-title">
      <h4 id="transfer-picker-title" ref={headingRef} tabIndex={-1}>Move “{workLabel(task.name)}”</h4>
      <p className="muted">Currently with {from.name}, due {shortDate(task.deadline)}.</p>
      {candidates.length>0?<ul className="picker-list">
        {candidates.map((candidate) => (
          <li key={candidate.user.id}>
            <div className="transfer-candidate-header"><div><strong>{candidate.user.name}</strong><span>{candidate.free}h free · {skillLabels[candidate.skill]??candidate.skill}</span></div>
              {candidate.user.id === pick.suggestion && <span className="pill ai">Suggested</span>}
            </div>
            <p className="muted" title={candidateDetail(candidate)}>{candidate.fits ? candidate.recentOverload+' recent overload days' : 'Exceeds available capacity'}</p>
            <div className="transfer-preview"><strong>{pick.date ? shortDate(pick.date) : 'Work day'} workload</strong>
              {candidate.preview.map(({before,after},index)=><div className="transfer-load-row" key={index}><span>{index ? candidate.user.name : from.name}</span><span>{before.total}h → <b>{after.total}h</b> · {after.label}</span></div>)}
            </div>
            {candidate.fits&&<button type="button" className="office-action" onClick={() => choose(candidate.user.id)}>Ask {candidate.user.name}</button>}
          </li>
        ))}
      </ul>:<p className="muted transfer-empty">No teammates have the required skill.</p>}
      {agent&&<article className="office-recommendation agent-recommendation"><small>AI RECOMMENDS</small><strong>{COPYWRITING_AGENT}</strong>
        <p>Drafts the English and Malay captions for {from.name} to review and approve.</p>
        <button type="button" className="office-action" onClick={()=>update(current=>startAgentDraft(current,task.id,pick.date))}>Start caption draft</button>
      </article>}
      <button type="button" className="btn ghost" onClick={close}>Cancel transfer</button>
    </div>
  )
}
