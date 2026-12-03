import ReactEcs, { Input, Label, UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { canRedo, canUndo, check, copyEditorCode, exitEditor, flipH, flipV, importCode, newBlank, openEditor, pickTool, playTest, redo, resize, rotate, rotateTool, setMode, undo } from '../game/editor'
import { editor } from '../game/session'
import { testProof } from '../game/testProof'
import { canPublishEditorLevel, confirmPublication, creatorName, hasCompletedEditorTest, hasCreatorWallet, hasPublishName, openMyLevels, proposedPublicName, publishFeedback, resetPublishFeedback, resetSaveFeedback, saveCurrentLevel, saveFeedback } from '../game/levelStore'
import { editorView, fitEditorView, panEditorView, zoomEditorView } from '../game/topDown'
import { t } from '../i18n'
import { BTN, Img, NineBg } from './sprites'
import { btnState, Card, hover, isHovered, OutlineLabel, PAL, press } from './theme'
import { mobile } from './platform'
import { editorToolsMenu, Rect } from './editorLayout'
import { editorViewport } from './editorViewport'

const TOOLS=[
  {id:'.',icon:'ice',category:'terrain'}, {id:'#',icon:'step',category:'terrain'},
  {id:'O',icon:'hole',category:'terrain'}, {id:'F',icon:'pit',category:'terrain'},
  {id:'E',icon:'exit',category:'terrain'}, {id:'P',icon:'plate',category:'pieces'},
  {id:'S',icon:'cube',category:'pieces'}, {id:'B',icon:'block',category:'pieces'},
  {id:'@',icon:'start',category:'pieces'}, {id:'N',icon:'snow',category:'terrain'},
  {id:'arrow',icon:'arrow',category:'pieces'}, {id:'fan',icon:'fan',category:'pieces'}
] as const
const ARROWS='^>v<',FANS='urdl'
const currentTool=()=>ARROWS.includes(editor.tool)?'arrow':FANS.includes(editor.tool)?'fan':editor.tool
const selectedTool=()=>TOOLS.find(tool=>tool.id===currentTool())??TOOLS[0]
const toolName=(icon:string)=>t('editor.tool.'+icon)
const label=(key:string)=>t('editor.'+key)
const dimensions=()=>({w:editor.rows[0]?.length??7,h:editor.rows.length||7})
const sizeText=()=>{const {w,h}=dimensions();return `${w} × ${h}`}
const counts=()=>{const all=editor.rows.join('');return `${all.split('B').length-1} / ${all.split('P').length-1}`}
const title=()=>editor.levelName.trim()||label('untitled')
const short=(value:string,length:number)=>{const a=Array.from(value);return a.length>length?a.slice(0,length-1).join('')+'…':value}
const iconFile=(name:string)=>name.startsWith('icons/')?name:'editor/'+name+'.png'
const feedbackColor=(kind:string)=>kind==='ok'?PAL.good:kind==='bad'?PAL.bad:PAL.dim
const statColor=()=>feedbackColor(editor.statusKind)
const absolute=(r:Rect)=>({positionType:'absolute' as const,position:{left:r.x,top:r.y},width:r.w,height:r.h,pointerFilter:'none' as const})

/** The same opaque pill sprites used throughout the game. No opacity on the
 * sliced background: overlapping translucent slices showed vertical seams. */
const Button=(props:{id:string;label?:string;icon?:string;w:number;h:number;accent?:boolean;danger?:boolean;active?:boolean;disabled?:boolean;onClick:()=>void})=>{
  const state=btnState(props.id,props.disabled)
  const kind=props.danger?'danger':props.accent||props.active?'primary':'secondary'
  const file=state==='disabled'?'buttons/btn_secondary_disabled.png':`buttons/btn_${kind}_${state}.png`
  const iconH=props.icon?Math.round(props.h*(props.label? .57:.70)):0
  const textW=Math.max(1,props.w-iconH-(iconH?10:0)-10)
  const font=Math.max(12,Math.min(mobile()?22:21,Math.floor(textW/Math.max(1,(props.label?.length??1)*.57))))
  return (
    <UiEntity uiTransform={{width:props.w,height:props.h,flexShrink:0,justifyContent:'center',alignItems:'center',pointerFilter:'block'}}
      onMouseDown={()=>{if(!props.disabled){press(props.id);props.onClick()}}} {...hover(props.id)}>
      <NineBg file={file} geo={BTN} l={39} r={39} t={0} b={0} u={props.h/66}/>
      <UiEntity uiTransform={{width:'100%',height:'100%',flexDirection:'row',justifyContent:'center',alignItems:'center',position:{top:state==='pressed'?3:-1},pointerFilter:'none',opacity:props.disabled ? .70 : 1}}>
        {props.icon&&<Img file={iconFile(props.icon)} h={iconH} margin={props.label?{right:4}:undefined}/>}
        {props.label&&<OutlineLabel value={props.label} width={textW} height={props.h} fontSize={font}/>}
      </UiEntity>
    </UiEntity>
  )
}
const Space=(props:{w?:number;h?:number})=><UiEntity uiTransform={{width:props.w??1,height:props.h??1,flexShrink:0,pointerFilter:'none'}}/>
const Text=(props:{value:string;w:number|string;h:number;size?:number;color?:Color4;wrap?:boolean})=>(
  <Label value={props.value} fontSize={props.size??(mobile()?19:18)} color={props.color??PAL.dim} textAlign="middle-center"
    textWrap={props.wrap?'wrap':'nowrap'} uiTransform={{width:props.w as number|`${number}%`,height:props.h,pointerFilter:'none'}}/>
)
const turnable=()=>currentTool()==='arrow'||currentTool()==='fan'
const direction=(tool:string)=>{
  const i=tool==='arrow'?ARROWS.indexOf(editor.lastArrow):tool==='fan'?FANS.indexOf(editor.lastFan):-1
  return i>=0?['↑','→','↓','←'][i]:''
}
const TileSlot=(props:{tool:typeof TOOLS[number];width:number;height:number;key?:string})=>{
  const selected=props.tool.id===currentTool(),id='ed-tile-'+props.tool.id
  const arrow=direction(props.tool.id)
  return (
    <UiEntity uiTransform={{width:props.width,height:props.height,flexShrink:0,borderWidth:selected?3:2,borderColor:selected?PAL.amber:isHovered(id)?PAL.rim:PAL.rimDim,borderRadius:10,
       flexDirection:'column',justifyContent:'center',alignItems:'center',pointerFilter:'block'}}
      uiBackground={{color:selected?PAL.panelHi:PAL.panel}}
      onMouseDown={()=>pickTool(props.tool.id)} {...hover(id)}>
      <UiEntity uiTransform={{width:'100%',height:Math.round(props.height*.62),justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
        <Img file={iconFile(props.tool.icon)} h={Math.round(props.height*.60)}/>
        {arrow&&<UiEntity uiTransform={{positionType:'absolute',position:{right:4,bottom:0},width:29,height:28,borderRadius:8,justifyContent:'center',alignItems:'center',pointerFilter:'none'}}
          uiBackground={{color:PAL.outline}}><OutlineLabel value={arrow} width={28} height={28} fontSize={20} color={PAL.amber}/></UiEntity>}
      </UiEntity>
      <Text value={toolName(props.tool.icon)} w="100%" h={Math.round(props.height*.27)} size={mobile()?18:17} color={selected?PAL.amber:PAL.text}/>
    </UiEntity>
  )
}

type Modal='tools'|'publish'|'save'|'resize'|'new'|'code'|'exit'|'check'|'testError'
let modal:Modal='tools'
let newW=7,newH=7
let saveName='',ignoreSubmittedClear=false
function openModal(which:Modal){
  if(which==='publish')resetPublishFeedback()
  if(which==='save'){resetSaveFeedback();saveName=editor.levelName;ignoreSubmittedClear=false}
  if(which==='code'){editor.importText='';editor.status='';editor.statusKind='info'}
  modal=which;editor.panelOpen=true
}
function closeModal(){editor.panelOpen=false}
export function openPublishFromTest(){openEditor();openModal('publish')}
function submitSave(){
  if(saveFeedback.pendingSince)return
  editor.levelName=saveName
  saveCurrentLevel()
}
function changeSaveName(value:string){
  if(ignoreSubmittedClear){
    ignoreSubmittedClear=false
    if(!value)return
  }
  if(saveFeedback.pendingSince)return
  saveName=value.slice(0,24)
  resetSaveFeedback()
}
function runCheck(){openModal('check');check()}
function runTest(){playTest();if(editor.open&&editor.statusKind==='bad')openModal('testError')}

const Header=(props:{layout:ReturnType<typeof editorViewport>})=>{
  const {header,actions}=props.layout
  const phone=mobile()
  const titleSize=Math.max(19,Math.min(phone?29:34,Math.floor(header.w/(label('title').length*.6))))
  return (
    <UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0},width:'100%',height:'100%',pointerFilter:'none'}}>
      <UiEntity uiTransform={{...absolute(header),flexDirection:'column',alignItems:'center',justifyContent:'center'}}>
        <OutlineLabel value={label('title')} width="100%" height={Math.round(header.h*.55)} fontSize={titleSize} color={PAL.amber}/>
        <Text value={short(title(),phone?20:28)+' · '+sizeText()} w="100%" h={Math.round(header.h*.35)} size={phone?18:21}/>
      </UiEntity>
      <UiEntity uiTransform={{...absolute(actions),flexDirection:'row',justifyContent:'flex-end',alignItems:'center'}}>
        {!phone&&<Button id="ed-undo" icon="undo" w={57} h={50} disabled={!canUndo()} onClick={undo}/>}
        {!phone&&<Space w={10}/>}
        {!phone&&<Button id="ed-redo" icon="redo" w={57} h={50} disabled={!canRedo()} onClick={redo}/>}
        {!phone&&<Space w={14}/>}
        <Button id="ed-check" icon="icons/icon_check.png" label={label('check')} w={phone?112:139} h={phone?49:52} disabled={editor.checking} onClick={runCheck}/>
        <Space w={10}/>
        <Button id="ed-test" icon="icons/icon_play.png" label={label('test')} w={phone?105:139} h={phone?49:52} accent onClick={runTest}/>
        {phone&&<Space w={12}/>}
        {phone&&<Button id="ed-menu" icon="menu" active={editor.panelOpen&&modal==='tools'} w={55} h={49} onClick={()=>openModal('tools')}/>}
      </UiEntity>
    </UiEntity>
  )
}

