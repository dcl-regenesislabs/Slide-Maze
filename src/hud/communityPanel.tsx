import ReactEcs, { Input, Label, UiEntity } from '@dcl/sdk/react-ecs'
import { community, canJumpCommunity, closeCommunitySearch, closeCommunityToLobby, communityNeighbor, communityVoteFailed, cycleCommunity, jumpCommunity,
  openCommunitySearch, randomCommunity, retryCommunity, selectedCommunity, showTopCommunity, submitCommunitySearch, voteCommunity } from '../game/communitySelector'
import { COMMUNITY_MAX_QUERY, CommunitySummary } from '../shared/community'
import { t } from '../i18n'
import { portalTransition } from '../game/portalTransition'
import { previewStatus } from '../game/communityPreview'
import { BTN, Img, NineBg } from './sprites'
import { Card, OutlineLabel, PAL, PillButton, btnState, hover, press } from './theme'
import { mobile } from './platform'

// The cinematic has its own moderate phone scale: touch targets stay accessible, but the board remains central.
const S=(n:number)=>Math.round(n*(mobile()?1.22:1.08))
const FS=(n:number)=>Math.max(mobile()?20:15,S(n))
const short=(s:string,n:number)=>{
  const chars=Array.from(s)
  return chars.length>n?chars.slice(0,n-1).join('')+'…':s
}
const voteCount=(n:number)=>n>9999?Math.floor(n/1000)+'k':String(n)
const footerLayout=()=>{
  const pad=S(10),nameH=S(29),metaH=S(23),actionH=S(47),gap=S(6)
  return {pad,nameH,metaH,actionH,gap,height:pad*2+nameH+metaH+gap+actionH}
}

/** Same pill kit as Options, with original custom icon artwork rather than system glyphs. */
const IconPill = (props: { id:string; icon:string; w:number; h:number; count?:number; accent?:boolean; disabled?:boolean; onClick:()=>void }) => {
  const st=btnState(props.id,props.disabled)
  const file=st==='disabled'?'buttons/btn_secondary_disabled.png':`buttons/btn_${props.accent?'primary':'secondary'}_${st}.png`
  const u=props.h/66
  return (
    <UiEntity uiTransform={{width:props.w,height:props.h,justifyContent:'center',alignItems:'center',pointerFilter:'block'}}
      onMouseDown={()=>{if(!props.disabled){press(props.id);props.onClick()}}} {...hover(props.id)}>
      {/* The disabled texture is already grey. Keep the overlapping nine-slice pieces opaque:
          fading the whole button makes their two vertical joins visible on both desktop and mobile. */}
      <NineBg file={file} geo={BTN} l={39} r={39} t={0} b={0} u={u}/>
      <UiEntity uiTransform={{width:'100%',height:'100%',position:{top:st==='pressed'?Math.round(4*u):-Math.round(u)},flexDirection:'row',justifyContent:'center',alignItems:'center',pointerFilter:'none',opacity:props.disabled ? .65 : 1}}>
        <Img file={`icons/icon_${props.icon}.png`} h={Math.round(props.h*.67)}/>
        {props.count!==undefined&&<OutlineLabel value={voteCount(props.count)} width={Math.max(S(42),props.w-Math.round(props.h*.67)-S(12))} height={props.h} fontSize={FS(18)} color={PAL.text}/>}
      </UiEntity>
    </UiEntity>
  )
}
const VoteButtons = (props: { id: string; item: CommunitySummary | null; disabled: boolean }) => (
  <UiEntity uiTransform={{flexDirection:'row',alignItems:'center',pointerFilter:'none'}}>
    <IconPill id={props.id+'-like'} icon="community_like" w={S(112)} h={S(44)} count={props.item?.likes??0}
      accent={props.item?.vote===1} disabled={props.disabled} onClick={()=>voteCommunity(1)}/>
    <UiEntity uiTransform={{width:S(16),pointerFilter:'none'}}/>
    <IconPill id={props.id+'-dislike'} icon="community_dislike" w={S(112)} h={S(44)} count={props.item?.dislikes??0}
      accent={props.item?.vote===-1} disabled={props.disabled} onClick={()=>voteCommunity(-1)}/>
  </UiEntity>
)

