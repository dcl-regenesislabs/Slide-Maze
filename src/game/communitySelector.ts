// Owns the community selector session, server request correlation, camera and transition lifecycle.
// No publication or editor state is accessed here.
import { engine, Entity, InputModifier, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion } from '@dcl/sdk/math'
import { isStateSyncronized } from '@dcl/sdk/network'
import { room } from '../shared/messages'
import { normalizeCommunityQuery, COMMUNITY_PAGE_SIZE, CommunityDetail, CommunityPage, CommunitySummary, CommunityVote, parseCommunityCode, validId, validVote } from '../shared/community'
import { cleanName } from '../shared/names'
import { Level } from './grid'
import { PREVIEW_CAMERA, PREVIEW_CENTER, PREVIEW_FOV, clearPreview, closePreviewStage, openPreviewStage, previewStatus, setPreviewWaiting, setupCommunityPreview, showPreview } from './communityPreview'
import { beginPortalTransition, portalTransition } from './portalTransition'
import { editor, session } from './session'
import { closeDialogue } from './dialogue'
import { exitTopDown } from './topDown'
import { loadCommunityLevel, resetToLobby, topDownView } from './world'

export const community = {
  items: [] as CommunitySummary[],
  index: 0,
  total: 0,
  offset: 0,
  query: '',
  draft: '',
  searchOpen: false,
  loadingPage: false,
  loadingDetail: false,
  voting: false,
  randomizing: false,
  error: '' as '' | 'page' | 'detail' | 'vote' | 'random',
  detail: null as CommunityDetail | null
}
export const selectedCommunity = () => community.items[community.index] ?? null
export const canJumpCommunity = () => !!community.detail && !!selectedLevel && community.detail.id === selectedCommunity()?.id && !community.loadingDetail && !community.randomizing && previewStatus.ready && !portalTransition.active
const TIMEOUT = 15000
let sequence = 0
type Request = { id: number; at: number; sent: boolean; send: (id: number) => void }
let pendingPage: Request | null = null
let pendingDetail: (Request & { mode: 'detail' | 'random'; expected: string; direction: number }) | null = null
let pendingVote: (Request & { levelId: string }) | null = null
let selectedLevel: Level | null = null
let camera: Entity | null = null
let ownsLock = false

function request(send: Request['send']): Request {
  return { id: ++sequence, at: Date.now(), sent: false, send }
}
function transmit(request: Request | null) {
  if (request && !request.sent && isStateSyncronized()) {
    request.sent = true
    request.at = Date.now()
    request.send(request.id)
  }
}

function freeze() {
  if (!InputModifier.has(engine.PlayerEntity)) {
    InputModifier.create(engine.PlayerEntity,{mode:InputModifier.Mode.Standard({disableAll:true})})
    ownsLock=true
  }
}
function releaseCamera() {
  if (camera !== null) {
    const main=MainCamera.getMutableOrNull(engine.CameraEntity)
    if(main?.virtualCameraEntity===camera) main.virtualCameraEntity=undefined
    engine.removeEntity(camera)
    camera=null
  }
  if (ownsLock) {
    const mode=InputModifier.getOrNull(engine.PlayerEntity)?.mode
    if(mode?.$case==='standard'&&mode.standard.disableAll) InputModifier.deleteFrom(engine.PlayerEntity)
  }
  ownsLock=false
}
function closeSelector() {
  session.communityOpen=false
  pendingPage=pendingDetail=pendingVote=null
  selectedLevel=null
  community.detail=null
  community.searchOpen=false
  closePreviewStage()
  releaseCamera()
}

export function openCommunitySelector() {
  if (session.communityOpen || !session.inLobby || editor.open) return
  closeDialogue()
  session.communityOpen=true
  session.menuOpen=false
  session.codeOpen=false
  Object.assign(community,{items:[],index:0,total:0,offset:0,query:'',draft:'',searchOpen:false,loadingPage:false,loadingDetail:false,voting:false,randomizing:false,error:'',detail:null})
  selectedLevel=null
  openPreviewStage()
  camera=engine.addEntity()
  Transform.create(camera,{position:PREVIEW_CAMERA,rotation:Quaternion.fromLookAt(PREVIEW_CAMERA,PREVIEW_CENTER)})
  VirtualCamera.create(camera,{fov:PREVIEW_FOV,defaultTransition:{transitionMode:VirtualCamera.Transition.Time(0)}})
  MainCamera.createOrReplace(engine.CameraEntity,{virtualCameraEntity:camera})
  freeze()
  requestCommunityPage('',0)
}

