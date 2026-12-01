import {useCallback,useEffect,useRef,useState} from 'react'
import CameraCamp,{type PhotoCapture} from '../camera/CameraCamp'
import type {PoseCandidate} from '../camera/PlayerTracker'
import type {PoseFrame} from '../camera/pose'
import {ForestBackdrop} from '../game/ForestScene'
import {QuizSpeech} from '../party/QuizSpeech'
import RunnerCharacter,{type CharacterId} from './RunnerCharacter'
import CharacterPicker from './CharacterPicker'
import {DuoTracker} from './DuoTracker'
import {MonsterWorld,MONSTER_WORLD} from './MonsterWorld'
import {SquatControl} from './SquatControl'
import ReviveQuiz from './ReviveQuiz'
import GloryWall from './GloryWall'
import GlorySubmission from './GlorySubmission'
import type {GloryDraft} from './gloryStore'
import './squat-monster.css'

type Phase='ready'|'waiting'|'playing'|'over'|'quiz'|'recovering'|'finished'
const BEST_KEY='gymgogo.squat-monster.best.v1'
function savedBest(players:1|2=1) {
  try {const n=Number(localStorage.getItem(BEST_KEY+(players===2?'.duo':'')));return Number.isSafeInteger(n)&&n>=0?n:0}
  catch {return 0}
}