export const CommunityCompletionVote = ({ item }: { item: CommunitySummary }) => {
  const failed = communityVoteFailed(item.id)
  const label = failed ? 'community.voteError' : community.voting ? 'community.voting' : 'community.rateLevel'
  return (
    <UiEntity uiTransform={{width:'100%',height:S(81),flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
      <OutlineLabel value={t(label)} width="100%" height={S(26)} fontSize={FS(16)} color={failed?PAL.bad:PAL.dim}/>
      <VoteButtons id="community-completion" item={item} disabled={community.voting||portalTransition.active}/>
    </UiEntity>
  )
}

const LabeledIcon = (props:{id:string;icon:string;label:string;onClick:()=>void;disabled?:boolean})=>(
  <UiEntity uiTransform={{width:S(92),height:S(79),flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
    <IconPill id={props.id} icon={props.icon} w={S(65)} h={S(50)} onClick={props.onClick} disabled={props.disabled}/>
    <UiEntity uiTransform={{height:S(7),pointerFilter:'none'}}/>
    <OutlineLabel value={props.label} width="100%" height={S(22)} fontSize={FS(15)} color={PAL.dim}/>
  </UiEntity>
)
const BusyMessage = (props:{text:string;retry?:boolean})=>(
  <UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0},width:'100%',height:'100%',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
    <Card width={S(420)} height={props.retry?S(124):S(94)} pad={S(12)} block>
      <Label value={props.text} color={PAL.text} fontSize={FS(22)} textAlign="middle-center" textWrap="wrap" uiTransform={{width:'100%',height:S(52)}}/>
      {props.retry&&<PillButton id="community-retry" label={t('community.retry')} width={S(140)} height={S(40)} onClick={retryCommunity}/>}
    </Card>
  </UiEntity>
)

const SearchPanel = ()=>(
  <UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0,right:0,bottom:0},flexDirection:'column',justifyContent:mobile()?'flex-start':'center',alignItems:'center',padding:{top:mobile()?S(18):0},pointerFilter:'block'}}
    uiBackground={{color:{r:0,g:0,b:0,a:.70}}}>
    <Card width={S(490)} height={S(208)} pad={S(12)} block>
      <OutlineLabel value={t('community.search')} color={PAL.amber} fontSize={FS(26)} width="100%" height={S(34)}/>
      <Label value={t('community.searchHint')} color={PAL.text} fontSize={FS(16)} textAlign="middle-center" textWrap="wrap" uiTransform={{width:'100%',height:S(35)}}/>
      <Input placeholder={t('community.searchPlaceholder')} value={community.draft} color={PAL.text} placeholderColor={PAL.dim} fontSize={FS(22)}
        onChange={v=>{community.draft=v.slice(0,COMMUNITY_MAX_QUERY)}} onSubmit={v=>submitCommunitySearch(v)}
        uiTransform={{width:'100%',height:S(44),margin:{top:S(5),bottom:S(12)}}} uiBackground={{color:PAL.outline}}/>
      <UiEntity uiTransform={{width:'100%',height:S(48),flexDirection:'row',alignItems:'center',justifyContent:'center',pointerFilter:'none'}}>
        <PillButton id="community-search-submit" label={t('community.search')} accent width={S(150)} height={S(44)} onClick={()=>submitCommunitySearch()} margin={{right:S(10)}}/>
        <PillButton id="community-search-cancel" label={t('common.close')} danger width={S(140)} height={S(44)} onClick={closeCommunitySearch}/>
      </UiEntity>
    </Card>
  </UiEntity>
)