export function closeCommunityToLobby() {
  if(!session.communityOpen||portalTransition.active)return
  beginPortalTransition(async()=>{
    closeSelector()
    await resetToLobby()
  })
}

/** Return from a played community puzzle without exposing the editor or official level progress. */
export function returnToCommunity() {
  if(portalTransition.active)return
  beginPortalTransition(async()=>{
    const teleport=resetToLobby()
    if(topDownView.on)exitTopDown()
    await teleport
    openCommunitySelector()
  })
}

function requestCommunityPage(query: string, offset: number) {
  if (!session.communityOpen) return
  community.query=normalizeCommunityQuery(query)
  community.offset=offset
  community.items=[]
  community.index=0
  community.total=0
  community.loadingPage=true
  setPreviewWaiting(true)
  community.loadingDetail=false
  community.randomizing=false
  community.error=''
  selectedLevel=null
  community.detail=null
  pendingDetail=null
  const q=community.query
  pendingPage=request(id=>room.send('requestCommunityPage',{request:id,query:q,offset}))
  transmit(pendingPage)
}
export function openCommunitySearch() {
  if(portalTransition.active||community.randomizing)return
  community.draft=community.query
  community.searchOpen=true
}
export function closeCommunitySearch() {community.searchOpen=false}
export function submitCommunitySearch(value=community.draft) {
  community.searchOpen=false
  requestCommunityPage(value,0)
}
export function showTopCommunity() {requestCommunityPage('',0)}

function requestDetail(direction: number) {
  const selected=selectedCommunity()
  if(!selected)return
  selectedLevel=null
  community.detail=null
  community.loadingDetail=true
  setPreviewWaiting(true)
  community.error=''
  pendingDetail={...request(id=>room.send('requestCommunityLevel',{request:id,id:selected.id})), mode:'detail',expected:selected.id,direction}
  transmit(pendingDetail)
}
export function cycleCommunity(direction: -1 | 1) {
  if(community.loadingPage||community.loadingDetail||community.randomizing||community.searchOpen||portalTransition.active||(!previewStatus.ready&&community.error!=='detail')||community.items.length<2)return
  community.index=(community.index+direction+community.items.length)%community.items.length
  requestDetail(direction)
}
export function communityPageStep(direction: -1|1) {
  const offset=community.offset+direction*COMMUNITY_PAGE_SIZE
  if(community.loadingPage||community.randomizing||offset<0||offset>=community.total)return
  requestCommunityPage(community.query,offset)
}
export function retryCommunity() {
  if(community.error==='page')requestCommunityPage(community.query,community.offset)
  else if(community.error==='detail')requestDetail(0)
  else community.error=''
}

function play(level: Level, id: string) {
  if(!session.communityOpen||portalTransition.active)return
  beginPortalTransition(async()=>{
    closeSelector()
    await loadCommunityLevel(level,id)
  })
}
export function jumpCommunity() {
  if(canJumpCommunity()&&selectedLevel&&community.detail)play(selectedLevel,community.detail.id)
}
export function randomCommunity() {
  if(!session.communityOpen||community.loadingPage||community.loadingDetail||community.randomizing||community.searchOpen||portalTransition.active)return
  const exclude=selectedCommunity()?.id??''
  community.randomizing=true
  setPreviewWaiting(true)
  community.error=''
  pendingDetail={...request(id=>room.send('requestRandomCommunity',{request:id,exclude})),mode:'random',expected:'',direction:0}
  transmit(pendingDetail)
}
export function voteCommunity(vote: -1|1) {
  const selected=selectedCommunity()
  if(!selected||community.voting||community.loadingPage||community.loadingDetail||community.randomizing||community.searchOpen||portalTransition.active)return
  const value:CommunityVote=selected.vote===vote?0:vote
  community.voting=true
  community.error=''
  pendingVote={...request(id=>room.send('voteCommunity',{request:id,id:selected.id,vote:value})),levelId:selected.id}
  transmit(pendingVote)
}

