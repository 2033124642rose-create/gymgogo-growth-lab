import SquatMonster from '../squat-monster/SquatMonster'
import ExerciseSetup from './ExerciseSetup'
import { EXERCISES } from '../exercise/config'
import type { ExerciseType } from '../exercise/types'
import { useVoiceActions } from './useVoiceActions'
import ForestPartner from '../game/ForestPartner'
import {PartnerBattle, type PartnerState} from '../game/PartnerBattle'
import {gameStarted} from '../analytics/client'
import {useAnalyticsActive} from '../analytics/Analytics'
import { HATS, HAT_IDS, defaultHat } from '../ar/hats'
import type { HatId } from '../ar/hats'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Flag, Leaf, Pause, Play, ShieldCheck, SkipForward, Trophy, Users, Volume2, X } from 'lucide-react'
import CameraCamp from '../camera/CameraCamp'
import type { BattleRecognition } from '../camera/CameraCamp'
import type { PoseFrame } from '../camera/pose'
import { BattleAudio } from '../game/BattleAudio'
import PartyMonster, { PartyBackdrop } from './PartyMonster'
import PartyFinal from './PartyFinal'
import { formatDuration } from '../settlement/review'
import { PARTY_LEVELS } from './levels'
import PartyQuiz from './PartyQuiz'
import { QuizSpeech } from './QuizSpeech'
import VoiceStudio from './VoiceStudio'
import {DEFAULT_VOICES} from './voiceProfiles'
import type {VoiceProfiles} from './voiceProfiles'
import { QuizCoordinator } from './QuizCoordinator'
import { QUIZ_SAVE_KEY, quizPort, quizRequest } from './quizClient'
import type { QuizCredentials } from './quizClient'
import { PartySession, validateNames } from './PartySession'
import type { PartySnapshot } from './PartySession'
import './party.css'

