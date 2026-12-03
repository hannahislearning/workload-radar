import { taskSkill } from './store.js'

export const departments = [
  { id:'marketing', name:'Marketing', manager:'aina', managerId:'aina', color:'#dfc494' },
  { id:'it', name:'IT', manager:'sara', managerId:'sara', color:'#acd4c6' },
]

export const skillLabels = {
  operations:'General operations', vendor:'Supplier coordination', reporting:'Reporting',
  compliance:'Compliance', web:'Website support', design:'Design', frontend:'Frontend', backend:'Backend', qa:'QA',
  database:'Data management', engineering:'Engineering', planning:'Planning', client:'Customer support',
  leadership:'Team leadership', hosting:'Live hosting', social:'Social media', content:'Content creation',
}

const roster = [
  { id:'aina',name:'Ms Aina',role:'manager',departmentId:'marketing',skills:['leadership','operations'] },
  { id:'nadia',name:'Nadia',role:'member',departmentId:'marketing',skills:['hosting','social','client','content','planning','reporting'] },
  { id:'lina',name:'Farah',role:'member',departmentId:'marketing',skills:['design','web','client'] },
  { id:'sara',name:'Mr Raj',role:'manager',departmentId:'it',skills:['leadership','engineering'] },
  { id:'kumar',name:'Kumar',role:'member',departmentId:'it',skills:['backend','vendor','reporting','compliance'] },
  { id:'hafiz',name:'Hafiz',role:'member',departmentId:'it',skills:['frontend','database','engineering','operations'] },
  { id:'meiling',name:'Mei Ling',role:'member',departmentId:'it',skills:['qa','web','vendor','design'],secondarySkills:['frontend'] },
  { id:'salma',name:'Ms Salma',role:'head',skills:['leadership','planning'] },
]

const scenario = [
  { id:'ops-carryover',owner:'hafiz',name:'File the equipment inventory',source:'plan',skill:'operations',hours:1,deadline:'2026-11-20',scheduledDate:'2026-11-20',progress:50 },
  { id:'ops-briefing',owner:'june',name:'Send the weekly briefing',source:'plan',skill:'reporting',hours:2,deadline:'2026-11-24',scheduledDate:'2026-11-24',progress:100 },
  { id:'service-brief',owner:'arif',name:'Reply to customer requests',source:'plan',skill:'client',hours:3,deadline:'2026-11-23',progress:35 },
  { id:'service-insights',owner:'arif',name:'Summarize customer feedback',source:'slack',skill:'reporting',hours:2,deadline:'2026-11-25',progress:100 },
  { id:'service-site',owner:'lina',name:'Update the help page',source:'teams',skill:'web',hours:4,deadline:'2026-11-27',progress:20 },
  { id:'service-faq',owner:'lina',name:'Review support questions',source:'plan',skill:'client',hours:2,deadline:'2026-11-24',progress:0 },
  { id:'marketing-landing-price',owner:'nadia',name:"Update the landing page price for Friday's live sale",source:'plan',skill:'frontend',hours:2,
    deadline:'2026-11-27',deadlineTime:'10:00',scheduledDate:'2026-11-26',progress:0 },
  { id:'it-frontend-launch',owner:'hafiz',name:'Finish the checkout interface',source:'plan',skill:'frontend',hours:9,
    deadline:'2026-11-26',scheduledDate:'2026-11-26',progress:0 },
  { id:'marketing-tracking',owner:'arif',name:'Check storefront tracking',source:'plan',skill:'frontend',hours:1,
    deadline:'2026-11-30',scheduledDate:'2026-11-30',progress:0 },
]

export const departmentOf = user=>user?.departmentId ?? user?.department ?? (user?.role==='head'?null:'marketing')
export const departmentName = id=>departments.find(item=>item.id===id)?.name ?? id
export const departmentMembers = (state,id)=>state.users.filter(user=>user.role==='member'&&(!id||id==='all'||departmentOf(user)===id))
export const mayManage = (actor,owner)=>actor?.role==='manager'&&owner?.role==='member'&&departmentOf(actor)===departmentOf(owner)
export const skillLevel = (user,skill)=>user?.skills?.includes(skill)?'primary':user?.secondarySkills?.includes(skill)?'backup':null
export const taskDepartment = (state,task)=>task.departmentId??departmentOf(state.users.find(user=>user.id===task.owner))

