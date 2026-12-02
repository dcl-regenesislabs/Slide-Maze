import ReactEcs, { Input, Label, UiEntity } from '@dcl/sdk/react-ecs'
import { community, canJumpCommunity, closeCommunitySearch, closeCommunityToLobby, communityPageStep, cycleCommunity, jumpCommunity,
  openCommunitySearch, randomCommunity, retryCommunity, selectedCommunity, showTopCommunity, submitCommunitySearch, voteCommunity } from '../game/communitySelector'
import { COMMUNITY_MAX_QUERY, COMMUNITY_PAGE_SIZE } from '../shared/community'
import { t } from '../i18n'
import { portalTransition } from '../game/portalTransition'
import { previewStatus } from '../game/communityPreview'
import { BTN, Img, NineBg } from './sprites'
import { Card, FS, OutlineLabel, PAL, PillButton, S, btnState, hover, press } from './theme'

/** Same pill kit as Options, with original custom icon artwork rather than system glyphs. */
const IconPill = (props: { id:string; icon:string; w:number; h:number; count?:number; accent?:boolean; disabled?:boolean; onClick:()=>void }) => {
  const st=btnState(props.id,props.disabled)
  const file=st==='disabled'?'buttons/btn_secondary_disabled.png':`buttons/btn_${props.accent?'primary':'secondary'}_${st}.png`
  const u=props.h/66
  return (
    <UiEntity uiTransform={{width:props.w,height:props.h,justifyContent:'center',alignItems:'center',pointerFilter:'block',opacity:props.disabled ? .65 : 1}}
      onMouseDown={()=>{if(!props.disabled){press(props.id);props.onClick()}}} {...hover(props.id)}>
      <NineBg file={file} geo={BTN} l={39} r={39} t={0} b={0} u={u}/>
      <UiEntity uiTransform={{width:'100%',height:'100%',position:{top:st==='pressed'?Math.round(4*u):-Math.round(u)},flexDirection:'row',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
        <Img file={`icons/icon_${props.icon}.png`} h={Math.round(props.h*.67)}/>
        {props.count!==undefined&&<OutlineLabel value={String(props.count)} width={Math.max(S(42),props.w-Math.round(props.h*.67)-S(12))} height={props.h} fontSize={FS(18)} color={PAL.text}/>}
      </UiEntity>
    </UiEntity>
  )
}
const LabeledIcon = (props:{id:string;icon:string;label:string;onClick:()=>void;disabled?:boolean})=>(
  <UiEntity uiTransform={{width:S(112),height:S(78),flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
    <IconPill id={props.id} icon={props.icon} w={S(70)} h={S(52)} onClick={props.onClick} disabled={props.disabled}/>
    <OutlineLabel value={props.label} width="100%" height={S(24)} fontSize={FS(15)} color={PAL.dim}/>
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
  <UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0},width:'100%',height:'100%',justifyContent:'center',alignItems:'center',pointerFilter:'block'}}
    uiBackground={{color:{r:0,g:0,b:0,a:.70}}}>
    <Card width={S(540)} height={S(218)} pad={S(18)} block>
      <OutlineLabel value={t('community.search')} color={PAL.amber} fontSize={FS(28)} width="100%" height={S(38)}/>
      <Label value={t('community.searchHint')} color={PAL.text} fontSize={FS(16)} textAlign="middle-center" textWrap="wrap" uiTransform={{width:'100%',height:S(38)}}/>
      <Input placeholder={t('community.searchPlaceholder')} value={community.draft} color={PAL.text} placeholderColor={PAL.dim} fontSize={FS(22)}
        onChange={v=>{community.draft=v.slice(0,COMMUNITY_MAX_QUERY)}} onSubmit={v=>submitCommunitySearch(v)}
        uiTransform={{width:'100%',height:S(44),margin:{top:S(6),bottom:S(10)}}} uiBackground={{color:PAL.outline}}/>
      <UiEntity uiTransform={{flexDirection:'row',alignItems:'center',justifyContent:'center',pointerFilter:'none'}}>
        <PillButton id="community-search-submit" label={t('community.search')} accent width={S(150)} height={S(44)} onClick={()=>submitCommunitySearch()} margin={{right:S(10)}}/>
        <PillButton id="community-search-cancel" label={t('common.close')} danger width={S(140)} height={S(44)} onClick={closeCommunitySearch}/>
      </UiEntity>
    </Card>
  </UiEntity>
)

const Arrow = (props:{direction:-1|1})=>{
  const left=props.direction===-1
  const list=community.items
  const item=list.length>1?list[(community.index+props.direction+list.length)%list.length]:null
  const disabled=list.length<2||community.loadingPage||community.loadingDetail||community.randomizing||portalTransition.active
  return (
    <UiEntity uiTransform={{positionType:'absolute',position:{top:'40%',...(left?{left:'10%'}:{right:'10%'})},width:S(177),height:S(126),flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
      <IconPill id={left?'community-prev':'community-next'} icon={left?'chevron_left':'chevron_right'} w={S(88)} h={S(66)} disabled={disabled} onClick={()=>cycleCommunity(props.direction)}/>
      {item&&<OutlineLabel value={item.name} fontSize={FS(15)} color={PAL.dim} width="100%" height={S(37)}/>}
    </UiEntity>
  )
}

const Footer = ()=>{
  const item=selectedCommunity()
  const loading=community.loadingPage||community.loadingDetail||community.randomizing||portalTransition.active
  const canVote=!!item&&!loading&&!community.voting
  const canJump=canJumpCommunity()
  return (
    <UiEntity uiTransform={{positionType:'absolute',position:{bottom:S(12),left:0},width:'100%',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
      <Card width={S(644)} height={S(126)} pad={S(7)} block>
        <OutlineLabel value={item?.name??t('community.noSelection')} color={PAL.text} fontSize={FS(26)} width="100%" height={S(34)}/>
        <OutlineLabel value={item?t('community.by',{author:item.author})+'   •   '+(community.offset+community.index+1)+' / '+community.total:''}
          color={PAL.dim} fontSize={FS(15)} width="100%" height={S(24)}/>
        <UiEntity uiTransform={{width:'100%',height:S(53),flexDirection:'row',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
          <IconPill id="community-like" icon="community_like" w={S(105)} h={S(46)} count={item?.likes??0} accent={item?.vote===1} disabled={!canVote} onClick={()=>voteCommunity(1)}/>
          <UiEntity uiTransform={{width:S(12),pointerFilter:'none'}}/>
          <IconPill id="community-dislike" icon="community_dislike" w={S(105)} h={S(46)} count={item?.dislikes??0} accent={item?.vote===-1} disabled={!canVote} onClick={()=>voteCommunity(-1)}/>
          <UiEntity uiTransform={{width:S(25),pointerFilter:'none'}}/>
          <UiEntity uiTransform={{opacity:canJump?1:.60,pointerFilter:'none'}}>
            <PillButton id="community-jump" label={t('community.jump')} sprite="buttons_labeled/btn_community_jump" accent width={S(190)} height={S(50)} disabled={!canJump} onClick={jumpCommunity}/>
          </UiEntity>
        </UiEntity>
      </Card>
    </UiEntity>
  )
}

export const CommunitySelectorUI = ()=>{
  const busy=community.loadingPage||community.loadingDetail||community.randomizing||portalTransition.active
  const item=selectedCommunity()
  const message=community.randomizing?t('community.randomizing'):
    community.loadingPage?t('community.loading'):
    community.loadingDetail||(item&&community.detail&&!previewStatus.ready)?t('community.previewLoading'):
    community.error==='page'?t('community.pageError'):
    community.error==='detail'?t('community.detailError'):
    !item?t(community.query?'community.noResults':'community.empty'):''
  const pageCount=Math.max(1,Math.ceil(community.total/COMMUNITY_PAGE_SIZE))
  const pageIndex=Math.floor(community.offset/COMMUNITY_PAGE_SIZE)
  return (
    <UiEntity uiTransform={{width:'100%',height:'100%',pointerFilter:'none'}}>
      <UiEntity uiTransform={{positionType:'absolute',position:{top:S(10),left:S(13)},flexDirection:'row',pointerFilter:'none'}}>
        <LabeledIcon id="community-back" icon="lobby" label={t('common.lobby')} onClick={closeCommunityToLobby} disabled={portalTransition.active}/>
      </UiEntity>
      <UiEntity uiTransform={{positionType:'absolute',position:{top:S(14),left:0},width:'100%',flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
        <Img file="text/title_community.png" h={S(39)}/>
        <OutlineLabel value={community.query?t('community.results',{query:community.query.length>40?community.query.slice(0,39)+'…':community.query}):t(community.offset===0?'community.top':'community.ranked')} color={PAL.dim} fontSize={FS(18)} width={S(650)} height={S(31)}/>
        {community.query&&<PillButton id="community-top" label={t('community.showTop')} width={S(165)} height={S(34)} disabled={busy} onClick={showTopCommunity}/>}
      </UiEntity>
      <UiEntity uiTransform={{positionType:'absolute',position:{top:S(10),right:S(13)},flexDirection:'row',pointerFilter:'none'}}>
        <LabeledIcon id="community-search" icon="community_search" label={t('community.search')} onClick={openCommunitySearch} disabled={portalTransition.active||community.randomizing}/>
        <LabeledIcon id="community-random" icon="community_random" label={t('community.random')} onClick={randomCommunity} disabled={busy||(!community.query&&!community.total)}/>
      </UiEntity>
      <Arrow direction={-1}/><Arrow direction={1}/>
      {message&&<BusyMessage text={message} retry={community.error==='page'||community.error==='detail'}/>}
      {community.error==='vote'||community.error==='random'?<UiEntity uiTransform={{positionType:'absolute',position:{bottom:S(150),left:0},width:'100%',alignItems:'center',pointerFilter:'none'}}>
        <OutlineLabel value={t(community.error==='vote'?'community.voteError':'community.randomError')} fontSize={FS(18)} color={PAL.bad} width={S(640)} height={S(36)}/>
      </UiEntity>:null}
      {pageCount>1&&<UiEntity uiTransform={{positionType:'absolute',position:{bottom:S(16),right:S(14)},width:S(185),flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
        <OutlineLabel value={t('community.page',{page:pageIndex+1,total:pageCount})} width="100%" height={S(28)} fontSize={FS(15)} color={PAL.dim}/>
        <UiEntity uiTransform={{flexDirection:'row',pointerFilter:'none'}}>
          <IconPill id="community-page-prev" icon="chevron_left" w={S(65)} h={S(44)} disabled={busy||pageIndex===0} onClick={()=>communityPageStep(-1)}/>
          <UiEntity uiTransform={{width:S(10),pointerFilter:'none'}}/>
          <IconPill id="community-page-next" icon="chevron_right" w={S(65)} h={S(44)} disabled={busy||pageIndex+1>=pageCount} onClick={()=>communityPageStep(1)}/>
        </UiEntity>
      </UiEntity>}
      <Footer/>
      {community.searchOpen&&<SearchPanel/>}
    </UiEntity>
  )
}
