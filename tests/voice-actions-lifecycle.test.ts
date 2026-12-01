// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useVoiceActions, type VoiceMode } from '../src/party/useVoiceActions'
type Instance = {start:ReturnType<typeof vi.fn>;abort:ReturnType<typeof vi.fn>;onstart?:()=>void;onresult?:(value:unknown)=>void}
afterEach(()=>vi.unstubAllGlobals())
it('requests access only after enabling, stops in gameplay and restarts at a permitted boundary',()=>{
  const instances:Instance[]=[]
  vi.stubGlobal('SpeechRecognition',class{
    start=vi.fn();abort=vi.fn()
    constructor(){instances.push(this)}
  })
  const action=vi.fn()
  const hook=renderHook(({mode}:{mode:VoiceMode|null})=>useVoiceActions(mode,action),{initialProps:{mode:'prepare' as VoiceMode|null}})
  expect(instances).toHaveLength(0)
  act(()=>hook.result.current.toggle(true))
  expect(instances).toHaveLength(1)
  act(()=>instances[0].onstart?.())
  expect(instances).toHaveLength(2)
  act(()=>instances[1].onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:'开始挑战'}}]}))
  expect(action).toHaveBeenCalledExactlyOnceWith('prepare')
  hook.rerender({mode:null})
  expect(instances[1].abort).toHaveBeenCalledTimes(1)
  hook.rerender({mode:'next'})
  expect(instances).toHaveLength(3)
  act(()=>hook.result.current.toggle(false))
  expect(instances[2].abort).toHaveBeenCalledTimes(1)
  hook.rerender({mode:'final'})
  expect(instances).toHaveLength(3)
  hook.unmount()
})
