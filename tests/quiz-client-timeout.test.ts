import {afterEach,expect,it,vi} from 'vitest'
import {quizRequest} from '../src/party/quizClient'

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();history.replaceState(null,'','/')})

it.each([['ollama',95000],['cloud',16000]] as const)('bounds browser waiting for %s',async(provider,timeout)=>{
  history.replaceState(null,'','/?ai='+provider)
  vi.useFakeTimers()
  const fetchImpl=vi.fn((_url,options)=>new Promise<Response>((_resolve,reject)=>{
    options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')))
  }))
  vi.stubGlobal('fetch',fetchImpl)
  let settled=false
  const check=expect(quizRequest('question',{}).finally(()=>{settled=true})).rejects.toThrow('连接超时')
  await vi.advanceTimersByTimeAsync(timeout-1)
  expect(settled).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  await check
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(fetchImpl.mock.calls[0][1].headers['X-Gymgo-AI-Provider']).toBe(provider)
})