const Arrow = (props:{direction:-1|1})=>{
  const left=props.direction===-1
  const item=communityNeighbor(props.direction)
  const disabled=community.total<2||!selectedCommunity()||community.loadingPage||community.loadingDetail||community.randomizing||portalTransition.active||(!previewStatus.ready&&community.error!=='detail')
  return (
    <UiEntity uiTransform={{positionType:'absolute',position:{top:'43%',...(left?{left:mobile()?'7%':'15%'}:{right:mobile()?'7%':'15%'})},width:S(180),height:S(120),flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
      <IconPill id={left?'community-prev':'community-next'} icon={left?'chevron_left':'chevron_right'} w={S(80)} h={S(60)} disabled={disabled} onClick={()=>cycleCommunity(props.direction)}/>
      {item&&<UiEntity uiTransform={{width:'100%',height:S(36),margin:{top:S(10)},pointerFilter:'none'}}><Label value={short(item.name,22)} fontSize={FS(15)} color={PAL.dim} textAlign="middle-center" textWrap="wrap" uiTransform={{width:'100%',height:'100%'}}/></UiEntity>}
    </UiEntity>
  )
}

const Footer = ()=>{
  const item=selectedCommunity()
  const loading=community.loadingPage||community.loadingDetail||community.randomizing||portalTransition.active||!previewStatus.ready
  const canVote=!!item&&!loading&&!community.voting
  const canJump=canJumpCommunity()
  const {pad,nameH,metaH,actionH,gap,height}=footerLayout()
  return (
    <UiEntity uiTransform={{positionType:'absolute',position:{bottom:S(16),left:0},width:'100%',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
      <Card width={S(596)} height={height} pad={pad} justify="flex-start" block>
        <OutlineLabel value={item?short(item.name,30):t('community.noSelection')} color={PAL.text} fontSize={FS(25)} width="100%" height={nameH}/>
        <OutlineLabel value={item?t('community.by',{author:short(item.author,22)})+'   •   '+(community.offset+community.index+1)+' / '+community.total:''}
          color={PAL.dim} fontSize={FS(16)} width="100%" height={metaH}/>
        <UiEntity uiTransform={{width:'100%',height:actionH,margin:{top:gap},flexDirection:'row',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
          <VoteButtons id="community" item={item} disabled={!canVote}/>
          <UiEntity uiTransform={{width:S(26),height:actionH,pointerFilter:'none'}}/>
          <UiEntity uiTransform={{height:actionH,opacity:canJump?1:.60,pointerFilter:'none',justifyContent:'center'}}>
            <PillButton id="community-jump" label={t('community.jump')} sprite="buttons_labeled/btn_community_jump" accent width={S(172)} height={S(46)} disabled={!canJump} onClick={jumpCommunity}/>
          </UiEntity>
        </UiEntity>
      </Card>
    </UiEntity>
  )
}

export const CommunitySelectorUI = ()=>{
  // Give the search modal its own layout. Keeping the other HUD mounted can
  // cause overlap/reflow when the mobile keyboard shrinks the visible area.
  if(community.searchOpen)return (
    <UiEntity uiTransform={{width:'100%',height:'100%',pointerFilter:'none'}}><SearchPanel/></UiEntity>
  )
  const busy=community.loadingPage||community.loadingDetail||community.randomizing||portalTransition.active
  const item=selectedCommunity()
  const voteFailed=communityVoteFailed(item?.id)
  // Keep the 3D board visible while changing puzzles; only errors and an empty catalog need a modal.
  const message=community.error==='page'?t('community.pageError'):
    community.error==='detail'?t('community.detailError'):
    !busy&&!item?t(community.query?'community.noResults':'community.empty'):''
  const waiting=!previewStatus.visible&&(community.loadingPage||community.loadingDetail)
  return (
    <UiEntity uiTransform={{width:'100%',height:'100%',pointerFilter:'none'}}>
      {/* Center the title on the preview, not on a flex row that includes the action buttons.
          The upper-left Explorer controls remain untouched. */}
      <UiEntity uiTransform={{positionType:'absolute',position:{top:S(17),left:0},width:'100%',flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
        <Img file="text/title_community.png" h={S(mobile()?29:36)}/>
        <OutlineLabel value={community.randomizing?t('community.randomizing'):community.query?t('community.results',{query:short(community.query,25)}):t(community.offset===0?'community.top':'community.ranked')}
          color={PAL.dim} fontSize={FS(17)} width={S(530)} height={S(29)}/>
        {community.query&&<PillButton id="community-top" label={t('community.showTop')} width={S(136)} height={S(38)} disabled={busy} onClick={showTopCommunity}/>}
      </UiEntity>
      <UiEntity uiTransform={{positionType:'absolute',position:{top:S(13),right:S(16)},width:S(276),height:S(79),flexDirection:'row',alignItems:'flex-start',justifyContent:'flex-end',pointerFilter:'none'}}>
        <LabeledIcon id="community-back" icon="lobby" label={t('common.lobby')} onClick={closeCommunityToLobby} disabled={portalTransition.active}/>
        <LabeledIcon id="community-search" icon="community_search" label={t('community.search')} onClick={openCommunitySearch} disabled={portalTransition.active||community.randomizing}/>
        <LabeledIcon id="community-random" icon="community_random" label={t('community.random')} onClick={randomCommunity} disabled={busy||(!community.query&&!community.total)}/>
      </UiEntity>
      <Arrow direction={-1}/><Arrow direction={1}/>
      {message&&<BusyMessage text={message} retry={community.error==='page'||community.error==='detail'}/>}
      {voteFailed||community.error==='random'?<UiEntity uiTransform={{positionType:'absolute',position:{bottom:footerLayout().height+S(28),left:0},width:'100%',alignItems:'center',pointerFilter:'none'}}>
        <OutlineLabel value={t(voteFailed?'community.voteError':'community.randomError')} fontSize={FS(18)} color={PAL.bad} width={S(640)} height={S(36)}/>
      </UiEntity>:null}
      {waiting&&<UiEntity uiTransform={{positionType:'absolute',position:{top:'35%',left:0},width:'100%',alignItems:'center',pointerFilter:'none'}}>
        <OutlineLabel value={t('community.loading')} width={S(420)} height={S(30)} fontSize={FS(16)} color={PAL.dim}/>
      </UiEntity>}
      <Footer/>
    </UiEntity>
  )
}