export default function SquatMonster({onExit,players=1}:{onExit:()=>void;players?:1|2}) {
  const control=useRef(new SquatControl(players===2))
  const secondControl=useRef(new SquatControl(true))
  const duoTracker=useRef(new DuoTracker())
  const playerCount=players
  const countRef=useRef<1|2>(players);countRef.current=playerCount
  const duoSeen=useRef([-Infinity,-Infinity])
  const [secondDepth,setSecondDepth]=useState(.5)
  const secondDepthRef=useRef(.5)
  const [trackingNotice,setTrackingNotice]=useState('')
  const screenRoot=useRef<HTMLDivElement>(null)
  const world=useRef(new MonsterWorld())
  const [view,setView]=useState(()=>world.current.reset(.5,players===2?.5:undefined))
  const [phase,setPhase]=useState<Phase>('ready')
  const phaseRef=useRef<Phase>('ready')
  const [depth,setDepth]=useState(.5)
  const depthRef=useRef(.5)
  const [best,setBest]=useState(()=>savedBest(players))
  const bestRef=useRef(best)
  const lastObservation=useRef(-Infinity)
  const [reviveUsed,setReviveUsed]=useState(false)
  const reviveUsedRef=useRef(false)
  const [usedSlots,setUsedSlots]=useState([false,false])
  const slotsRef=useRef([false,false])
  const [reviveOwner,setReviveOwner]=useState<number|null>(null)
  const [character,setCharacter]=useState<CharacterId>('slime')
  const [avatar,setAvatar]=useState<string|null>(null)
  const [secondCharacter,setSecondCharacter]=useState<CharacterId>('ghost')
  const [secondAvatar,setSecondAvatar]=useState<string|null>(null)
  const [wallOpen,setWallOpen]=useState(false)
  const [submissionOpen,setSubmissionOpen]=useState(false)
  const [scoreSaved,setScoreSaved]=useState(false)
  const [draft,setDraft]=useState<GloryDraft|null>(null)
  const round=useRef<GloryDraft|null>(null)
  const finalized=useRef(false)
  const restartAfterPrompt=useRef(false)
  const appearance=useRef([{id:character,image:avatar??undefined},{id:secondCharacter,image:secondAvatar??undefined}])
  appearance.current=[{id:character,image:avatar??undefined},{id:secondCharacter,image:secondAvatar??undefined}]
  const [cameraExpanded,setCameraExpanded]=useState(false)
  const photoCapture=useRef<PhotoCapture|null>(null)
  const photoReady=useCallback((capture:PhotoCapture|null)=>{photoCapture.current=capture},[])
  const [voiceEnabled,setVoiceEnabled]=useState(true)
  const voiceEnabledRef=useRef(true);voiceEnabledRef.current=voiceEnabled
  const [speechNotice,setSpeechNotice]=useState('')
  const speech=useRef(new QuizSpeech())
  const runVersion=useRef(0)
  const recoverySpeechReady=useRef(true)
  const lastSpokenCount=useRef<number|null>(null)
  const say=useCallback((text:string)=>voiceEnabledRef.current?speech.current.play(text,true,setSpeechNotice,{role:'host',rate:1}):Promise.resolve(true),[])
  useEffect(()=>{if(!voiceEnabled){speech.current.cancel();setSpeechNotice('语音已关闭，文字提示保留。')}else setSpeechNotice('')},[voiceEnabled])
  useEffect(()=>()=>{runVersion.current++;speech.current.cancel()},[])
  const recoveryStarted=useRef<number|null>(null)
  const [countdown,setCountdown]=useState(3)
  const [notice,setNotice]=useState('开启摄像头，让上半身入镜，点击开始就能玩。')
  const transition=useCallback((next:Phase)=>{phaseRef.current=next;setPhase(next)},[])
  const beginRun=useCallback(()=>{
    control.current.center();secondControl.current.center()
    depthRef.current=.5;secondDepthRef.current=.5;setDepth(.5);setSecondDepth(.5)
    setView(world.current.reset(.5,countRef.current===2?.5:undefined));transition('playing')
    setNotice('上下移动躲开障碍！路线会时紧时松。')
  },[transition])
  useEffect(()=>{screenRoot.current?.scrollIntoView?.({block:'start'})},[])
  const onFrame=useCallback((frame:PoseFrame|null)=>{
    if(countRef.current===2)return
    const now=performance.now()
    if (document.hidden || !frame || now-frame.timestamp>500) return
    const reading=control.current.update(frame)
    if (!reading) return
    lastObservation.current=now
    if (phaseRef.current==='waiting') {
      beginRun()
    } else {
      depthRef.current=reading.depth;setDepth(reading.depth)
    }
  },[beginRun])
  const onCandidates=useCallback((poses:PoseCandidate[],timestamp:number)=>{
    const received=performance.now()
    if(countRef.current!==2||document.hidden||!Number.isFinite(timestamp)||received-timestamp>2000)return
    const pair=duoTracker.current.select(poses,timestamp)
    const captured=[false,false]
    pair.forEach((pose,i)=>{
      if(!pose)return
      const reading=(i===0?control:secondControl).current.update({...pose,timestamp})
      if(!reading)return
      duoSeen.current[i]=received;captured[i]=true
      if(i===0){depthRef.current=reading.depth;setDepth(reading.depth)}
      else{secondDepthRef.current=reading.depth;setSecondDepth(reading.depth)}
    })
    lastObservation.current=Math.min(...duoSeen.current)
    setTrackingNotice(`玩家 1：${captured[0]?'已捕捉':'待入镜'} · 玩家 2：${captured[1]?'已捕捉':'待入镜'}。${captured.every(Boolean)?'可以上下移动啦！':'面向镜头分站左右，不需要双脚入镜。'}`)
    if(phaseRef.current==='waiting'&&received-lastObservation.current<=1500)beginRun()
  },[beginRun])

  useEffect(()=>{
    let animation=0,last=performance.now()
    const tick=(now:number)=>{
      const elapsed=now-last;last=now
      if (phaseRef.current==='recovering') {
        if(!recoverySpeechReady.current || document.hidden || now-lastObservation.current>(countRef.current===2?1500:500) || elapsed>250) {
          recoveryStarted.current=null;setCountdown(3);lastSpokenCount.current=null
        } else {
          recoveryStarted.current??=now
          const left=Math.max(0,3-Math.floor((now-recoveryStarted.current)/1000))
          setCountdown(left)
          if(left>0&&lastSpokenCount.current!==left){lastSpokenCount.current=left;void say(String(left))}
          if(left===0) {
            control.current.center();depthRef.current=.5;setDepth(.5)
            secondControl.current.center();secondDepthRef.current=.5;setSecondDepth(.5)
            setView(world.current.revive());transition('playing')
            setNotice('复活成功！前方已清空，准备迎接新障碍。本局复活机会已使用。')
            void say('复活成功，出发！')
          }
        }
      }
      if (phaseRef.current==='playing' && !document.hidden && elapsed<=250) {
          const next=world.current.step(elapsed/1000,depthRef.current,countRef.current===2?secondDepthRef.current:undefined)
          setView(next)
          if (next.over) {
            const remaining=slotsRef.current.slice(0,countRef.current).filter(used=>!used).length
            const line=reviveUsedRef.current?'哎呀，复活机会已经用完啦！小怪兽需要休息一下，再来挑战纪录吧！':countRef.current===2?`玩家 ${(next.hitPlayer??0)+1} 撞到了！本轮结束，还有 ${remaining} 次答题复活机会，答对救回全队！`:'哎呀，撞到了！你还有一次答题复活机会，答对就能继续冒险！'
            transition('over');setNotice(line);void say(line)
            if (next.score>bestRef.current) {
              bestRef.current=next.score;setBest(next.score)
              try {localStorage.setItem(BEST_KEY+(countRef.current===2?'.duo':''),String(next.score))} catch {/* best remains available for this visit */}
            }
          }
      }
      animation=requestAnimationFrame(tick)
    }
    animation=requestAnimationFrame(tick)
    return()=>cancelAnimationFrame(animation)
  },[transition,say])

  function start() {
    round.current={id:crypto.randomUUID(),mode:playerCount===2?'duo':'solo',score:0,avatars:appearance.current.slice(0,playerCount).map(a=>({...a}))}
    finalized.current=false;restartAfterPrompt.current=false;setDraft(null);setScoreSaved(false);setSubmissionOpen(false);setWallOpen(false)
    runVersion.current++;speech.current.cancel();setSpeechNotice('')
    setReviveUsed(false);reviveUsedRef.current=false;recoveryStarted.current=null
    slotsRef.current=[false,false];setUsedSlots([false,false]);setReviveOwner(null)
    if (performance.now()-lastObservation.current<=(playerCount===2?1500:500)) {
      beginRun()
    } else {
      transition('waiting');setNotice(playerCount===2?'准备好了！两位玩家分站镜像左右，上半身都入镜后自动开局。':'准备好了！开启摄像头，上半身一入镜就自动开局。')
    }
  }
  function reviveResult(correct:boolean,message:string) {
    setNotice(message)
    if(correct) {
      const version=runVersion.current
      recoverySpeechReady.current=false
      void say('回答正确！回到镜头前，准备复活。').then(()=>{if(runVersion.current===version)recoverySpeechReady.current=true})
      lastObservation.current=-Infinity;recoveryStarted.current=null;setCountdown(3)
      transition('recovering')
    } else {
      transition('over');setReviveOwner(null)
      const extra=reviveUsedRef.current?'复活机会已用完，再来一局吧！':'另一位玩家还可以尝试答题复活。'
      setNotice(message+extra);void say(message+extra)
    }
  }
  function claimRevive(owner:number) {
    const spent=[...slotsRef.current];spent[owner]=true
    slotsRef.current=spent;setUsedSlots(spent);setReviveOwner(owner)
    const exhausted=spent.slice(0,countRef.current).every(Boolean)
    reviveUsedRef.current=exhausted;setReviveUsed(exhausted);transition('quiz')
  }
  const finishRun=useCallback((restart=false)=>{
    if(finalized.current||!round.current||phaseRef.current!=='over')return
    finalized.current=true;restartAfterPrompt.current=restart
    const completed={...round.current,score:world.current.snapshot().score}
    setDraft(completed);setSubmissionOpen(true);transition('finished')
  },[transition])
  useEffect(()=>{if(phase==='over'&&reviveUsed)finishRun()},[phase,reviveUsed,finishRun])
  function dismissSubmission(){setSubmissionOpen(false);if(restartAfterPrompt.current)start()}
  const r=MONSTER_WORLD
  const headline=phase==='ready'?'上半身入镜，点开始就玩':phase==='waiting'?'上半身入镜，马上开局':phase==='quiz'?'答题赢取复活':phase==='recovering'?'回到镜头前，准备复活':phase==='over'||phase==='finished'?'本次冒险结束':'上下移动，躲开障碍'
  const spriteY=phase==='ready'?r.top+depth*(r.bottom-r.top):view.y
  return <div ref={screenRoot} className="app-shell squat-monster-shell">
    <header className="topbar">
      <strong>{playerCount===2?'双人同屏躲障碍':'单人怪兽躲障碍'} <span>Squat Monster</span></strong>
      <button className="help-button" onClick={onExit}>{playerCount===2?'返回多人派对':'返回单人挑战'}</button>
    </header>
    <main className="squat-monster-layout">
      <section className="squat-monster-game" aria-label="怪兽躲障碍游戏">
        <div className="squat-monster-heading"><div><span className="eyebrow">彩蛋玩法</span><h1>{headline}</h1></div>
          <div className="squat-monster-scores"><span>本局 <strong aria-label="本局得分">{view.score}</strong></span><span>最高 <strong aria-label="最高得分">{best}</strong></span></div>
        </div>
        {['ready','over','finished'].includes(phase)&&<button className="monster-glory-entry" onClick={()=>setWallOpen(true)}>
          <span className="monster-glory-trophy" aria-hidden="true">🏆</span>
          <span><strong>怪兽荣耀墙 · 积分榜</strong><small>独行勇者榜 / 默契搭档榜 · 看看谁是躲障碍高手</small></span>
          <b>查看榜单 →</b>
        </button>}
        {(phase==='ready'||phase==='over')&&<>
          {playerCount===2&&<p>镜像左侧：玩家 1 · 镜像右侧：玩家 2。各控一个伙伴，任何一人撞柱本轮结束。每人一次答题机会，可救回全队，合计最多复活两次。</p>}
          <CharacterPicker selected={character} image={avatar} onSelect={setCharacter} onImage={setAvatar} playerName={playerCount===2?'玩家 1（镜像左侧）':undefined} capture={()=>photoCapture.current?.(playerCount===2?0:undefined)??{error:'请先开启摄像头。'}}/>
          {playerCount===2&&<CharacterPicker selected={secondCharacter} image={secondAvatar} onSelect={setSecondCharacter} onImage={setSecondAvatar} playerName="玩家 2（镜像右侧）" capture={()=>photoCapture.current?.(1)??{error:'请先开启摄像头。'}}/>}
        </>}
        <div className="squat-monster-stage" role="img" aria-label={'森林障碍场景，本局得分 '+view.score}>
          <ForestBackdrop/>
          <div className="monster-scenery" aria-hidden="true">
            <div className="monster-moon"/>
            {Array.from({length:14},(_,i)=><span key={i} className="monster-spark" style={{left:(i*37%97)+'%',top:(i*23%88)+'%',animationDelay:-(i*.7)+'s'}}>✦</span>)}
            <div className="monster-mountains"/><div className="monster-garden">🍄　✿　🌿　🍄　✿　🌿　🍄</div>
          </div>
          <span className="monster-route-label">{view.intensity>.65?'⚡ 急弯挑战':view.intensity>.3?'✦ 起伏森林':'☘ 轻松路段'}</span>
          {view.obstacles.map(obstacle=><div key={obstacle.id} className="squat-monster-obstacle" style={{left:obstacle.x/r.width*100+'%',width:r.obstacleWidth/r.width*100+'%'}}>
            <i style={{top:0,height:(obstacle.center-obstacle.gap/2)/r.height*100+'%'}}/>
            <i style={{bottom:0,height:(r.height-obstacle.center-obstacle.gap/2)/r.height*100+'%'}}/>
          </div>)}
          <div className="squat-monster-sprite" style={{left:r.playerX/r.width*100+'%',top:spriteY/r.height*100+'%'}}>
            <RunnerCharacter id={character} image={avatar} crashed={phase==='over'||phase==='quiz'}/>
            {playerCount===2&&<b className="monster-player-tag">P1</b>}
          </div>
          {playerCount===2&&<div className="squat-monster-sprite monster-player-two" style={{left:(r.playerX+80)/r.width*100+'%',top:(phase==='ready'?r.top+secondDepth*(r.bottom-r.top):view.ys[1]??270)/r.height*100+'%'}}>
            <RunnerCharacter id={secondCharacter} image={secondAvatar} crashed={phase==='over'||phase==='quiz'}/><b className="monster-player-tag">P2</b>
          </div>}
          {phase!=='playing'&&<div className="squat-monster-overlay"><strong>{phase==='ready'?'身体向上 ↑ · 向下 ↓':phase==='waiting'?'准备好就入镜！':phase==='quiz'?'答对才能复活':phase==='recovering'?'入镜后倒计时 '+countdown:'本局得分 '+view.score}</strong></div>}
        </div>
        <p role="status">{notice}</p>
        {playerCount===2&&trackingNotice&&<p role="status">{trackingNotice}</p>}
        {speechNotice&&<p role="status">{speechNotice}</p>}
        <p className="monster-revive-status">{playerCount===2?`✦ 玩家 1：${usedSlots[0]?'已使用':'剩 1 次'} · 玩家 2：${usedSlots[1]?'已使用':'剩 1 次'} · 本地 Qwen3.5:9B`:reviveUsed?'✦ 本局答题复活机会已使用':'✦ 本局可答题复活 1 次 · 本地 Qwen3.5:9B'}</p>
        <div className="squat-monster-control"><label htmlFor="squat-depth">上半身位置</label><meter id="squat-depth" min={0} max={1} value={depth}/><span>{Math.round(depth*100)}%</span></div>
        {playerCount===2&&<div className="squat-monster-control"><label htmlFor="squat-depth-two">玩家 2 上半身位置</label><meter id="squat-depth-two" min={0} max={1} value={secondDepth}/><span>{Math.round(secondDepth*100)}%</span></div>}
        <div className="squat-monster-actions">
          {phase==='ready'&&<button className="primary-button" onClick={start}>开始游戏</button>}
          {phase==='over'&&<><button className="primary-button" onClick={()=>finishRun()}>结束本局，记录成绩</button><button onClick={()=>finishRun(true)}>重新开始</button></>}
          {phase==='finished'&&<><button className="primary-button" onClick={start}>重新开始</button>{draft&&!scoreSaved&&<button onClick={()=>setSubmissionOpen(true)}>保存本局成绩</button>}{scoreSaved&&<span role="status">已登上怪兽荣耀墙</span>}</>}
          {phase==='quiz'&&<button onClick={start}>放弃复活，重新开始</button>}
        </div>
        {Array.from({length:playerCount},(_,owner)=>(phase==='over'&&!usedSlots[owner]||phase==='quiz'&&reviveOwner===owner)&&<ReviveQuiz key={owner} playerName={playerCount===2?'玩家 '+(owner+1):undefined} onBegin={()=>claimRevive(owner)} onResult={reviveResult} onSpeak={say} voiceEnabled={voiceEnabled}/>)}
        <p className="squat-monster-instruction">点开始后，上半身入镜即开局。上下移动穿过间隙，每过一个得 1 分；短暂丢失识别时保持当前位置，入镜自动接着控制。</p>
      </section>
      <aside className={"squat-monster-camera "+(cameraExpanded?"is-expanded":"")} aria-label="跟随摄像头">
        <button className="monster-camera-expand" aria-expanded={cameraExpanded} onClick={()=>setCameraExpanded(v=>!v)}>{cameraExpanded?"收起摄像头设置":"展开摄像头设置"}</button>
        <CameraCamp playerLockKey="squat-monster-player" onPoseFrame={onFrame} onPoseCandidates={onCandidates} onRelockPlayers={()=>{duoTracker.current.reset();duoSeen.current=[-Infinity,-Infinity];if(countRef.current===2)lastObservation.current=-Infinity}} simultaneousPlayers={playerCount===2} screenRoot={screenRoot} upperBody inferencePaused={phase==='quiz'} onVoiceEnabledChange={setVoiceEnabled} statusSpeechEnabled={false} onPhotoCaptureReady={photoReady} controlHint={playerCount===2?'两人保持镜像左右站位，各自上下移动控制自己的伙伴':'上半身往上，怪兽上升；往下，怪兽下降'}/>
      </aside>
    </main>
    {submissionOpen&&draft&&<GlorySubmission draft={draft} onClose={dismissSubmission} onSaved={()=>{setScoreSaved(true);setSubmissionOpen(false);restartAfterPrompt.current=false;setWallOpen(true)}}/>}
    {wallOpen&&<GloryWall initialMode={playerCount===2?'duo':'solo'} onClose={()=>setWallOpen(false)}/>}
  </div>
}
