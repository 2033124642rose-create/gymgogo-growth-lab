import {useEffect,useRef,useState} from 'react'
import {quizRequest,type QuizCredentials} from '../party/quizClient'
import {validJudgment,validQuestion,type Question,type QuizOperation} from '../party/KnowledgeTurns'

type LocalReceipt={receipt?:{provider?:string;model?:string;label?:string}}
const isLocal=(value:LocalReceipt)=>value.receipt?.provider==='ollama'&&value.receipt.model==='qwen3.5:9b'

export default function ReviveQuiz({onBegin,onResult,onSpeak,voiceEnabled=true,playerName}:{onBegin:()=>void;onResult:(correct:boolean,message:string)=>void;onSpeak?:(text:string)=>unknown;voiceEnabled?:boolean;playerName?:string}) {
  const [question,setQuestion]=useState<Question|null>(null)
  const [answer,setAnswer]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [started,setStarted]=useState(false)
  const [label,setLabel]=useState('')
  const panel=useRef<HTMLElement>(null)
  const credentials=useRef<QuizCredentials|null>(null)
  const pending=useRef(false),alive=useRef(true),serial=useRef(0)
  const generations=useRef(0),judgments=useRef(0)
  const close=(c:QuizCredentials)=>{void quizRequest('close',{partyId:c.partyId},c,'ollama').catch(()=>{})}
  useEffect(()=>{
    alive.current=true
    panel.current?.scrollIntoView?.({block:'nearest',behavior:'smooth'})
    return()=>{alive.current=false;if(credentials.current)close(credentials.current)}
  },[])

  async function run() {
    if(pending.current || (question?judgments.current:generations.current)>=3) return
    pending.current=true;setBusy(true);setError('')
    if(!started){setStarted(true);onBegin();onSpeak?.('复活挑战来了，正在请本地 AI 出题。')}
    try {
      if(!credentials.current) {
        const c=await quizRequest<QuizCredentials>('party',{players:1,mode:'solo'},undefined,'ollama')
        if(!c?.partyId||!c.token)throw Error('本地问答会话异常，未复活。')
        if(!alive.current){close(c);return}
        credentials.current=c
      }
      const c=credentials.current
      const op:QuizOperation={partyId:c.partyId,levelId:'slime-forest',levelAttemptId:1,playerId:'player-1',operationId:++serial.current,kind:question?'judge':'question'}
      if(question){op.questionId=question.questionId;op.answer=answer.trim();judgments.current++}
      else generations.current++
      const value=await quizRequest<LocalReceipt&Record<string,unknown>>(op.kind,op,c,'ollama')
      if(!alive.current)return
      if(!isLocal(value))throw Error('本次回执未确认本地 Qwen3.5:9B，未复活。')
      if(!question) {
        if(!validQuestion(value))throw Error('出题格式异常，未复活。')
        setQuestion(value);setLabel(value.receipt?.label??'')
        onSpeak?.('复活挑战来了！'+value.question)
      } else {
        if(!validJudgment(value))throw Error('判题格式异常，未复活。')
        onResult(value.verdict==='correct',value.verdict==='correct'?'回答正确！回到镜头前，倒计时后复活。':(value.verdict==='uncertain'?'答案不确定，本次未复活。':'回答错误，本次未复活。')+value.explanation)
      }
    } catch(e) {
      if(alive.current)setError(e instanceof Error?e.message:'本地 AI 连接失败，未复活。')
    } finally {
      pending.current=false
      if(alive.current)setBusy(false)
    }
  }
  const exhausted=(question?judgments.current:generations.current)>=3
  return <section ref={panel} className="monster-revive" aria-label="AI 答题复活">
    <h2>{playerName?playerName+' · ':''}答对一道题，复活一次</h2>
    <p>{started?'本局只有这一次答题机会，答错或不确定都不能复活。':'每局一次，可选择答题复活，也可以直接重新开始。仅调用本地 Ollama。'}</p>
    {label&&<p>{label}</p>}
    {question&&<button type="button" disabled={!voiceEnabled||busy} onClick={()=>onSpeak?.('复活挑战来了！'+question.question)}>重新播报题目</button>}
    {question&&<form onSubmit={e=>{e.preventDefault();if(answer.trim())void run()}}>
      <h3>{question.question}</h3>
      <label htmlFor="revive-answer">你的答案</label>
      <textarea id="revive-answer" maxLength={120} value={answer} disabled={busy} onChange={e=>setAnswer(e.target.value)}/>
      <button className="primary-button" disabled={busy||exhausted||!answer.trim()} type="submit">{busy?'本地 AI 判题中…':'提交复活答案'}</button>
    </form>}
    {!question&&<button className="primary-button" disabled={busy||exhausted} onClick={()=>void run()}>{busy?'本地 AI 出题中…':started?'重试本地出题':playerName?playerName+'答题复活（一次）':'答题复活（本局一次）'}</button>}
    {error&&<p role="alert">{error} {exhausted?'重试次数已用完，请重新开始。':'不会自动重试；可以主动重试或重新开始。'}</p>}
  </section>
}