export default function PartyGame({ onExit, solo = false }: { onExit: () => void; solo?: boolean }) {
  const [exercise, setExercise] = useState<ExerciseType | null>(null)
  const [monsterMode,setMonsterMode] = useState(false)
  const [playerExercises,setPlayerExercises]=useState<ExerciseType[]>(()=>Array(6).fill('squat'))
  const [hitDamage,setHitDamage]=useState(0)
  const pauseAt=useRef(0)
  const [taught, setTaught] = useState(false)
  const saveKey = solo ? QUIZ_SAVE_KEY + '.solo' : QUIZ_SAVE_KEY
  const partner = useRef(new PartnerBattle())
  const lastSoloFrame = useRef(-Infinity)
  const [pet, setPet] = useState({state:'idle' as PartnerState, damage:0, sequence:0})
  const petTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const showPet = useCallback((state: PartnerState, damage = 0) => {
    clearTimeout(petTimer.current)
    setPet(previous=>({state,damage,sequence:previous.sequence+1}))
    if (state!=='idle' && state!=='victory') petTimer.current=setTimeout(()=>setPet(previous=>({...previous,state:'idle',damage:0})),650)
  },[])
  useEffect(()=>()=>clearTimeout(petTimer.current),[])
  function resetPet(keepCooldown = false) {
    lastSoloFrame.current=-Infinity
    if (keepCooldown) partner.current.nextLevel()
    else partner.current=new PartnerBattle(EXERCISES[session.current?.exercise ?? exercise ?? 'squat'].combo)
    showPet('idle')
  }
  const [size, setSize] = useState(2)
  const [names, setNames] = useState(['', '', '', '', '', ''])
  const [error, setError] = useState('')
  const [knowledge,setKnowledge] = useState(false)
  const [voiceEnabled,setVoiceEnabled] = useState(true)
  const [voiceStudio,setVoiceStudio] = useState(false)
  const closeVoiceStudio=useCallback(()=>setVoiceStudio(false),[])
  const [voiceProfiles,setVoiceProfiles]=useState<VoiceProfiles>(()=>{
    try{const v=JSON.parse(localStorage.getItem('gymgogo.voice-profiles.v1')||'null');if(v&&['success','host','monster'].every(k=>typeof v[k]?.voiceURI==='string'&&v[k].voiceURI.length<500&&v[k].rate>=.7&&v[k].rate<=1.25&&v[k].pitch>=.6&&v[k].pitch<=1.5))return v}catch{/* device-local preferences only */}
    return structuredClone(DEFAULT_VOICES)
  })
  const [bingoRecording,setBingoRecording]=useState('')
  const recordingRef=useRef('')
  function changeRecording(url:string){if(recordingRef.current)URL.revokeObjectURL(recordingRef.current);recordingRef.current=url;setBingoRecording(url)}
  useEffect(()=>()=>{if(recordingRef.current)URL.revokeObjectURL(recordingRef.current)},[])
  function openVoiceStudio(){resultSpeech.current.cancel();if(session.current)mutate(game=>game.pause(performance.now()));setVoiceStudio(true)}
  function voicePanel(){return voiceStudio?<VoiceStudio profiles={voiceProfiles} onChange={v=>{setVoiceProfiles(v);try{localStorage.setItem('gymgogo.voice-profiles.v1',JSON.stringify(v))}catch{/* usable in memory */}}} recording={bingoRecording} onRecording={changeRecording} onClose={closeVoiceStudio}/>:null}

  const [bingo,setBingo] = useState(false)
  const resultSpeech = useRef(new QuizSpeech())
  const spokenResults = useRef(new Set<string>())
  useEffect(()=>{try{const values=JSON.parse(sessionStorage.getItem('gymgogo.quiz-spoken.v1')||'[]');if(Array.isArray(values))values.filter(v=>typeof v==='string').slice(-1000).forEach(v=>spokenResults.current.add(v))}catch{/* in-memory dedup remains available */}},[])
  const [capability,setCapability] = useState<{enabled:boolean;notice:string;soloSupported?:boolean}|null>(null)
  const [quizNotice,setQuizNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const busyRef = useRef(false)
  const credentials = useRef<QuizCredentials|null>(null)
  const coordinator = useRef<QuizCoordinator|null>(null)
  const lastSave = useRef('')
  const endedAt = useRef(0)
  const [recoverable,setRecoverable] = useState(()=>{try{return !!sessionStorage.getItem(saveKey)}catch{return false}})
  function persist(strict=false) {
    if(!session.current?.snapshot().knowledgeChallenge||!credentials.current)return
    try{
      const value=JSON.stringify({version:1,credentials:credentials.current,checkpoint:session.current.checkpoint(),startAt:startAt.current,endedAt:endedAt.current,pauseAt:pauseAt.current})
      if(value!==lastSave.current){sessionStorage.setItem(saveKey,value);lastSave.current=value}
    }catch{setQuizNotice('浏览器进度保存失败，已阻止新AI请求。请安全退出。');if(strict)throw Error('checkpoint_unavailable')}
  }
  function clearSave() {
    const previous=credentials.current
    credentials.current=null;coordinator.current=null;lastSave.current=''
    try{sessionStorage.removeItem(saveKey)}catch{/* explicit exit remains available */}
    setRecoverable(false)
    if(previous)void quizRequest('close',{partyId:previous.partyId},previous).catch(()=>{})
  }
  function quizEffects(effect:{levelWon:boolean;won:boolean}) {
    if(solo&&effect.levelWon)showPet('victory')
    if(effect.levelWon&&sound.current)audio.current?.victory()
    if(effect.won){endedAt.current=Date.now();setShowFinal(true);setSeconds(Math.floor((endedAt.current-startAt.current)/1000))}
  }
  async function toggleKnowledge(checked:boolean) {
    setKnowledge(checked);setError('');if(!checked)return
    try{
      const status=await quizRequest<NonNullable<typeof capability>>('status')
      setCapability(solo&&status.enabled&&!status.soloSupported
        ? {...status,enabled:false,notice:'此预览连接的问答服务尚未启用单人会话。你可取消勾选，体验纯运动。'}
        : status)
    }catch{setCapability({enabled:false,notice:'AI接口不可用，纯运动派对仍可使用。'})}
  }
  async function quizOperation(kind:'question'|'answer'|'pending',answer='') {
    if(busyRef.current||!coordinator.current)return
    busyRef.current=true;setBusy(true);setQuizNotice('')
    const active=coordinator.current
    try{
      const response=await (kind==='answer'?active.answer(answer):kind==='pending'?active.resumePending():active.requestQuestion())
      if(mounted.current&&coordinator.current===active){quizEffects(response.effect);sync()}
    }finally{busyRef.current=false;if(mounted.current)setBusy(false)}
  }
  async function changeKnowledgeLevel(action:'advance'|'retry', prepareAfterAdvance = false) {
    const game=session.current,c=credentials.current
    if(!game||busyRef.current||(action==='advance'&&game.snapshot().phase!=='levelWon'))return
    function transition(g: PartySession) {
      const now = performance.now()
      if (action === 'retry') return g.retryLevel(now)
      const previousLevel = g.snapshot().levelIndex
      g.nextLevel(now)
      if (prepareAfterAdvance && g.snapshot().levelIndex !== previousLevel) g.prepare(now)
    }
    if(!c){if(solo)resetPet(true);mutate(transition);return}
    busyRef.current=true;setBusy(true);setQuizNotice('')
    const before=game.snapshot()
    try{
      await quizRequest(action,{partyId:c.partyId,levelId:before.level.id,levelAttemptId:before.levelAttemptId},c)
      if(session.current===game){
        if(solo)resetPet(action==='advance')
        mutate(transition)
        setShowFinal(false)
      }
    }catch(e){setQuizNotice(e instanceof Error?e.message:'无法切换本关，请重试或退出。')}
    finally{busyRef.current=false;setBusy(false)}
  }
  function backToParty() {
    if(document.fullscreenElement===screenRoot.current)void document.exitFullscreen?.().catch(()=>{})
    session.current?.exit(performance.now());if(solo)resetPet();clearSave();session.current=null;setView(null);setImmersive(false);setQuizNotice('')
  }
  async function recoverParty() {
    if(busyRef.current)return
    busyRef.current=true;setBusy(true)
    try{
      const raw=sessionStorage.getItem(saveKey)
      if(!raw||raw.length>110000)throw Error('保存进度无效，请结束原挑战。')
      const saved=JSON.parse(raw)
      if(saved.version!==1||typeof saved.credentials?.token!=='string'||saved.credentials.token.length!==72||
        typeof saved.startAt!=='number'||!Number.isFinite(saved.startAt)||saved.startAt<=0||!Number.isFinite(saved.endedAt))throw Error('保存进度无效。')
      const game=PartySession.restore(JSON.stringify(saved.checkpoint),solo)
      if(saved.credentials.partyId!==saved.checkpoint.partyId)throw Error('派对凭据不匹配。')
      const state=await quizRequest<{levelId:string;levelAttemptId:number;closed:boolean;maxLevel:number}>('state',{partyId:saved.credentials.partyId},saved.credentials)
      if(state.closed)throw Error('这场派对已退出，不能重新出题。')
      if(state.levelId!==game.snapshot().level.id&&game.snapshot().phase==='levelWon')game.nextLevel(performance.now())
      if(state.levelAttemptId!==game.snapshot().levelAttemptId&&game.snapshot().phase==='levelFailed')game.retryLevel(performance.now())
      if(state.levelId!==game.snapshot().level.id||state.levelAttemptId!==game.snapshot().levelAttemptId)throw Error('本地与服务端进度不一致，已阻止继续调用。')
      saved.credentials.maxLevel=state.maxLevel
      if(solo) {
        setExercise(game.exercise)
        setTaught(true)
        partner.current=new PartnerBattle(EXERCISES[game.exercise].combo)
        showPet('idle')
      }
      analyticsRestored.current=true;session.current=game;credentials.current=saved.credentials;startAt.current=saved.startAt;endedAt.current=saved.endedAt;pauseAt.current=Number.isFinite(saved.pauseAt)?saved.pauseAt:0
      if(state.maxLevel===1)setQuizNotice('这是旧的第一关限定派对。若要体验三关，请结束本场后新建AI派对；不修改旧成绩或许可。')
      coordinator.current=new QuizCoordinator(game,quizPort(saved.credentials,setQuizNotice),()=>{persist(true);sync()})
      setSeconds(Math.floor(((endedAt.current||Date.now())-startAt.current)/1000));setKnowledge(true);setError('');sync()
      setShowFinal(game.snapshot().phase==='won')
    }catch(e){setError(e instanceof Error?e.message:'恢复失败，没有重新出题。')}
    finally{busyRef.current=false;setBusy(false)}
  }
  const [hats, setHats] = useState<HatId[]>(() => Array.from({length:6},(_,index) => defaultHat(index)))
  const session = useRef<PartySession | null>(null)
  const [view, setView] = useState<PartySnapshot | null>(null)
  useAnalyticsActive(view?.phase==='active')
  const analyticsRestored=useRef(false)
  const [immersive, setImmersive] = useState(false)
  const screenRoot = useRef<HTMLDivElement>(null)
  const [recognition, setRecognition] = useState<BattleRecognition>({title:'摄像头已关闭',hint:'请主动开启摄像头。',kind:'idle'})
  const audio = useRef<BattleAudio | null>(null)
  const sound = useRef(true)
  const mounted = useRef(false)
  const [effects, setEffects] = useState(true)
  const [audioReady, setAudioReady] = useState(false)
  const [hit, setHit] = useState(false)
  const hitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const startAt = useRef(0)
  const [seconds, setSeconds] = useState(0)
  const [confirmExit, setConfirmExit] = useState(false)
  const [showFinal,setShowFinal] = useState(false)
  const closeFinal=useCallback(()=>setShowFinal(false),[])
  const cancelExitButton = useRef<HTMLButtonElement>(null)
  const sync = useCallback(() => {
    const next = session.current?.snapshot()
    if (next) {
      if (!solo) {
        const resting=next.phase==='paused'||next.phase==='blocked'
        if(resting&&!pauseAt.current) pauseAt.current=Date.now()
        if(!resting&&pauseAt.current){startAt.current+=Date.now()-pauseAt.current;pauseAt.current=0}
        if(resting)setSeconds(Math.floor((pauseAt.current-startAt.current)/1000))
      }
      persist(); setView(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next) }
  }, [])
  useEffect(() => {
    mounted.current = true
    const player = new BattleAudio(); audio.current = player
    return () => { mounted.current = false; player.dispose(); audio.current = null; clearTimeout(hitTimer.current) }
  }, [])
  useEffect(() => {
    const check = () => {
      session.current?.check(performance.now(), document.hidden); sync()
      const phase = session.current?.snapshot().phase
      if (phase && phase !== 'won' && phase !== 'exited' && !pauseAt.current) setSeconds(Math.floor((Date.now() - startAt.current) / 1000))
    }
    const timer = setInterval(check, 200)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [sync])
  useEffect(() => {
    if (!confirmExit) return
    cancelExitButton.current?.focus()
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); setConfirmExit(false) }
      if (event.key === 'Tab') {
        event.preventDefault()
        const buttons = screenRoot.current?.querySelectorAll<HTMLButtonElement>('.party-exit-dialog button')
        if (buttons?.length) (document.activeElement === buttons[0] ? buttons[1] : buttons[0]).focus()
      }
    }
    window.addEventListener('keydown', keys, true)
    return () => window.removeEventListener('keydown', keys, true)
  }, [confirmExit])
  useEffect(()=>{
    if(!solo || view?.phase!=='active') return
    const game=session.current
    function tick() {
      const now=performance.now()
      const current=game?.snapshot()
      if(!current || session.current!==game || current.phase!=='active' || document.hidden || now-lastSoloFrame.current>700){
        partner.current.pause(now)
        return
      }
      partner.current.resume(now)
      const damage=partner.current.assist(now,Math.max(1,current.hp-partner.current.damage))
      if(damage){showPet('attack',damage);if(sound.current)audio.current?.strike()}
    }
    const timer=setInterval(tick,50)
    document.addEventListener('visibilitychange',tick)
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);partner.current.pause(performance.now())}
  },[solo,view?.phase,showPet])
  function mutate(action: (game: PartySession) => unknown) {
    if (!session.current) return
    const effect=action(session.current)
    if(solo && session.current.snapshot().phase!=='active'){
      partner.current.pause(performance.now())
      showPet('idle')
    }
    audio.current?.silence(); setHit(false); clearTimeout(hitTimer.current)
    if(effect&&typeof effect==='object'&&'levelWon' in effect)quizEffects(effect as {levelWon:boolean;won:boolean})
    sync()
  }
  const onFrame = useCallback((frame: PoseFrame | null) => {
    if (!session.current) return
    if (solo) {
      lastSoloFrame.current=frame ? performance.now() : -Infinity
      if (!frame) partner.current.pause(performance.now())
    }
    if (document.hidden || (frame && performance.now() - frame.timestamp > 700)) {
      if(solo){lastSoloFrame.current=-Infinity;partner.current.pause(performance.now())}
      session.current.check(performance.now(), true); sync(); return
    }
    const before=session.current.snapshot()
    const effect = session.current.frame(frame)
    const after=session.current.snapshot()
    if(before.phase==='preparing'&&after.phase==='active'){
      if(solo)gameStarted('solo','real','solo_prepare')
      else gameStarted('party','real',analyticsRestored.current?'party_restore':'party_flow')
    }
    if(solo && effect.attack){
      const now=performance.now()
      const damage=partner.current.rep(now,Math.max(1,before.hp-partner.current.damage))
      const combo=partner.current.energy===0
      if(after.phase!=='active')partner.current.pause(now)
      showPet(combo?'combo':effect.levelWon?'victory':'cheer',damage)
    }
    if (effect.countdown && sound.current) audio.current?.countdown()
    if (effect.attack) {
      setHitDamage(solo ? before.level.damage : Math.max(0,before.hp-after.hp))
      setHit(true); clearTimeout(hitTimer.current); hitTimer.current = setTimeout(() => {setHit(false);if(solo&&effect.levelWon)showPet('victory')}, solo||before.mixed?650:450)
      if (sound.current) setAudioReady(audio.current?.strike() ?? false)
    }
    if (effect.levelWon && sound.current) audio.current?.victory()
    if (effect.won) {
      setShowFinal(true)
      setSeconds(Math.floor((Date.now() - startAt.current) / 1000))
    }
    sync()
  }, [sync,solo,showPet])
  function prepare() {
    mutate(game => game.prepare(performance.now()))
    if (sound.current) void audio.current?.unlock().then(ready => { if (mounted.current && sound.current) setAudioReady(ready) })
  }
  async function createParty(event: React.FormEvent) {
    event.preventDefault()
    if (solo && (!exercise || !taught)) return
    if (solo) { partner.current = new PartnerBattle(EXERCISES[exercise ?? 'squat'].combo); showPet('idle') }
    const selected = solo ? ['冒险者'] : names.slice(0, size)
    const selectedHats = hats.slice(0,selected.length)
    const exercises=playerExercises.slice(0,selected.length)
    pauseAt.current=0
    analyticsRestored.current=false
    const issue = validateNames(selected,solo)
    if (issue) { setError(issue); return }
    if(busyRef.current)return
    if(knowledge){
      if(!capability?.enabled){setError(capability?.notice||'请先检查AI服务。');return}
      if(recoverable){setError('请先恢复或结束保存的AI派对，不能刷新后另起同一回合。');return}
      busyRef.current=true;setBusy(true)
      try{
        const c=await quizRequest<QuizCredentials>('party',solo?{players:1,mode:'solo'}:{players:size})
        credentials.current=c
        session.current=new PartySession(selected,selectedHats,{knowledgeChallenge:true,partyId:c.partyId,solo,exercise:exercise ?? undefined,exercises})
        startAt.current=Date.now();endedAt.current=0;persist(true)
        coordinator.current=new QuizCoordinator(session.current,quizPort(c,setQuizNotice),()=>{persist(true);sync()})
        setRecoverable(true);setSeconds(0);setError('');sync()
      }catch(e){setError(e instanceof Error?e.message:'无法创建AI派对。');session.current=null;clearSave()}
      finally{busyRef.current=false;setBusy(false)}
    }else{session.current = new PartySession(selected,selectedHats,{solo,exercise:exercise ?? undefined,exercises}); startAt.current = Date.now(); setSeconds(0); setError(''); sync()}
  }
  useEffect(()=>{
    if(!view?.knowledgeChallenge||busyRef.current||!coordinator.current||((solo||view?.mixed)&&hit))return
    if(view.phase==='quizGenerating'||view.phase==='quizJudging') {
      if(session.current?.pendingQuizOperation())void quizOperation('pending')
      else if(view.phase==='quizGenerating')void quizOperation('question')
    }
  },[view?.phase,view?.currentId,view?.levelAttemptId,solo,(solo||view?.mixed)&&hit])
  useEffect(()=>{
    const game=session.current, result=view?.quiz?.result
    if(!game||!view?.knowledgeChallenge||!result||!['turnComplete','levelWon','won','levelFailed'].includes(view.phase))return
    const key=[game.checkpoint().partyId,view.levelIndex,view.levelAttemptId,view.currentId,view.quiz?.question?.questionId,result.verdict].join('/')
    if(spokenResults.current.has(key)){
      if(result.verdict==='correct'&&view.phase==='turnComplete'){
        const timer=setTimeout(()=>{if(session.current===game&&game.snapshot().phase==='turnComplete'){game.next(performance.now());sync()}},700)
        return()=>clearTimeout(timer)
      }
      return
    }
    spokenResults.current.add(key)
    try{sessionStorage.setItem('gymgogo.quiz-spoken.v1',JSON.stringify([...spokenResults.current].slice(-1000)))}catch{/* no repeated speech within this page */}
    const correct=result.verdict==='correct'
    if(!correct&&result.verdict!=='incorrect')return
    let active=true
    setBingo(correct)
    if(sound.current){if(correct)audio.current?.quizSuccess();else audio.current?.quizFailure()}
    void resultSpeech.current.play(correct?'Bingo！':result.monsterReaction,voiceEnabled,setQuizNotice,{...voiceProfiles[correct?'success':'monster'],role:correct?'success':'monster',...(correct?{audioSrc:bingoRecording}:{})}).then(complete=>{
      if(!active||!complete||session.current!==game)return
      setBingo(false)
      if(correct&&game.snapshot().phase==='turnComplete'){game.next(performance.now());if(game.snapshot().mixed)game.prepare(performance.now(),true);sync()}
    })
    return()=>{active=false;resultSpeech.current.cancel();setBingo(false)}
  },[view?.phase,view?.currentId,view?.levelAttemptId,view?.levelIndex,view?.quiz?.result?.verdict])
  useEffect(()=>()=>resultSpeech.current.cancel(),[])
  useEffect(()=>{
    if (solo || !view || confirmExit || voiceStudio || view.phase!=='turnComplete' || view.knowledgeChallenge) return
    const timer=setTimeout(()=>mutate(game=>{game.next(performance.now());game.prepare(performance.now(),true)}),3000)
    return()=>clearTimeout(timer)
  },[solo,view?.phase,view?.currentId,confirmExit,voiceStudio])
  function exitLevel() {
    // Pause before confirmation so moving to the keyboard cannot score a rep behind the dialog.
    mutate(game => game.pause(performance.now())); setConfirmExit(true)
  }
  function effectsControls() {
    return <div className="party-sound"><button aria-pressed={effects} onClick={() => {
      sound.current = !effects; setEffects(!effects)
      if (!sound.current) audio.current?.silence()
      else void audio.current?.unlock().then(ready => { if (mounted.current && sound.current) setAudioReady(ready) })
    }}><Volume2 size={15}/>战斗音效：{effects ? '开' : '关'}</button><button onClick={() => {
      sound.current = true; setEffects(true)
      void audio.current?.unlock().then(ready => {
        if (mounted.current && sound.current) { setAudioReady(ready); if (ready) audio.current?.strike() }
      })
    }}>试听攻击音</button></div>
  }
  const canSpeakNext=view?.phase==='levelWon'&&!(view.knowledgeChallenge&&credentials.current?.maxLevel===1)
  const voiceMode = busy||showFinal||confirmExit||voiceStudio||bingo ? null :
    canSpeakNext ? 'next' : view?.phase==='won' ? 'final' :
    view?.phase==='ready' ? 'prepare' :
    view?.phase==='paused'||view?.phase==='blocked' ? 'resume' :
    (view?.phase==='turnComplete'&&!view.knowledgeChallenge)||(view?.phase==='preparing'&&view.message.includes('清空画面')) ? 'handoff' : null
  const voice=useVoiceActions(voiceMode, command=>{
    const game=session.current
    if(!game||busyRef.current)return
    const state=game.snapshot()
    if(command==='next'&&state.phase==='levelWon')void changeKnowledgeLevel('advance', true)
    if(command==='final'&&state.phase==='won')setShowFinal(true)
    if(command==='prepare'&&state.phase==='ready')prepare()
    if(command==='resume'&&(state.phase==='paused'||state.phase==='blocked')){
      mutate(g=>{g.resume(performance.now());if(g.snapshot().phase==='ready')g.prepare(performance.now())})
    }
    if(command==='handoff'){
      if(state.phase==='turnComplete'&&!state.knowledgeChallenge)mutate(g=>{g.next(performance.now());g.prepare(performance.now())})
      else if(state.phase==='preparing')mutate(g=>g.confirmHandoff())
    }
  })
  const voiceSettings=<div className="voice-operation"><label><input type="checkbox" checked={voice.enabled} onChange={e=>voice.toggle(e.target.checked)}/>开启语音操作</label>
    <small>仅在准备、休息、交接、切关或结算时聆听。浏览器可能通过其服务处理语音。GymGoGo 不保存录音。</small>
    {voice.notice&&<small role="status">{voice.notice}</small>}</div>
  const voiceHints={prepare:'可以说「准备挑战」',resume:'可以说「继续挑战」',handoff:'下一位可以说「我准备好了」',next:'可以说「下一关」或「继续冒险」',final:'可以说「查看结算」'}
  const commandControls = voice.enabled&&<div className="voice-operation">
    <small role="status">{voiceMode?voiceHints[voiceMode]:'当前阶段未聆听'} · {voice.notice}</small>
    {voiceMode&&<button type="button" disabled={busy} onClick={voice.startCommand}>重新聆听语音指令</button>}
  </div>
  function controls() {
    if (!view) return null
    const now = () => performance.now()
    if (view.phase === 'levelWon'&&view.knowledgeChallenge&&credentials.current?.maxLevel===1) return <div className="party-result"><Trophy/><strong>森林挑战完成</strong><span>{view.level.reward}</span><p>本场冒险范围为史莱姆森林；返回派对可重新选择玩法。</p><button onClick={backToParty}>返回派对</button></div>
    if (view.phase === 'levelWon') return <div className="party-result"><Trophy/><strong>{view.levelIndex===0?'第一关':'第二关'}合作完成</strong><span>{view.level.reward} · 本关团队 {view.total} 次</span><p>下一关已解锁。{voice.enabled?'可以说「下一关」或点击按钮。':'可以先休息。'}</p><button className="primary-button" disabled={busy} onClick={()=>void changeKnowledgeLevel('advance')}>下一关 · {PARTY_LEVELS[view.levelIndex+1].name}</button>{commandControls}<button onClick={()=>mutate(game=>game.pause(now()))}>休息</button><button onClick={exitLevel}>退出本关</button></div>
    if (view.phase === 'won') return <div className="party-result"><Trophy/><strong>三关合作完成</strong><span>全队累计 {view.teamTotal} 次 · {view.rewards.length} 枚徽章</span><button onClick={()=>setShowFinal(true)}>{solo?'查看结算':'查看全队贡献'}</button>{voice.enabled&&<p>可以说「查看结算」。</p>}{commandControls}<button onClick={onExit}>{solo?'返回玩法选择':'返回玩法选择'}</button></div>
    if (view.phase === 'exited') return <div className="party-result"><strong>{view.completedLevels?'派对已结束 · 未完成三关':'本关已退出 · 未通关'}</strong><span>累计实际完成 {view.teamTotal} 次，{view.rewards.length?`已获 ${view.rewards.length} 枚徽章，保留奖励`:'未获得通关奖励'}。</span><button onClick={onExit}>{solo?'返回玩法选择':'返回玩法选择'}</button></div>
    return <div className="party-actions">{commandControls}
      {view.phase === 'ready' && <button className="primary-button" onClick={prepare}><Play size={17}/>准备挑战</button>}
      {view.phase === 'preparing' && <>{!solo&&view.message.includes('清空画面')&&<button onClick={()=>mutate(game=>game.confirmHandoff())}>我准备好了</button>}<button onClick={() => mutate(game => game.cancel(now()))}>取消准备</button></>}
      {view.phase === 'active' && <strong className="party-active">真实动作计数中 · {view.exercise!=='squat' ? EXERCISES[view.exercise].hint : '下蹲后起立'}</strong>}
      {view.phase === 'turnComplete' && (() => {
        const finished=view.players.find(p=>p.id===view.currentId)!
        const next=view.players.find(p=>p.id===view.queue[0])!
        return <div className="party-handoff"><strong>{finished.name} · {EXERCISES[finished.exerciseType].name} {finished.count}/{finished.targetCount} 次</strong><p>下一位 {next.name} · {EXERCISES[next.exerciseType].name}。请上一位离开镜头。</p>{!view.knowledgeChallenge&&<button className="primary-button" onClick={() => mutate(game => game.next(now()))}>下一位玩家</button>}</div>
      })()}
      {(view.phase === 'paused' || view.phase === 'blocked') && <button className="primary-button" onClick={() => mutate(game => game.resume(now()))}>继续挑战</button>}
      {['ready','preparing','active','blocked','turnComplete'].includes(view.phase) && <button onClick={() => mutate(game => game.pause(now()))}><Pause size={15}/>休息</button>}
      {!solo&&['ready','preparing','active'].includes(view.phase) && <button onClick={() => mutate(game => game.skip(now()))}><SkipForward size={15}/>跳过本回合</button>}
      <button onClick={exitLevel}><X size={15}/>退出本关</button>
      <p>{view.phase === 'blocked' ? '本轮所有未完成玩家都已跳过。请继续、休息或退出；不会自动轮转。' : view.phase === 'paused' ? '休息不计数，所有进度保留。继续后需重新准备。' : solo?'准备后请让全身入镜。':'跳过保留次数并排到队尾；只让当前玩家一人入镜。'}</p>
    </div>
  }
  if (monsterMode) return <SquatMonster players={solo?1:2} onExit={()=>setMonsterMode(false)}/>

  if (!view) return <div className="app-shell party-shell"><header className="topbar"><strong className="party-wordmark"><Users/>GymGoGo · {solo?'单人伙伴':'本地派对'}</strong><button className="help-button" onClick={onExit}><ArrowLeft size={16}/>{solo?'返回玩法选择':'返回玩法选择'}</button></header>
    {voicePanel()}<button className="voice-studio-entry" onClick={openVoiceStudio}>声音工坊 · 选声音与试听</button><main className={solo?'party-setup':'party-setup party-setup-multiplayer'}><span className="eyebrow">{solo?'单人伙伴':'一台电脑 · 一个摄像头 · 一起玩'}</span><h1>{solo?'和伙伴一起闯关':'召集你的森林小队'}</h1><p>{solo?'选择运动，学习动作后闯三关；彩蛋玩法独立准备。':'选择轮流运动闯关，或双人同屏躲障碍。'}</p>{solo&&<ForestPartner {...pet} energy={0}/>}
      {!solo&&<section className="party-play-choices" aria-label="多人玩法">
        <h2>选择一起玩的方式</h2><div>
          <button type="button" aria-pressed={true}><strong>轮流运动闯关</strong><span>2–6 人 · 轮流上场 · 三关合作 · 可选 AI 问答</span></button>
          <button type="button" className="monster-recommended" onClick={()=>setMonsterMode(true)}><span className="monster-recommend-label">★ 推荐体验 · 彩蛋游戏</span><strong>双人同屏躲障碍</strong><span>2 人同时入镜 · 各控一个伙伴 · 每人一次答题复活</span><b className="monster-recommend-cta">一起躲障碍 →</b></button>
        </div><p>下方设置用于轮流运动闯关；双人同屏玩法直接选择角色后开始。</p>
      </section>}
      {solo&&<ExerciseSetup chooseMonster={()=>setMonsterMode(true)} selected={exercise} taught={taught} choose={value=>{setExercise(value);setTaught(false)}} finish={()=>setTaught(true)}/>}
      <form onSubmit={createParty}>{!solo&&<><label className="party-size">玩家人数<select aria-label="玩家人数" value={size} onChange={event => setSize(Number(event.target.value))}>{[2,3,4,5,6].map(n => <option key={n} value={n}>{n} 位玩家</option>)}</select></label>
        <div className="party-names">{names.slice(0,size).map((name,index) => <div key={index} className="party-player-setup"><label>玩家 {index+1}<input aria-label={`玩家 ${index+1} 昵称`} value={name} placeholder={`输入昵称（1–12字符）`} onChange={event => setNames(previous => previous.map((value,i) => i === index ? event.target.value : value))}/></label><label className="party-hat-choice">派对帽子<select aria-label={`玩家 ${index+1} 帽子`} value={hats[index]} onChange={event => setHats(previous => previous.map((value,i) => i===index ? event.target.value as HatId : value))}>{HAT_IDS.map(id => <option key={id} value={id}>{HATS[id].name}</option>)}</select></label><label>运动<select aria-label={'玩家 '+(index+1)+' 运动'} value={playerExercises[index]} onChange={event=>setPlayerExercises(previous=>previous.map((value,i)=>i===index?event.target.value as ExerciseType:value))}>{(Object.keys(EXERCISES) as ExerciseType[]).map(key=><option key={key} value={key}>{EXERCISES[key].name}{key==='rope-free-jump'?'（实验）':''}</option>)}</select></label><img className="party-hat-preview" src={HATS[hats[index]].src} alt={`玩家 ${index+1} 的${HATS[hats[index]].name}预览`}/></div>)}</div></>}
        {<div className="quiz-setup"><label><input type="checkbox" checked={knowledge} onChange={e=>void toggleKnowledge(e.target.checked)}/>开启 AI 知识挑战{import.meta.env.DEV?'（本地）':''}</label><p>{knowledge?(capability?.notice||'正在检查本地服务…'):'纯运动模式，不产生问答调用。'}</p></div>}
        {voiceSettings}{error && <p role="alert">{error}</p>}<button className="primary-button" type="submit" disabled={busy||(solo&&!taught)||(knowledge&&!capability?.enabled)}><Leaf size={18}/>{solo?'进入第一关':'创建派对 · 进入第一关'}</button>

      </form>{recoverable&&<div className="quiz-recovery"><p>此浏览器保存着一场AI派对。恢复沿用原题，不重新抽题；摄像头需重新主动开启。</p><button disabled={busy} onClick={()=>void recoverParty()}>{solo?'恢复上次 AI 冒险':'恢复上次 AI 派对'}</button><button disabled={busy} onClick={()=>{try{const old=JSON.parse(sessionStorage.getItem(saveKey)||'null');if(old?.credentials)credentials.current=old.credentials}catch{/* discard damaged save explicitly */}clearSave()}}>{solo?'结束保存的冒险':'结束保存的派对'}</button></div>}<p className="party-scope"><ShieldCheck size={16}/>纯运动进度只存当前页面；AI模式在此浏览器标签页保存恢复记录，服务端保存匿名题目与判定。视频不上传、不录制。无需真实姓名。AI服务可用性与调用额度以页面检查结果为准。</p>
    </main></div>

  const quizVisible=view.knowledgeChallenge&&(view.phase.startsWith('quiz')||view.phase==='levelFailed')&&!confirmExit&&!((solo||view?.mixed)&&hit)
  const level=view.level
  const hp=solo&&view.hp>0?Math.max(1,view.hp-partner.current.damage):view.hp
  const levelCleared=view.phase==='levelWon'||view.phase==='won'||view.completedLevels>view.levelIndex
  const current = view.players.find(player => player.id === view.currentId)!
  const currentIndex = view.players.findIndex(player => player.id === current.id) + 1
  const title = view.phase==='levelFailed'?'挑战失败':view.phase.startsWith('quiz')?'知识挑战 · 计数暂停':view.phase === 'paused' ? '休息中' : view.phase === 'blocked' ? '本关已暂停' : view.phase === 'turnComplete' ? '回合完成' : view.phase === 'levelWon' ? '本关通关！' : view.phase === 'won' ? '三关全通！' : view.phase === 'exited' ? '本关已退出' : view.phase === 'preparing' ? view.digit ? `准备开始 · ${view.digit}` : (view.exercise==='squat' ? '等待当前玩家入镜' : view.message) : view.phase === 'active' ? view.message : '等待准备'
  const cue = view.phase === 'preparing' && view.digit > 0 ? 'countdown' : view.phase === 'active' ? 'started' : (view.phase === 'levelWon'||view.phase === 'won') && !voice.enabled ? 'won' : undefined
  return <div className="app-shell party-shell"><header className="topbar"><strong className="party-wordmark"><Users/>GymGoGo · {solo?'单人伙伴':'本地派对'}</strong><span>{view.knowledgeChallenge?'AI知识挑战 · 服务端模型':solo?'纯运动 · 本局没有知识问答':'纯运动派对 · 本局没有知识问答'}</span><button className="help-button" onClick={() => { if (view.phase === 'won' || view.phase === 'exited') onExit(); else exitLevel() }}>{solo?'返回玩法选择':'返回玩法选择'}</button></header>
    {voicePanel()}{voiceSettings}<button className="voice-studio-entry" onClick={openVoiceStudio}>声音工坊 · 选声音与试听</button><main><div className="page-heading"><div><div className="eyebrow">LOCAL PARTY · 轮流出招，一起闯关</div><h1>{solo?'森林伙伴冒险':'森林小队，集结！'}</h1><p>不比速度，只为一起完成这场冒险。</p></div></div>
    <div ref={screenRoot} className={`game-layout party-battle party-theme-${level.theme} ${immersive ? 'is-battle-immersive' : ''}`} role={immersive ? 'dialog' : undefined} aria-modal={immersive || undefined} aria-label={immersive ? '沉浸式游戏战斗模式' : undefined}>
      <section className={`arena ${hit ? 'arena-hit' : ''}`} aria-label="派对怪兽战斗区"><div className="arena-top"><span className="level-badge"><Flag size={14}/>LEVEL 0{view.levelIndex+1}</span><span className="world-name">{level.name}</span><span className="demo-badge">LOCAL · {view.players.length}人</span></div>
        <div className="party-level-path" aria-label="关卡解锁进度">{PARTY_LEVELS.map((entry,i)=><span key={entry.id} aria-current={i===view.levelIndex?'step':undefined} className={i<view.completedLevels?'cleared':i===view.levelIndex?'current':'locked'}>{i<view.completedLevels?'✓ ':i>view.levelIndex?'🔒 ':''}{entry.name}</span>)}</div>
        <div className="arena-title"><h2>{level.name}</h2><p>{solo?`${EXERCISES[view.exercise].name}目标 ${level.target} 次 · 伙伴会帮你攻击`:`轮流出招 · 完成个人目标，为全队积累能量`}</p></div>
        <div className="monster-health"><div><span>{level.monster}</span><strong>{hp}<span> / {view.maxHp} HP</span></strong></div><div className="health-track" role="progressbar" aria-label="派对怪兽生命值" aria-valuemin={0} aria-valuemax={view.maxHp} aria-valuenow={hp}><div style={{width:`${hp/view.maxHp*100}%`}}/></div></div>
        <div className={solo?"partner-arena":"party-scene-wrapper"}><div className="scene"><PartyBackdrop theme={level.theme}/><div className="monster-speech">{view.quiz?.result?.verdict==='correct'?view.quiz.result.monsterReaction:levelCleared ? '好吧，这次是你们一起赢啦！' : view.knowledgeChallenge&&view.hp===0?'体力耗尽…最后的知识对决还没结束！':view.total ? '你们这支小队，有点默契！' : level.visual==='ghost'?'迷雾里，谁在叫我？':level.visual==='dragon'?'我的城堡，欢迎勇敢的小队！':'森林小队？让我再睡五分钟…'}</div><PartyMonster level={level} hit={hit} defeated={levelCleared} count={view.total} total={view.levelTarget}/>
          {view.phase === 'preparing' && <div className="ready-overlay" role="status"><strong>{view.digit || '等待就位'}</strong><span>当前玩家全身入镜 · 准备期间不计数</span></div>}
          {solo&&['attack','combo'].includes(pet.state)&&<div key={pet.sequence} className="partner-combo-flash">{pet.state==='combo'?'组合攻击':'伙伴助攻'}{pet.damage>0?' · −'+pet.damage+' HP':''}</div>}
          {hit && <div key={view.total} className="damage">−{hitDamage}</div>}
          {hit && <div key={`burst-${view.total}`} className="hit-burst" aria-hidden="true">{Array.from({length:6},(_,i)=><span key={i}/>)}</div>}
          {!solo&&levelCleared&&<div className="partner-combo-flash">全队组合攻击！</div>}
          {!solo&&hit&&current.count>0&&current.comboProgress===0&&!levelCleared&&<div className="partner-combo-flash">个人组合攻击！</div>}
          {levelCleared && <div className="victory"><Trophy/><strong>{level.name}通关！</strong><span>{level.reward}</span></div>}
          {levelCleared && <div className="confetti" aria-hidden="true">{Array.from({length:18},(_,i)=><i key={i} style={{left:`${4+i*5.3}%`,animationDelay:`${i%5*.12}s`,backgroundColor:['#bce58a','#dfcfef','#f5dda3'][i%3]}}/>)}</div>}
        </div>{solo&&<ForestPartner {...pet} comboTarget={EXERCISES[view.exercise].combo} featured energy={partner.current.energy}/>}</div><div className="arena-bottom"><span>{solo?`有效动作：${view.total} / ${view.levelTarget}`:`团队能量 ${(100*view.teamEnergy).toFixed(0)}%`}</span><span>{solo?'伙伴无法完成最后一击':'休息与跳过不会扣血'}</span></div>
      </section>
      <aside className="training-panel"><div className="panel-title"><span><Users size={18}/>小队观测营地</span><span className="local-tag">仅当前玩家入镜</span></div>
        {view.phase !== 'exited' && <CameraCamp playerLockKey={current.id+':'+view.levelIndex+':'+view.levelAttemptId+':'+view.attempt} detectMultiple={!solo} exerciseHint={view.exercise!=='squat'?EXERCISES[view.exercise].hint:undefined} voiceProfile={{...voiceProfiles.host,words:{waiting:'下一位勇者，请上场！',countdown:'准备出发！',started:'准备好了吗？挑战开始！',won:'漂亮！继续前进！'}}} hat={solo?undefined:{id:current.hat,playerId:current.id}} inferencePaused={voiceStudio||(view.knowledgeChallenge&&!['ready','preparing','active'].includes(view.phase))} onVoiceEnabledChange={setVoiceEnabled} screenRoot={screenRoot} onImmersiveChange={setImmersive} onRecognitionChange={setRecognition} onPoseFrame={onFrame} challengeCue={cue} countingMode/>}
        {!immersive && <><div className="party-current" role="status"><span>当前玩家 · #{currentIndex}</span><strong>{current.name} · {EXERCISES[current.exerciseType].name}</strong><b>{current.count} / {current.targetCount}</b>{!solo&&<span>连击 {current.comboProgress} / {EXERCISES[current.exerciseType].combo}</span>}<p>{title}</p></div>{effectsControls()}{effects && !audioReady && view.phase==='active' && <p className="audio-recovery">没有攻击音？点击试听攻击音；计数不受影响。</p>}</>}
      </aside>
      {immersive && <div className="battle-footer party-footer"><div className="battle-counter"><span>当前玩家 · #{currentIndex} {current.name}</span><span>{EXERCISES[current.exerciseType].name}</span><strong aria-live="polite"><b key={current.count}>{current.count}</b><em> / {current.targetCount}</em></strong><small>{!solo&&<>连击 {current.comboProgress}/{EXERCISES[current.exerciseType].combo} · </>}第 {view.levelIndex+1} / 3 关 · 本关 {view.total} 次 · 累计 {view.teamTotal} 次 · 经过时间 {formatDuration(seconds)}</small></div><div className="battle-recognition" role="status"><strong>{title}</strong><p>{recognition.title} · {view.message}</p></div><div className="battle-game-controls">{controls()}{effectsControls()}</div></div>}
      {confirmExit && <div className="modal-overlay"><section className="help-modal party-exit-dialog" role="dialog" aria-modal="true" aria-labelledby="party-exit-title"><h2 id="party-exit-title">退出本关？</h2><p>游戏已暂停。退出将结束整场派对，保留已获徽章与实际贡献，不算三关通关。</p><button ref={cancelExitButton} onClick={() => setConfirmExit(false)}>留在休息区</button><button onClick={() => { if (document.fullscreenElement === screenRoot.current) void document.exitFullscreen?.().catch(() => {}); setImmersive(false); mutate(game => game.exit(performance.now())); clearSave(); setConfirmExit(false) }}>确认退出本关</button></section></div>}
      {quizVisible&&<PartyQuiz solo={solo} companion={solo?<ForestPartner {...pet} comboTarget={EXERCISES[view.exercise].combo} energy={partner.current.energy}/>:undefined} view={view} notice={quizNotice} busy={busy} onAnswer={answer=>void quizOperation('answer',answer)} onRetryQuestion={()=>void quizOperation('question')} onPause={()=>mutate(game=>game.pause(performance.now()))} onSkip={()=>mutate(game=>game.skip(performance.now()))} onExit={backToParty} onRetryLevel={()=>void changeKnowledgeLevel('retry')}/>}
      {view.knowledgeChallenge&&quizNotice&&!view.phase.startsWith('quiz')&&view.phase!=='levelFailed'&&<p className="quiz-notice" role="status">{quizNotice}</p>}
      {bingo&&<div className="quiz-bingo" role="status"><strong>Bingo！</strong><span>{solo?'答对啦！冒险继续':'答对啦！小队接棒准备中'}</span></div>}
      {showFinal && view.phase==='won' && <PartyFinal solo={solo} result={view} seconds={seconds} onClose={closeFinal} onExit={onExit}/>}
    </div>
    {!immersive && <div className="party-action-dock" aria-label="派对操作">{controls()}</div>}
    <section className="party-roster" aria-label="小队贡献"><h2>{solo?'冒险记录':'小队状态'}</h2><p>团队能量 {(view.teamEnergy*100).toFixed(0)}% · 全队组合攻击 {view.teamCombos} 次</p><div>{view.players.map(player => <article key={player.id} className={view.currentId===player.id?'is-current':''}>
      <h3>{player.name}</h3><span className="party-roster-hat"><img src={HATS[player.hat].src} alt=""/>{HATS[player.hat].name}</span><span>{EXERCISES[player.exerciseType].name} · {player.turnStatus}</span>
      <strong>{player.count} / {player.targetCount} 次 · {(100*player.completionRate).toFixed(0)}%</strong><p>累计 {player.totalCount} 次 · 个人连击 {player.comboCount} 次 · AI {player.quizStatus}</p>
      <p>累计贡献 {player.teamContribution.toFixed(2)} 个完整任务</p></article>)}</div></section>
    </main></div>
}