const Palette=(props:{rect:Rect})=>{
  const phone=mobile()
  const list=phone?TOOLS.filter(tool=>tool.category===editor.category):TOOLS
  const padding=10,gap=phone?8:7
  const slotW=Math.floor((props.rect.w-padding*2-gap*(list.length-1))/list.length)
  const slotH=phone?72:79
  return (
    <UiEntity uiTransform={{...absolute(props.rect),flexDirection:'column',justifyContent:'flex-end',alignItems:'center'}}>
      {phone?(
        <UiEntity uiTransform={{width:'100%',height:34,flexDirection:'row',alignItems:'center',justifyContent:'space-between',pointerFilter:'none'}}>
          <UiEntity uiTransform={{width:Math.max(0,Math.round((props.rect.w-220)/2)),height:34,flexDirection:'column',justifyContent:'center',pointerFilter:'none'}}>
            <OutlineLabel value={toolName(selectedTool().icon)} color={PAL.amber} width="100%" height={20} fontSize={19} align="middle-left"/>
            {editor.status&&<Label value={short(editor.status,32)} color={statColor()} fontSize={14} textAlign="middle-left" textWrap="nowrap" uiTransform={{width:'100%',height:17,pointerFilter:'none'}}/>}
          </UiEntity>
          <UiEntity uiTransform={{flexDirection:'row',alignItems:'center',height:34,pointerFilter:'none'}}>
            <Button id="ed-terrain" label={label('terrain')} w={105} h={31} active={editor.category==='terrain'} onClick={()=>editor.category='terrain'}/>
            <Space w={10}/>
            <Button id="ed-pieces" label={label('pieces')} w={105} h={31} active={editor.category==='pieces'} onClick={()=>editor.category='pieces'}/>
          </UiEntity>
          <OutlineLabel value={counts()} color={PAL.dim} width={Math.max(0,Math.round((props.rect.w-220)/2))} height={30} fontSize={20} align="middle-right"/>
        </UiEntity>
      ):(
        <UiEntity uiTransform={{width:'100%',height:29,flexDirection:'row',justifyContent:'space-between',alignItems:'center',pointerFilter:'none'}}>
          <OutlineLabel value={label('tools')+' · '+toolName(selectedTool().icon)} fontSize={20} color={PAL.amber} width="34%" height={27} align="middle-left"/>
          <OutlineLabel value={editor.status||label('shortcuts')} fontSize={17} color={editor.status?statColor():PAL.dim} width="66%" height={27} align="middle-right"/>
        </UiEntity>
      )}
      <Space h={8}/>
      <Card width={props.rect.w} height={slotH+padding*2} pad={padding} block>
        <UiEntity uiTransform={{width:'100%',height:slotH,flexDirection:'row',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
          {list.map((tool,i)=><UiEntity key={tool.id} uiTransform={{width:slotW,height:slotH,margin:{right:i<list.length-1?gap:0},flexShrink:0,pointerFilter:'none'}}><TileSlot tool={tool} width={slotW} height={slotH}/></UiEntity>)}
        </UiEntity>
      </Card>
    </UiEntity>
  )
}

const ModeButtons=(props:{w:number;h:number;row?:boolean})=>(
  <UiEntity uiTransform={{flexDirection:props.row?'row':'column',alignItems:'center',justifyContent:'center',pointerFilter:'none'}}>
    <Button id="ed-paint" icon="paint" label={label('paint')} w={props.w} h={props.h} active={editor.mode==='paint'} onClick={()=>setMode('paint')}/>
    <Space w={props.row?8:1} h={props.row?1:10}/>
    <Button id="ed-area" icon="area" label={label('area')} w={props.w} h={props.h} active={editor.mode==='rect'} onClick={()=>setMode('rect')}/>
  </UiEntity>
)
const Feedback=(props:{w:number;h:number;value:string;kind:string})=>(
  <Text value={props.value} w={props.w} h={props.h} size={18} color={feedbackColor(props.kind)} wrap/>
)
const Dock=(props:{rect:Rect})=>{
  const w=props.rect.w,pad=14,inner=w-pad*2
  return (
    <UiEntity uiTransform={absolute(props.rect)}>
      <Card width={w} height={props.rect.h} pad={pad} justify="flex-start" block>
        <OutlineLabel value={toolName(selectedTool().icon)} fontSize={26} color={PAL.amber} width="100%" height={32} align="middle-left"/>
        <ModeButtons w={Math.floor((inner-8)/2)} h={44} row/>
        <Space h={6}/>
        <Button id="ed-turn" icon="turn" label={label('turn')} w={inner-8} h={44} disabled={!turnable()} onClick={rotateTool}/>
        <Space h={10}/>
        <UiEntity uiTransform={{width:'100%',height:1,pointerFilter:'none'}} uiBackground={{color:PAL.rimDim}}/>
        <Space h={8}/>
        <UiEntity uiTransform={{width:'100%',height:26,flexDirection:'row',alignItems:'center',pointerFilter:'none'}}>
          <OutlineLabel value={label('counts')} fontSize={17} width="70%" height={26} align="middle-left"/>
          <OutlineLabel value={counts()} color={PAL.amber} width="30%" height={26} fontSize={18} align="middle-right"/>
        </UiEntity>
        <Space h={10}/>
        <Button id="ed-save" icon="save" label={label('save')} w={inner-8} h={46} accent onClick={()=>openModal('save')}/>
        <Space h={6}/>
        <Button id="ed-publish" icon="icons/icon_check.png" label={label('publish')} w={inner-8} h={46} accent onClick={()=>openModal('publish')}/>
        <Space h={6}/>
        <Button id="ed-tools" icon="icons/icon_chevron.png" label={label('levelTools')} w={inner-8} h={46} active={editor.panelOpen&&modal==='tools'} onClick={()=>openModal('tools')}/>
      </Card>
    </UiEntity>
  )
}

/** Actions, not settings: selecting a row executes it or opens its specific
 * form. A transparent dismissal layer prevents accidental painting. */
const ToolsDropdown=(props:{layout:ReturnType<typeof editorViewport>})=>{
  const phone=mobile(),rect=editorToolsMenu(props.layout,phone)
  const perform=(fn:()=>void)=>()=>{closeModal();fn()}
  const entries:{id:string;key:string;icon?:string;fn:()=>void;danger?:boolean}[]=[
    ...(phone?[{id:'save',key:'save',icon:'save',fn:()=>openModal('save')},{id:'publish',key:'publish',icon:'icons/icon_check.png',fn:()=>openModal('publish')}]:[]),
    {id:'new',key:'new',icon:'plus',fn:()=>{newW=7;newH=7;openModal('new')}},
    {id:'resize',key:'resize',icon:'fit',fn:()=>openModal('resize')},
    {id:'load',key:'myLevels',icon:'icons/icon_levels.png',fn:perform(openMyLevels)},
    {id:'code',key:'code',icon:'icons/icon_code.png',fn:()=>openModal('code')},
    {id:'flipH',key:'flipH',fn:perform(flipH)},
    {id:'flipV',key:'flipV',fn:perform(flipV)},
    {id:'rotate',key:'rotate',icon:'turn',fn:perform(rotate)},
    {id:'exit',key:'exit',icon:'icons/icon_lobby.png',fn:()=>openModal('exit'),danger:true}
  ]
  return (
    <UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0},width:'100%',height:'100%',pointerFilter:'none'}}>
      <UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0},width:'100%',height:'100%',pointerFilter:'block'}} onMouseDown={closeModal}/>
      <UiEntity uiTransform={absolute(rect)}>
        <Card width={rect.w} height={rect.h} pad={rect.pad} justify="flex-start" block>
          {entries.map(entry=>{
            const id='ed-dropdown-'+entry.id
            return <UiEntity key={id} uiTransform={{width:'100%',height:rect.rowH,flexShrink:0,justifyContent:'center',alignItems:'center',borderWidth:1,
              borderColor:entry.danger?PAL.badDark:PAL.rimDim,borderRadius:6,pointerFilter:'block'}}
              uiBackground={{color:isHovered(id)?PAL.panelHi:entry.danger?Color4.create(.24,.09,.16,1):PAL.panel}}
              onMouseDown={()=>{press(id);entry.fn()}} {...hover(id)}>
              <UiEntity uiTransform={{width:'100%',height:'100%',flexDirection:'row',alignItems:'center',padding:{left:10,right:8},pointerFilter:'none'}}>
                <UiEntity uiTransform={{width:30,height:rect.rowH,justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
                  {entry.icon&&<Img file={iconFile(entry.icon)} h={Math.min(24,rect.rowH-10)}/>}
                </UiEntity>
                <OutlineLabel value={label(entry.key)} color={entry.danger?PAL.bad:PAL.text} width={rect.w-2*rect.pad-50} height={rect.rowH} fontSize={Math.max(13,Math.min(phone?18:19,Math.floor((rect.w-2*rect.pad-50)/(label(entry.key).length*.57))))} align="middle-left"/>
              </UiEntity>
            </UiEntity>
          })}
        </Card>
      </UiEntity>
    </UiEntity>
  )
}
const Pan=(props:{w:number})=>{
  if(editorView.zoom<=1)return null
  const unit=Math.min(42,Math.floor((props.w-6)/2))
  return (
    <UiEntity uiTransform={{width:props.w,flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
      <Space h={9}/>
      <Button id="ed-pan-n" label="↑" w={unit} h={unit} onClick={()=>panEditorView(0,-1)}/>
      <Space h={5}/>
      <UiEntity uiTransform={{flexDirection:'row',alignItems:'center',pointerFilter:'none'}}>
        <Button id="ed-pan-w" label="←" w={unit} h={unit} onClick={()=>panEditorView(-1,0)}/><Space w={6}/>
        <Button id="ed-pan-e" label="→" w={unit} h={unit} onClick={()=>panEditorView(1,0)}/>
      </UiEntity>
      <Space h={5}/>
      <Button id="ed-pan-s" label="↓" w={unit} h={unit} onClick={()=>panEditorView(0,1)}/>
    </UiEntity>
  )
}
const Zoom=(props:{w:number;phone:boolean})=>{
  const small=props.phone?Math.floor((props.w-8)/2):props.w
  return (
    <UiEntity uiTransform={{width:props.w,flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
      <UiEntity uiTransform={{flexDirection:props.phone?'row':'column',alignItems:'center',pointerFilter:'none'}}>
        <Button id="ed-zoom-in" icon="plus" w={small} h={props.phone?42:48} disabled={editorView.zoom>=4} onClick={()=>zoomEditorView(.5)}/>
        <Space w={props.phone?8:1} h={props.phone?1:10}/>
        <Button id="ed-zoom-out" icon="minus" w={small} h={props.phone?42:48} disabled={editorView.zoom<=1} onClick={()=>zoomEditorView(-.5)}/>
      </UiEntity>
      <Space h={9}/>
      <Button id="ed-fit" icon="fit" label={props.phone?label('fit'):undefined} w={props.w} h={props.phone?47:48} onClick={fitEditorView}/>
      <Pan w={props.phone?props.w:84}/>
    </UiEntity>
  )
}
const SideControls=(props:{layout:ReturnType<typeof editorViewport>})=>{
  const phone=mobile(),left=props.layout.leftTools,right=props.layout.rightTools
  if(!phone)return <UiEntity uiTransform={{...absolute(left),flexDirection:'column',alignItems:'center'}}><Zoom w={left.w} phone={false}/></UiEntity>
  return (
    <UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0},width:'100%',height:'100%',pointerFilter:'none'}}>
      <UiEntity uiTransform={{...absolute(left),flexDirection:'column',alignItems:'center'}}>
        <ModeButtons w={left.w} h={47}/>
        <Space h={10}/>
        <Button id="ed-turn" icon="turn" label={label('turn')} w={left.w} h={47} disabled={!turnable()} onClick={rotateTool}/>
      </UiEntity>
      <UiEntity uiTransform={{...absolute(right),flexDirection:'column',alignItems:'center'}}>
        <Button id="ed-undo" icon="undo" label={label('undo')} w={right.w} h={47} disabled={!canUndo()} onClick={undo}/>
        <Space h={10}/>
        <Button id="ed-redo" icon="redo" label={label('redo')} w={right.w} h={47} disabled={!canRedo()} onClick={redo}/>
        <Space h={10}/>
        <Zoom w={right.w} phone/>
      </UiEntity>
    </UiEntity>
  )
}

const ModalTitle:Record<Modal,string>={tools:'levelTools',publish:'publish',save:'save',resize:'resize',new:'new',code:'code',exit:'exit',check:'check',testError:'test'}
const Dialog=(props:{layout:ReturnType<typeof editorViewport>})=>{
  const phone=mobile(),w=Math.min(phone?710:660,props.layout.width*.86)
  const h=Math.min(modal==='save'?345:modal==='code'?360:modal==='check'||modal==='testError'?208:modal==='exit'?290:330,props.layout.height-48)
  const inner=w-32,buttonW=Math.floor((inner-24)/3)
  const action=(id:string,key:string,fn:()=>void,accent=false,danger=false)=><Button id={id} label={label(key)} w={buttonW} h={46} onClick={fn} accent={accent} danger={danger}/>
  const field=(name:string,value:string,onChange:(v:string)=>void,onSubmit?:(v:string)=>void)=><Input placeholder={name} value={value} color={PAL.outline} placeholderColor={Color4.create(.27,.38,.53,1)} fontSize={22} onChange={onChange} onSubmit={onSubmit}
    uiTransform={{width:'100%',height:49,margin:{top:4,bottom:8},padding:{left:12,right:12},borderWidth:2,borderColor:PAL.rim,borderRadius:8}} uiBackground={{color:Color4.create(.90,.96,1,1)}}/>
  const row=(children:any)=><UiEntity uiTransform={{width:'100%',height:56,flexDirection:'row',alignItems:'center',justifyContent:'space-between',pointerFilter:'none'}}>{children}</UiEntity>
  const back=()=>openModal('tools')
  return (
    <UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0,right:0,bottom:0},flexDirection:'column',alignItems:'center',justifyContent:'center',padding:{bottom:phone&&modal==='save'?96:0},pointerFilter:'block'}}
      uiBackground={{color:Color4.create(0,0,0,.68)}}>
      <Card width={w} height={h} pad={16} justify="flex-start" block>
        <OutlineLabel value={label(ModalTitle[modal]).toUpperCase()} color={PAL.amber} width="100%" height={38} fontSize={29}/>
        <Space h={6}/>
        {modal==='save'&&<UiEntity uiTransform={{width:"100%",flexDirection:"column",alignItems:"center",flexShrink:0,pointerFilter:"none"}}>
          <OutlineLabel value={label('name')} width="100%" height={28} fontSize={20} align="middle-left"/>
          {field(label('namePlaceholder'),saveName,changeSaveName,v=>{if(!saveFeedback.pendingSince){saveName=v.slice(0,24);ignoreSubmittedClear=true;submitSave()}})}
          <Text value={label('saveHint')} w="100%" h={36} wrap size={17}/>
          <Space h={6}/>
          <Button id="ed-save-confirm" icon="save" label={label('save')} w={Math.min(250,inner)} h={47} accent disabled={!!saveFeedback.pendingSince} onClick={submitSave}/>
          <Feedback w={inner} h={40} value={saveFeedback.text} kind={saveFeedback.kind}/>
        </UiEntity>}
        {modal==='resize'&&<UiEntity uiTransform={{width:"100%",flexDirection:"column",alignItems:"center",flexShrink:0,pointerFilter:"none"}}>
          <Text value={sizeText()} w="100%" h={32} size={23}/>
          {row([action('ed-w-minus','widthMinus',()=>resize(-1,0)),<Text value={label('width')} w={buttonW} h={46}/>,action('ed-w-plus','widthPlus',()=>resize(1,0))])}
          {row([action('ed-h-minus','heightMinus',()=>resize(0,-1)),<Text value={label('height')} w={buttonW} h={46}/>,action('ed-h-plus','heightPlus',()=>resize(0,1))])}
          <Text value={label('resizeHint')} w="100%" h={30} wrap size={17}/>
        </UiEntity>}
        {modal==='new'&&<UiEntity uiTransform={{width:"100%",flexDirection:"column",alignItems:"center",flexShrink:0,pointerFilter:"none"}}>
          <Text value={`${newW} × ${newH}`} w="100%" h={32} size={23}/>
          {row([action('ed-new-w-minus','widthMinus',()=>newW=Math.max(5,newW-1)),<Text value={label('width')} w={buttonW} h={46}/>,action('ed-new-w-plus','widthPlus',()=>newW=Math.min(31,newW+1))])}
          {row([action('ed-new-h-minus','heightMinus',()=>newH=Math.max(5,newH-1)),<Text value={label('height')} w={buttonW} h={46}/>,action('ed-new-h-plus','heightPlus',()=>newH=Math.min(31,newH+1))])}
          <Button id="ed-new-confirm" label={label('create')} w={210} h={44} accent onClick={()=>{newBlank(newW,newH);closeModal()}}/>
        </UiEntity>}
        {modal==='code'&&<UiEntity uiTransform={{width:"100%",flexDirection:"column",alignItems:"center",flexShrink:0,pointerFilter:"none"}}>
          <Text value={label('codeHint')} w="100%" h={42} size={18} wrap/>
          {field(label('pasteCode'),editor.importText,v=>editor.importText=v.slice(0,4096),v=>{importCode(v.slice(0,4096));if(editor.statusKind==='ok')closeModal()})}
          <UiEntity uiTransform={{flexDirection:'row',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
            <Button id="ed-import" label={label('import')} w={170} h={46} accent onClick={()=>{importCode(editor.importText);if(editor.statusKind==='ok')closeModal()}}/>
            <Space w={15}/><Button id="ed-copy" label={label('copy')} icon="icons/icon_code.png" w={190} h={46} onClick={copyEditorCode}/>
          </UiEntity>
          <Space h={8}/><Feedback w={inner} h={55} value={editor.status} kind={editor.statusKind}/>
        </UiEntity>}
        {modal==='exit'&&<UiEntity uiTransform={{width:"100%",flexDirection:"column",alignItems:"center",flexShrink:0,pointerFilter:"none"}}>
          <Text value={label('exitHint')} w="100%" h={72} wrap size={21}/>
          <Button id="ed-exit-confirm" label={label('exit')} w={220} h={48} danger onClick={()=>{closeModal();exitEditor()}}/>
        </UiEntity>}
        {(modal==='check'||modal==='testError')&&<Feedback w={inner} h={80} value={editor.status} kind={editor.statusKind}/>}
        <Space h={8}/>
        <UiEntity uiTransform={{width:'100%',flexDirection:'row',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>
          {modal!=='check'&&modal!=='testError'&&<Button id="ed-modal-back" label={label('back')} w={142} h={43} onClick={back}/>}
          {modal!=='check'&&modal!=='testError'&&<Space w={12}/>}
          <Button id="ed-modal-close" label={t('common.close')} w={145} h={43} onClick={closeModal}/>
        </UiEntity>
      </Card>
    </UiEntity>
  )
}

/** The success view is entered only after the storage acknowledgement. */
const PublishDialog=(props:{layout:ReturnType<typeof editorViewport>})=>{
  const phone=mobile(),w=Math.min(phone?610:620,props.layout.width*.84)
  const state=publishFeedback
  const phase=(state.phase==='published'||state.phase==='error')&&state.startedAt>0&&Date.now()-state.startedAt<850?'publishing':state.phase
  const h=phase==='summary'?366:phase==='confirm'?258:244
  const inner=w-36
  const ready=canPublishEditorLevel()
  const tested=hasCompletedEditorTest()
  const row=(key:string,value:string,color=PAL.text)=><UiEntity uiTransform={{width:'100%',height:29,flexDirection:'row',alignItems:'center',pointerFilter:'none'}}>
    <OutlineLabel value={label(key)} width="40%" height={28} fontSize={18} color={PAL.dim} align="middle-left"/>
    <OutlineLabel value={short(value,28)} width="60%" height={28} fontSize={18} color={color} align="middle-right"/>
  </UiEntity>
  const footer=(children:any)=><UiEntity uiTransform={{width:'100%',height:48,flexDirection:'row',justifyContent:'center',alignItems:'center',pointerFilter:'none'}}>{children}</UiEntity>
  const close=<Button id="ed-pub-close" label={t('common.close')} w={145} h={45} onClick={closeModal}/>
  return <UiEntity uiTransform={{positionType:'absolute',position:{left:0,right:0,top:0,bottom:0},flexDirection:'column',justifyContent:'center',alignItems:'center',pointerFilter:'block'}}
    uiBackground={{color:Color4.create(0,0,0,.72)}}>
    <Card width={w} height={Math.min(h,props.layout.height-40)} pad={18} justify="center" block>
      {phase==='summary'&&<UiEntity uiTransform={{width:'100%',flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
        <OutlineLabel value={label('publish').toUpperCase()} color={PAL.amber} width="100%" height={40} fontSize={28}/>
        <Space h={4}/>
        <OutlineLabel value={proposedPublicName()||title()} width="100%" height={34} color={PAL.text} fontSize={24}/>
        {row('publishCreator',creatorName()||'—')}
        {row('size',sizeText())}
        {row('counts',counts())}
        {row('publishTest',tested?label('publishPassed')+' · '+testProof.proof.length/3:label('publishNotTested'),tested?PAL.good:PAL.bad)}
        <Space h={9}/>
        <Text value={!hasPublishName()?label('publishNeedName'):!tested?label('publishNeedTest'):!hasCreatorWallet()?label('publishNeedProfile'):label('publishPublicHint')} w={inner} h={48} size={18} wrap/>
        <Space h={8}/>
        {footer([close,<Space w={12}/>,<Button id="ed-pub-review" label={label(!hasPublishName()?'save':!tested?'test':'publish')} w={190} h={46} accent
          disabled={hasPublishName()&&tested&&!ready} onClick={()=>{if(!hasPublishName())openModal('save');else if(!tested){closeModal();runTest()}else if(ready)state.phase='confirm'}}/>])}
      </UiEntity>}
      {phase==='confirm'&&<UiEntity uiTransform={{width:'100%',flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
        <OutlineLabel value={label('publishConfirm')} color={PAL.amber} width="100%" height={38} fontSize={27}/>
        <OutlineLabel value={proposedPublicName()} width="100%" height={34} fontSize={22}/>
        <Text value={label('publishConfirmHint')} w={inner} h={62} size={18} wrap/>
        <Space h={12}/>
        {footer([<Button id="ed-pub-back" label={label('back')} w={145} h={45} onClick={()=>state.phase='summary'}/>,<Space w={12}/>,
          <Button id="ed-pub-confirm" label={label('publishConfirmAction')} icon="icons/icon_check.png" w={215} h={46} accent onClick={confirmPublication}/>])}
      </UiEntity>}
      {phase==='publishing'&&<UiEntity uiTransform={{width:'100%',flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
        <UiEntity uiTransform={{height:66,flexDirection:'row',alignItems:'center',justifyContent:'center',pointerFilter:'none'}}>
          {[0,1,2].map(i=>{
            const lift=Math.max(0,Math.sin(Date.now()/170-i*1.1))*18
            return <UiEntity key={i} uiTransform={{width:24,height:24,borderRadius:8,margin:{left:6,right:6,bottom:lift},pointerFilter:'none'}} uiBackground={{color:PAL.rim}}/>
          })}
        </UiEntity>
        <OutlineLabel value={label('publishing')} color={PAL.amber} width="100%" height={42} fontSize={28}/>
        <Text value={label('publishWaiting')} w={inner} h={42} size={18} wrap/>
      </UiEntity>}
      {phase==='published'&&<UiEntity uiTransform={{width:'100%',flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
        <UiEntity uiTransform={{width:60,height:60,borderRadius:30,justifyContent:'center',alignItems:'center',pointerFilter:'none'}} uiBackground={{color:PAL.goodDark}}>
          <Img file="icons/icon_check.png" h={40}/>
        </UiEntity>
        <OutlineLabel value={label('published').toUpperCase()} color={PAL.good} width="100%" height={44} fontSize={30}/>
        <Text value={state.name} w={inner} h={32} color={PAL.text} size={22}/>
        <Space h={8}/>{close}
      </UiEntity>}
      {phase==='error'&&<UiEntity uiTransform={{width:'100%',flexDirection:'column',alignItems:'center',pointerFilter:'none'}}>
        <OutlineLabel value={label('publishFailed')} color={PAL.bad} width="100%" height={40} fontSize={26}/>
        <Text value={state.error==='offlineDebug'?t('mine.offlineDebug'):state.error==='connecting'?t('mine.connecting'):label('publishError.'+(state.error||'storage'))} w={inner} h={74} size={19} wrap/>
        {footer([close,<Space w={12}/>,<Button id="ed-pub-retry" label={label('back')} w={145} h={45} accent onClick={resetPublishFeedback}/>])}
      </UiEntity>}
    </Card>
  </UiEntity>
}

/** A dedicated editor HUD, independent of the gameplay HUD and shared camera layout. */
export const EditorUI=()=>{
  const layout=editorViewport()
  if(editor.panelOpen&&modal==='publish')return <PublishDialog layout={layout}/>
  if(editor.panelOpen&&modal!=='tools')return <Dialog layout={layout}/>
  return (
    <UiEntity uiTransform={{width:'100%',height:'100%',pointerFilter:'none'}}>
      <Header layout={layout}/>
      <SideControls layout={layout}/>
      {!mobile()&&<Dock rect={layout.dock}/>}
      <Palette rect={layout.tray}/>
      {editor.panelOpen&&modal==='tools'&&<ToolsDropdown layout={layout}/>}
    </UiEntity>
  )
}

export const editorAvailable=()=>true
