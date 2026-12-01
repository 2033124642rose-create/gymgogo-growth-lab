import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CameraCamp from '../src/camera/CameraCamp'
import { headFrame } from './hat-fixtures'

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect: vi.fn() } as unknown as CanvasRenderingContext2D)
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })
  vi.stubGlobal('OffscreenCanvas', class {})
  vi.stubGlobal('createImageBitmap', vi.fn())
  vi.stubGlobal('Worker', class { postMessage() {} terminate() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('camera UI boundary', () => {
  it('shows the selected party hat on the first head observation before body lock',async()=>{
    let worker: {onmessage:((event:MessageEvent)=>void)|null}
    vi.stubGlobal('Worker',class {
      onmessage=null
      constructor(){worker=this}
      postMessage(){}
      terminate(){}
    })
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({
      clearRect:vi.fn(),beginPath:vi.fn(),moveTo:vi.fn(),lineTo:vi.fn(),stroke:vi.fn(),arc:vi.fn(),fill:vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    const track=Object.assign(new EventTarget(),{stop:vi.fn()})
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:vi.fn().mockResolvedValue({getTracks:()=>[track],getVideoTracks:()=>[track]})}})
    const counted=vi.fn()
    render(createElement(CameraCamp,{hat:{id:'pirate',playerId:'p1'},playerLockKey:'p1',onPoseFrame:counted}))
    const video=document.querySelector('video')!
    Object.defineProperties(video,{videoWidth:{value:640},videoHeight:{value:480}})
    fireEvent.click(screen.getByRole('button',{name:'开启摄像头'}))
    await screen.findByText('正在加载姿态模型')
    const partial=headFrame(100)
    for(let i=13;i<33;i++)partial.landmarks[i].visibility=0
    act(()=>{
      worker!.onmessage?.({data:{type:'ready'}} as MessageEvent)
      worker!.onmessage?.({data:{type:'result',timestamp:100,candidates:[partial],personCount:1}} as MessageEvent)
    })
    expect(screen.getByText('海盗帽 · 头部跟随中')).toBeTruthy()
    expect(screen.getByLabelText('派对 AR 帽子叠加层').querySelector('g')!.style.display).toBe('')
    expect(counted.mock.lastCall?.[0].landmarks).toEqual([])
    expect(screen.getByText(/慢慢后退，让/)).toBeTruthy()
  })
  it('leaves media permission untouched on mount and reports permission denial only after a click', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
    render(createElement(CameraCamp))
    expect(getUserMedia).not.toHaveBeenCalled()
    expect(screen.getByText('真实识别 · 不计数')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '开启摄像头' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('权限未获授权'))
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }))
    expect(screen.getByRole('button', { name: '重试开启摄像头' })).toBeTruthy()
  })
  it('allows cancellation while browser permission is pending and stops any late stream', async () => {
    let grant!: (stream: MediaStream) => void
    const stop = vi.fn()
    const stream = { getTracks: () => [{ stop }], getVideoTracks: () => [] } as unknown as MediaStream
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => new Promise(resolve => { grant = resolve }) }, configurable: true })
    render(createElement(CameraCamp))
    fireEvent.click(screen.getByRole('button', { name: '开启摄像头' }))
    fireEvent.click(screen.getByRole('button', { name: '取消并关闭摄像头' }))
    await act(async () => { grant(stream) })
    expect(stop).toHaveBeenCalledOnce()
    expect(screen.getByText('摄像头已关闭')).toBeTruthy()
  })
  it('stops all camera tracks on pagehide', async () => {
    const track = Object.assign(new EventTarget(), { stop: vi.fn() })
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [track], getVideoTracks: () => [track] }) }, configurable: true })
    render(createElement(CameraCamp))
    fireEvent.click(screen.getByRole('button', { name: '开启摄像头' }))
    await screen.findByText('正在加载姿态模型')
    fireEvent(window, new Event('pagehide'))
    expect(track.stop).toHaveBeenCalledOnce()
    expect(screen.getByText('摄像头已关闭')).toBeTruthy()
  })
})

it('keeps a mobile video preview when inference APIs are unavailable',async()=>{
 vi.stubGlobal('OffscreenCanvas',undefined)
 const track=Object.assign(new EventTarget(),{stop:vi.fn()})
 const getUserMedia=vi.fn().mockResolvedValue({getTracks:()=>[track],getVideoTracks:()=>[track]})
 Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia},configurable:true})
 render(createElement(CameraCamp));fireEvent.click(screen.getByRole('button',{name:'开启摄像头'}))
 await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain('不支持后台姿态识别'))
 expect(document.querySelector('.camp-camera-view')?.classList.contains('is-live')).toBe(true)
 expect(track.stop).not.toHaveBeenCalled();expect(getUserMedia).toHaveBeenCalledTimes(1)
 expect(screen.getByRole('button',{name:'重试识别（保留画面）'})).toBeTruthy()
})
it('uses inline muted autoplay video and offers explicit switching only for multiple cameras',async()=>{
 const track=Object.assign(new EventTarget(),{stop:vi.fn()})
 Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:vi.fn().mockResolvedValue({getTracks:()=>[track],getVideoTracks:()=>[track]}),enumerateDevices:async()=>[{kind:'videoinput'},{kind:'videoinput'}]},configurable:true})
 render(createElement(CameraCamp));const video=document.querySelector('video')!;expect(video.autoplay).toBe(true);expect(video.playsInline).toBe(true)
 fireEvent.click(screen.getByRole('button',{name:'开启摄像头'}));await screen.findByText('正在加载姿态模型')
 // Switching stays unavailable while a model initialization is pending.
 expect(screen.queryByRole('button',{name:'切换前后摄像头'})).toBeNull()
})