function validSummary(raw: unknown): CommunitySummary {
  const r=raw as CommunitySummary
  if(!r||!validId(r.id)||typeof r.name!=='string'||typeof r.author!=='string'||!Number.isSafeInteger(r.likes)||r.likes<0||!Number.isSafeInteger(r.dislikes)||r.dislikes<0||!validVote(r.vote))throw Error('Invalid community summary')
  return {...r,name:cleanName(r.name),author:cleanName(r.author)}
}
function decodeDetail(json:string): {detail:CommunityDetail;level:Level} {
  const raw=JSON.parse(json) as CommunityDetail
  const summary=validSummary(raw)
  const level=parseCommunityCode(summary.name,raw.code)
  return {detail:{...summary,code:raw.code},level}
}
function replaceSummary(summary:CommunitySummary) {
  const i=community.items.findIndex(x=>x.id===summary.id)
  if(i>=0)community.items[i]=summary
}
function expire(p:Request|null){return p!==null&&Date.now()-p.at>TIMEOUT}

export function setupCommunitySelector() {
  setupCommunityPreview()
  room.onMessage('communityPage',data=>{
    if(!session.communityOpen||pendingPage?.id!==data.request)return
    pendingPage=null
    community.loadingPage=false
    try{
      if(!data.ok)throw Error('Page unavailable')
      const page=JSON.parse(data.json) as CommunityPage
      if(!Array.isArray(page.items)||page.items.length>COMMUNITY_PAGE_SIZE||!Number.isSafeInteger(page.offset)||page.offset<0||!Number.isSafeInteger(page.total)||page.total<0)throw Error('Invalid page')
      community.items=page.items.map(validSummary)
      community.offset=page.offset
      community.total=page.total
      community.index=0
      if(community.items.length)requestDetail(0)
      else clearPreview()
    }catch{community.error='page';setPreviewWaiting(false)}
  })
  room.onMessage('communityLevel',data=>{
    if(!session.communityOpen||pendingDetail?.id!==data.request)return
    const p=pendingDetail
    pendingDetail=null
    community.randomizing=false
    community.loadingDetail=false
    try{
      if(!data.ok)throw Error('Level unavailable')
      const {detail,level}=decodeDetail(data.json)
      if(p.mode==='random'){play(level,detail.id);return}
      if(detail.id!==p.expected||detail.id!==selectedCommunity()?.id)throw Error('Wrong level')
      replaceSummary(detail)
      community.detail=detail
      selectedLevel=level
      showPreview(level,p.direction)
    }catch{community.error=p.mode;setPreviewWaiting(false)}
  })
  room.onMessage('communityVote',data=>{
    if(!session.communityOpen||pendingVote?.id!==data.request)return
    const target=pendingVote.levelId
    pendingVote=null
    community.voting=false
    try{
      if(!data.ok)throw Error('Vote unavailable')
      const {detail}=decodeDetail(data.json)
      if(detail.id!==target)throw Error('Wrong vote')
      replaceSummary(detail)
      if(community.detail?.id===detail.id)community.detail=detail
    }catch{community.error='vote'}
  })
  engine.addSystem(()=>{
    if(!session.communityOpen)return
    freeze()
    transmit(pendingPage);transmit(pendingDetail);transmit(pendingVote)
    if(expire(pendingPage)){pendingPage=null;community.loadingPage=false;community.error='page';setPreviewWaiting(false)}
    if(expire(pendingDetail)){
      const mode=pendingDetail!.mode
      pendingDetail=null;community.loadingDetail=false;community.randomizing=false;community.error=mode;setPreviewWaiting(false)
    }
    if(expire(pendingVote)){pendingVote=null;community.voting=false;community.error='vote'}
  },5,'sm-community-selector')
}
