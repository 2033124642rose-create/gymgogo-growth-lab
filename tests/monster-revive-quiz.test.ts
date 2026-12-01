import {createElement} from 'react'
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import ReviveQuiz from '../src/squat-monster/ReviveQuiz'

const receipt={provider:'ollama',model:'qwen3.5:9b',label:'本地 AI · Qwen3.5 9B'}
const question={questionId:'revive-question',question:'运动前为什么需要热身？',receipt}
afterEach(()=>{cleanup();vi.unstubAllGlobals();history.replaceState(null,'','/')})
const response=(v:unknown)=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}})

it.each(['correct','incorrect','uncertain','malformed','cloud'] as const)('only a valid local correct judgment can revive (%s)',async verdict=>{
  history.replaceState(null,'','/?ai=cloud')
  const result=vi.fn(),begin=vi.fn(),speak=vi.fn()
  const fetchImpl=vi.fn(async(url:string)=>{
    if(url.endsWith('party'))return response({partyId:'revive-party',token:'test-token'})
    if(url.endsWith('question'))return response(question)
    if(url.endsWith('judge'))return response(verdict==='malformed'?{verdict:'correct',receipt}:{verdict:verdict==='cloud'?'correct':verdict,explanation:'这是一条完整的解释。',monsterReaction:'怪兽点点头。',receipt:verdict==='cloud'?{provider:'bailian',model:'qwen-flash'}:receipt})
    return response({closed:true})
  })
  vi.stubGlobal('fetch',fetchImpl)
  render(createElement(ReviveQuiz,{onBegin:begin,onResult:result,onSpeak:speak}))
  expect(fetchImpl).not.toHaveBeenCalled()
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'答题复活（本局一次）'})))
  expect(begin).toHaveBeenCalledTimes(1)
  expect(screen.getByText(question.question)).toBeTruthy()
  expect(speak).toHaveBeenCalledWith('复活挑战来了！'+question.question)
  const announced=speak.mock.calls.length
  fireEvent.click(screen.getByRole('button',{name:'重新播报题目'}))
  expect(speak).toHaveBeenCalledTimes(announced+1)
  fireEvent.change(screen.getByLabelText('你的答案'),{target:{value:'让身体逐步进入运动状态'}})
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'提交复活答案'})))
  if(verdict==='malformed'||verdict==='cloud') {
    expect(result).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeTruthy()
  } else expect(result).toHaveBeenCalledWith(verdict==='correct',expect.any(String))
  for(const [,options] of fetchImpl.mock.calls as unknown as [string,RequestInit][])expect((options.headers as Record<string,string>)['X-Gymgo-AI-Provider']).toBe('ollama')
})

it('does not auto-retry an unavailable model or accept a late answer after exit',async()=>{
  let finish!:(v:Response)=>void
  const fetchImpl=vi.fn(async(url:string)=>{
    if(url.endsWith('party'))return response({partyId:'revive-party',token:'test-token'})
    if(url.endsWith('question'))return response(question)
    if(url.endsWith('judge'))return new Promise<Response>(resolve=>{finish=resolve})
    return response({closed:true})
  })
  vi.stubGlobal('fetch',fetchImpl)
  const result=vi.fn(),view=render(createElement(ReviveQuiz,{onBegin:vi.fn(),onResult:result}))
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'答题复活（本局一次）'})))
  fireEvent.change(screen.getByLabelText('你的答案'),{target:{value:'热身'}})
  fireEvent.click(screen.getByRole('button',{name:'提交复活答案'}))
  expect((screen.getByRole('button',{name:'本地 AI 判题中…'}) as HTMLButtonElement).disabled).toBe(true)
  view.unmount()
  await act(async()=>finish(response({verdict:'correct',explanation:'充分热身。',monsterReaction:'答对了。',receipt})))
  expect(result).not.toHaveBeenCalled()
  expect(fetchImpl.mock.calls.filter(([u])=>u.endsWith('judge'))).toHaveLength(1)
  expect(fetchImpl.mock.calls.filter(([u])=>u.endsWith('close'))).toHaveLength(1)
})

it('reports local errors and only retries when the player explicitly asks',async()=>{
  const fetchImpl=vi.fn(async(url:string)=>response(url.endsWith('party')?{partyId:'p',token:'t'}:url.endsWith('question')?{error:'model_unavailable'}:{closed:true}))
  vi.stubGlobal('fetch',fetchImpl)
  const result=vi.fn()
  render(createElement(ReviveQuiz,{onBegin:vi.fn(),onResult:result}))
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'答题复活（本局一次）'})))
  expect(screen.getByRole('alert').textContent).toContain('Ollama')
  expect(fetchImpl.mock.calls.filter(([u])=>u.endsWith('question'))).toHaveLength(1)
  expect(result).not.toHaveBeenCalled()
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'重试本地出题'})))
  expect(fetchImpl.mock.calls.filter(([u])=>u.endsWith('question'))).toHaveLength(2)
})