export function withDepartments(state) {
  const seeded = seedDepartments(state)
  const base = seeded.users.some(user=>user.id==='sofia') ? { ...seeded,
    users:seeded.users.filter(user=>user.id!=='sofia'),
    tasks:seeded.tasks.map(task=>task.owner==='sofia'?{ ...task,owner:'aaron' }:task),
  } : seeded
  const extras = [
    { id:'aaron',name:'Aaron',departmentId:'it' },
    { id:'amira',name:'Amira',departmentId:'marketing' }, { id:'ben',name:'Ben',departmentId:'marketing' },
  ]
  const history = [
    { id:'dashboard-it-audit',owner:'kumar',name:'Archive completed supplier checks',hours:3,progress:100 },
    { id:'dashboard-it-guide',owner:'aaron',name:'Publish the device setup guide',hours:2,progress:100 },
    { id:'dashboard-it-inventory',owner:'aaron',name:'Update the device inventory',hours:3,progress:50 },
    { id:'dashboard-marketing-copy',owner:'amira',name:'Review last week’s newsletter',hours:3,progress:100 },
    { id:'dashboard-marketing-assets',owner:'ben',name:'Organize campaign assets',hours:3,progress:60 },
    { id:'demo-marketing-handoff',owner:'nadia',name:'Fix the campaign signup form',hours:2,progress:0,skill:'frontend' },
  ]
  const departmentsState = base.expandedDemoRoster ? base : { ...base, expandedDemoRoster:true,
    users:[...base.users,...extras.map(user=>({ ...user,role:'member',dailyLimit:8,skills:[],secondarySkills:[],demoOnly:true }))],
    tasks:[...base.tasks,...history.map(task=>({ status:'approved', source:'plan',
      deadline:'2026-11-24',scheduledDate:'2026-11-23',...task,
      departmentId:departmentOf([...base.users,...extras].find(user=>user.id===task.owner)),requiredSkill:task.skill??'operations' }))],
  }
  if (departmentsState.compactDemoRoster) return departmentsState
  const marketingOwner = id=>id==='arif'||id==='june'?'nadia':id
  const nadiaSkills = roster.find(user=>user.id==='nadia').skills
  return { ...departmentsState,compactDemoRoster:true,
    users:departmentsState.users.filter(user=>marketingOwner(user.id)===user.id)
      .map(user=>user.id==='nadia'?{ ...user,skills:[...new Set([...user.skills,...nadiaSkills])] }:user),
    tasks:departmentsState.tasks.map(task=>({ ...task,owner:marketingOwner(task.owner) })),
    meetings:departmentsState.meetings.map(meeting=>({ ...meeting,owner:meeting.id==='office-june-planning'?'lina':marketingOwner(meeting.owner) })),
    leave:departmentsState.leave.filter(item=>marketingOwner(item.owner)===item.owner),
    moveRequests:departmentsState.moveRequests.filter(request=>!['office-seed-transfer','office-seed-cross'].includes(request.id))
      .map(request=>({ ...request,fromUserId:marketingOwner(request.fromUserId),toUserId:marketingOwner(request.toUserId) }))
      .filter(request=>request.state!=='pending'||request.fromUserId!==request.toUserId),
  }
}

function seedDepartments(state) {
  if (state.marketingItSeed) return state
  const users = roster.map(profile=>({ ...state.users.find(user=>user.id===profile.id), ...profile,
    department:profile.departmentId, dailyLimit:8, secondarySkills:profile.secondarySkills??[] }))
  const tasks = [...state.tasks,...scenario.filter(task=>!state.tasks.some(item=>item.id===task.id))]
    .map(task=>({ status:'approved',...task,requiredSkill:taskSkill(task),
      departmentId:task.requestedFromDepartmentId??departmentOf(users.find(user=>user.id===task.owner)) }))
  const moveRequests = state.moveRequests.map(request=>{
    const fromDepartmentId = departmentOf(users.find(user=>user.id===request.fromUserId))
    const toDepartmentId = departmentOf(users.find(user=>user.id===request.toUserId))
    if (request.id==='office-seed-transfer') return { ...request,type:'internal',requestedBy:'aina',fromDepartmentId:'marketing',toDepartmentId:'marketing',status:request.state==='approved'?'accepted':request.state }
    if (request.type) return request
    if (fromDepartmentId===toDepartmentId) return { ...request,type:'internal',fromDepartmentId,toDepartmentId,
      status:request.state==='approved'?'accepted':request.state }
    if (request.state!=='pending') return request
    const receivingManager=departments.find(item=>item.id===toDepartmentId)?.managerId
    if (!receivingManager) return request
    return { ...request,type:'cross_department',fromDepartmentId,toDepartmentId,receivingManager,
      toUserId:null,status:'pending_target_manager',managerApproval:undefined,revision:0,events:[] }
  })
  return { ...state,departmentSeed:true,marketingItSeed:true,users,tasks,moveRequests,transferRecipientIds:undefined }
}
