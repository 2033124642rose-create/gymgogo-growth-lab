// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { listen, voiceCommand } from '../src/party/useVoiceActions'
afterEach(() => vi.unstubAllGlobals())

it('accepts only role-specific speech commands', () => {
  for (const value of ['下一关', '继续冒险。', '开始下一关', '开启下一关']) expect(voiceCommand(value, 'next')).toBe('next')
  expect(voiceCommand('结束挑战', 'final')).toBe('final')
  expect(voiceCommand('我不知道下一关', 'next')).toBeUndefined()
})

it('stops recognition after a command, ignoring further results in the same event', () => {
  const recognizer = { continuous: false, start: vi.fn(), abort: vi.fn(), onresult: null as null | ((event: unknown) => void) }
  vi.stubGlobal('SpeechRecognition', function () { return recognizer })
  const callback = vi.fn(() => true)
  const stop = listen('next', callback, vi.fn())
  expect(recognizer.continuous).toBe(true)
  const final = { isFinal: true, 0: { transcript: '下一关' } }
  recognizer.onresult?.({ resultIndex: 0, results: [final, final] })
  stop()
  expect(callback).toHaveBeenCalledTimes(1)
  expect(recognizer.abort).toHaveBeenCalledTimes(1)
})

// The browser recognizer is a fixture. Real microphone/device support needs human acceptance.
it('matches preparation, resume and handoff only in their permitted states',()=>{
  expect(voiceCommand('准备挑战','prepare')).toBe('prepare')
  expect(voiceCommand('开始挑战。','prepare')).toBe('prepare')
  expect(voiceCommand('继续挑战','resume')).toBe('resume')
  expect(voiceCommand('我准备好了','handoff')).toBe('handoff')
  expect(voiceCommand('下一关','prepare')).toBeUndefined()
  expect(voiceCommand('提交答案','handoff')).toBeUndefined()
})

it('accepts short natural commands while rejecting negatives and unrelated phrases',()=>{
  expect(voiceCommand('请进入下一关吧。','next')).toBe('next')
  expect(voiceCommand('我要继续冒险','next')).toBe('next')
  expect(voiceCommand('继续游戏','resume')).toBe('resume')
  expect(voiceCommand('准备好了','handoff')).toBe('handoff')
  for (const value of ['不要下一关','请不要下一关','我不知道下一关','下一关是什么','别开始挑战'])
    expect(voiceCommand(value,value.includes('挑战')?'prepare':'next')).toBeUndefined()
})
it('shows interim text without executing it, and uses a valid final alternative once',()=>{
  const recognizer={start:vi.fn(),abort:vi.fn(),onresult:null as null|((value:unknown)=>void)}
  vi.stubGlobal('SpeechRecognition',function(){return recognizer})
  const action=vi.fn((text:string)=>voiceCommand(text,'next')==='next'),notice=vi.fn()
  const stop=listen('next',action,notice)
  recognizer.onresult?.({resultIndex:0,results:[{isFinal:false,0:{transcript:'下一关'}}]})
  expect(action).not.toHaveBeenCalled()
  expect(notice).toHaveBeenCalledWith('正在识别：下一关')
  recognizer.onresult?.({resultIndex:0,results:[{isFinal:true,length:2,0:{transcript:'下衣关'},1:{transcript:'下一关'}}]})
  expect(action).toHaveBeenCalledExactlyOnceWith('下一关',true)
  stop()
})
it('reopens naturally ended recognition at most twice, and cancels any pending restart on stop',()=>{
  vi.useFakeTimers()
  const instances:{start:ReturnType<typeof vi.fn>;abort:ReturnType<typeof vi.fn>;onend?:()=>void}[]=[]
  vi.stubGlobal('SpeechRecognition',class {start=vi.fn();abort=vi.fn();constructor(){instances.push(this)}})
  const stop=listen('next',()=>false,vi.fn())
  try{
    for(let i=0;i<3;i++){instances[i].onend?.();vi.advanceTimersByTime(500)}
    expect(instances).toHaveLength(3)
    stop()
    const second=listen('next',()=>false,vi.fn())
    instances[3].onend?.()
    second()
    vi.advanceTimersByTime(500)
    expect(instances).toHaveLength(4)
  }finally{stop();vi.useRealTimers()}
})
it('never automatically retries a denied microphone or a network failure',()=>{
  vi.useFakeTimers()
  const instances:{start:ReturnType<typeof vi.fn>;abort:ReturnType<typeof vi.fn>;onerror?:(event:{error:string})=>void}[]=[]
  vi.stubGlobal('SpeechRecognition',class{start=vi.fn();abort=vi.fn();constructor(){instances.push(this)}})
  try{
    for(const error of ['not-allowed','network']){
      const stop=listen('next',()=>false,vi.fn())
      instances.at(-1)?.onerror?.({error})
      vi.runAllTimers()
      stop()
    }
    expect(instances).toHaveLength(2)
  }finally{vi.useRealTimers()}
})
