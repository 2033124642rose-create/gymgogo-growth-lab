import {createElement} from 'react'
import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import PartyGame from '../src/party/PartyGame'
import {poseFrame} from './squat-fixtures'
import {QuizSpeech} from '../src/party/QuizSpeech'
import {readGlory} from '../src/squat-monster/gloryStore'

class FakeWorker {
  static instances:FakeWorker[]=[]
  onmessage:((event:MessageEvent)=>void)|null=null
  onerror=null
  postMessage=vi.fn()
  terminate=vi.fn()
  constructor(){FakeWorker.instances.push(this)}
  reply(data:unknown){this.onmessage?.({data} as MessageEvent)}
}
let now=0,sequence=0
let callbacks:Map<number,FrameRequestCallback>
let media:ReturnType<typeof vi.fn>,stop:ReturnType<typeof vi.fn>
beforeEach(()=>{
  vi.spyOn(QuizSpeech.prototype,'play').mockResolvedValue(true)
  now=0;sequence=0;callbacks=new Map();FakeWorker.instances=[]
  const storage=new Map<string,string>()
  vi.stubGlobal('localStorage',{
    getItem:(key:string)=>storage.get(key)??null,
    setItem:(key:string,value:string)=>storage.set(key,value),
    removeItem:(key:string)=>storage.delete(key),clear:()=>storage.clear(),
  })
  localStorage.clear();sessionStorage.clear()
  stop=vi.fn()
  const track=Object.assign(new EventTarget(),{stop})
  media=vi.fn().mockResolvedValue({getTracks:()=>[track],getVideoTracks:()=>[track]})
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:media}})
  Object.defineProperty(window,'isSecureContext',{configurable:true,value:true})
  vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{})
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({clearRect:vi.fn(),beginPath:vi.fn(),moveTo:vi.fn(),lineTo:vi.fn(),stroke:vi.fn(),arc:vi.fn(),fill:vi.fn()} as unknown as CanvasRenderingContext2D)
  vi.spyOn(performance,'now').mockImplementation(()=>now)
  vi.spyOn(Math,'random').mockReturnValue(.5)
  vi.stubGlobal('requestAnimationFrame',(callback:FrameRequestCallback)=>{callbacks.set(++sequence,callback);return sequence})
  vi.stubGlobal('cancelAnimationFrame',(id:number)=>callbacks.delete(id))
  vi.stubGlobal('Worker',FakeWorker);vi.stubGlobal('OffscreenCanvas',class{});vi.stubGlobal('createImageBitmap',vi.fn())
  vi.stubGlobal('fetch',vi.fn())
})
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
function tick(drop:number|null) {
  act(()=>{
    now+=100
    if(drop!==null){
      const frame=poseFrame(now,158,158,drop)
      frame.landmarks=frame.landmarks.slice(0,13)
      FakeWorker.instances[0].reply({type:'result',...frame,personCount:1})
    }
    const waiting=[...callbacks.values()];callbacks.clear()
    waiting.forEach(callback=>callback(now))
  })
}
function feed(frames:number,drop=0){for(let frame=0;frame<frames;frame++)tick(drop)}
function duoFeed(frames:number,drop1=0,drop2=drop1,missing2=false){
  for(let i=0;i<frames;i++)act(()=>{
    now+=100
    const candidates=[poseFrame(now,158,158,drop1),...(missing2?[]:[poseFrame(now,158,158,drop2)])].map((p,role)=>({...p,landmarks:p.landmarks.map(a=>({...a,x:a.x+(role===0?.25:-.25)}))}))
    FakeWorker.instances[0].reply({type:'result',timestamp:now,candidates:i%2?candidates.reverse():candidates,personCount:candidates.length})
    const waiting=[...callbacks.values()];callbacks.clear();waiting.forEach(cb=>cb(now))
  })
}

it('adds only the fourth solo card and returns to the existing selection without requesting AI',()=>{
  render(createElement(PartyGame,{solo:true,onExit:vi.fn()}))
  expect(within(screen.getByRole('group',{name:'选择运动'})).getAllByRole('button')).toHaveLength(4)
  for(const name of ['深蹲挑战','开合跳挑战','无绳跳跃挑战'])expect(screen.getByRole('button',{name:new RegExp(name)})).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:/怪兽躲障碍/}))
  expect(screen.getByRole('heading',{name:'上半身入镜，点开始就玩'})).toBeTruthy()
  expect(media).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'返回单人挑战'}))
  expect(screen.getByRole('group',{name:'选择运动'})).toBeTruthy()
  cleanup()
  render(createElement(PartyGame,{onExit:vi.fn()}))
  expect(screen.queryByRole('button',{name:/怪兽躲障碍/})).toBeNull()
})

it('starts with only the upper body, scores, keeps running through tracking loss and instantly restarts on one stream',async()=>{
  render(createElement(PartyGame,{solo:true,onExit:vi.fn()}))
  fireEvent.click(screen.getByRole('button',{name:/怪兽躲障碍/}))
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'开启摄像头'}))})
  expect(FakeWorker.instances).toHaveLength(1)
  act(()=>FakeWorker.instances[0].reply({type:'ready'}))
  const start=screen.getByRole('button',{name:'开始游戏'}) as HTMLButtonElement
  expect(start.disabled).toBe(false)
  fireEvent.click(start)
  expect(screen.getByRole('heading',{name:'上半身入镜，马上开局'})).toBeTruthy()
  feed(10)
  expect(screen.getByRole('heading',{name:'上下移动，躲开障碍'})).toBeTruthy()
  expect(screen.queryByRole('button',{name:/暂停|继续/})).toBeNull()
  feed(24,-.048)
  expect(screen.getByLabelText('本局得分').textContent).toBe('1')
  expect(screen.queryByRole('dialog',{name:'这次冒险，值得留下名字！'})).toBeNull()
  act(()=>{now+=100;FakeWorker.instances[0].reply({type:'result',timestamp:now,landmarks:[],personCount:0})})
  const obstacle=document.querySelector('.squat-monster-obstacle')!.getAttribute('style')
  tick(null)
  expect(document.querySelector('.squat-monster-obstacle')!.getAttribute('style')).not.toBe(obstacle)
  expect(screen.queryByRole('button',{name:/暂停|继续/})).toBeNull()
  for(let i=0;i<20;i++)tick(null)
  expect(screen.getByRole('heading',{name:'本次冒险结束'})).toBeTruthy()
  expect(screen.getByLabelText('最高得分').textContent).toBe('1')
  fireEvent.click(screen.getByRole('button',{name:'重新开始'}))
  expect(screen.getByRole('dialog',{name:'这次冒险，值得留下名字！'})).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'这次先不留名'}))
  expect(screen.getByRole('heading',{name:'上半身入镜，马上开局'})).toBeTruthy()
  feed(10)
  expect(screen.getByRole('heading',{name:'上下移动，躲开障碍'})).toBeTruthy()
  expect(screen.getByLabelText('本局得分').textContent).toBe('0')
  expect(media).toHaveBeenCalledTimes(1)
  expect(FakeWorker.instances).toHaveLength(1)
  expect(stop).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'返回单人挑战'}))
  expect(stop).toHaveBeenCalledTimes(1)
})

it('offers one local revival, waits for fresh tracking and countdown, and preserves the score safely',async()=>{
  const receipt={provider:'ollama',model:'qwen3.5:9b',label:'本地 AI · Qwen3.5 9B'}
  const fetchImpl=vi.fn(async(url:string)=>new Response(JSON.stringify(url.endsWith('party')?{partyId:'revive-test',token:'test-token'}:url.endsWith('question')?{questionId:'q1',question:'运动前为什么热身？',receipt}:url.endsWith('judge')?{verdict:'correct',explanation:'让身体逐步进入运动状态。',monsterReaction:'怪兽同意。',receipt}:{closed:true})))
  vi.stubGlobal('fetch',fetchImpl)
  render(createElement(PartyGame,{solo:true,onExit:vi.fn()}))
  fireEvent.click(screen.getByRole('button',{name:/怪兽躲障碍/}))
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'开启摄像头'})))
  act(()=>FakeWorker.instances[0].reply({type:'ready'}))
  fireEvent.click(screen.getByRole('button',{name:'开始游戏'}))
  feed(10);feed(24,-.048);feed(30)
  expect(screen.getByLabelText('本局得分').textContent).toBe('1')
  expect(fetchImpl).not.toHaveBeenCalled()
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'答题复活（本局一次）'})))
  const frozen=document.querySelector('.squat-monster-obstacle')!.getAttribute('style')
  for(let i=0;i<40;i++)tick(null)
  expect(document.querySelector('.squat-monster-obstacle')!.getAttribute('style')).toBe(frozen)
  fireEvent.change(screen.getByLabelText('你的答案'),{target:{value:'让身体逐步进入运动状态'}})
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'提交复活答案'})))
  for(let i=0;i<40;i++)tick(null)
  expect(screen.getByRole('heading',{name:'回到镜头前，准备复活'})).toBeTruthy()
  feed(15)
  expect(screen.getByRole('heading',{name:'回到镜头前，准备复活'})).toBeTruthy()
  for(let i=0;i<10;i++)tick(null)
  feed(15)
  expect(screen.getByRole('heading',{name:'回到镜头前，准备复活'})).toBeTruthy()
  feed(30)
  expect(screen.getByRole('heading',{name:'上下移动，躲开障碍'})).toBeTruthy()
  expect(screen.getByLabelText('本局得分').textContent).toBe('1')
  feed(15)
  expect(screen.getByRole('heading',{name:'上下移动，躲开障碍'})).toBeTruthy()
  feed(65,.12)
  expect(screen.getByRole('heading',{name:'本次冒险结束'})).toBeTruthy()
  expect(screen.queryByRole('button',{name:'答题复活（本局一次）'})).toBeNull()
  expect(screen.getByText(/哎呀，复活机会已经用完啦/)).toBeTruthy()
  expect(QuizSpeech.prototype.play).toHaveBeenCalledWith(expect.stringContaining('复活机会已经用完'),true,expect.any(Function),expect.any(Object))
  expect(media).toHaveBeenCalledTimes(1)
  expect(FakeWorker.instances).toHaveLength(1)
  expect(fetchImpl.mock.calls.filter(([u])=>u.endsWith('question'))).toHaveLength(1)
  expect(fetchImpl.mock.calls.filter(([u])=>u.endsWith('judge'))).toHaveLength(1)
})

it('selects existing partners without opening another camera and mutes all egg speech',async()=>{
  render(createElement(PartyGame,{solo:true,onExit:vi.fn()}))
  fireEvent.click(screen.getByRole('button',{name:/怪兽躲障碍/}))
  const picker=screen.getByRole('region',{name:'选择出战角色'})
  expect(within(picker).getAllByRole('button')).toHaveLength(4)
  fireEvent.click(within(picker).getByRole('button',{name:/幽灵伙伴/}))
  expect(within(picker).getByRole('button',{name:/幽灵伙伴/}).getAttribute('aria-pressed')).toBe('true')
  expect(document.querySelector('.squat-monster-sprite svg')?.getAttribute('aria-label')).toContain('迷雾幽灵')
  fireEvent.click(within(picker).getByRole('button',{name:/卡通版自己/}))
  fireEvent.click(screen.getByRole('button',{name:'拍一张，制作卡通头像'}))
  expect(screen.getByText(/请先开启摄像头，等画面出现/)).toBeTruthy()
  fireEvent.click(within(picker).getByRole('button',{name:/巨龙伙伴/}))
  expect(document.querySelector('.squat-monster-sprite svg')?.getAttribute('aria-label')).toContain('城堡巨龙')
  expect(media).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'语音提示：开'}))
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'开启摄像头'})))
  act(()=>FakeWorker.instances[0].reply({type:'ready'}))
  fireEvent.click(screen.getByRole('button',{name:'开始游戏'}))
  feed(40)
  expect(screen.getByRole('heading',{name:'本次冒险结束'})).toBeTruthy()
  expect(QuizSpeech.prototype.play).not.toHaveBeenCalled()
  expect(media).toHaveBeenCalledTimes(1)
})

it('captures, previews, uses and clears a local avatar from the single existing stream',async()=>{
  const photo='data:image/png;base64,private-local-photo'
  const pixels={data:new Uint8ClampedArray(256*256*4)}
  vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue(photo)
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({clearRect:vi.fn(),beginPath:vi.fn(),moveTo:vi.fn(),lineTo:vi.fn(),stroke:vi.fn(),arc:vi.fn(),fill:vi.fn(),translate:vi.fn(),scale:vi.fn(),drawImage:vi.fn(),getImageData:vi.fn(()=>pixels),putImageData:vi.fn()} as unknown as CanvasRenderingContext2D)
  render(createElement(PartyGame,{solo:true,onExit:vi.fn()}))
  fireEvent.click(screen.getByRole('button',{name:/怪兽躲障碍/}))
  fireEvent.click(screen.getByRole('button',{name:/卡通版自己/}))
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'开启摄像头'})))
  act(()=>FakeWorker.instances[0].reply({type:'ready'}))
  const video=screen.getByLabelText('本地摄像头实时画面')
  feed(10)
  Object.defineProperties(video,{videoWidth:{value:1280},videoHeight:{value:720},readyState:{value:2}})
  fireEvent.click(screen.getByRole('button',{name:'拍一张，制作卡通头像'}))
  expect(document.querySelector('.monster-photo-preview image')?.getAttribute('href')).toBe(photo)
  expect(document.querySelector('.squat-monster-sprite image')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'使用这个角色'}))
  expect(document.querySelector('.squat-monster-sprite image')?.getAttribute('href')).toBe(photo)
  expect(JSON.stringify({...localStorage})).not.toContain(photo)
  expect(sessionStorage.length).toBe(0)
  expect(fetch).not.toHaveBeenCalled()
  expect(media).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button',{name:'清除我的照片'}))
  expect(document.querySelector('.squat-monster-sprite image')).toBeNull()
  expect(document.querySelector('.monster-photo-preview image')).toBeNull()
  expect(FakeWorker.instances).toHaveLength(1)
})

it('runs two players on one stream and consumes two separately owned local revive chances',async()=>{
  const receipt={provider:'ollama',model:'qwen3.5:9b',label:'本地 AI · Qwen3.5 9B'}
  let parties=0
  const fetchImpl=vi.fn(async(url:string)=>new Response(JSON.stringify(url.endsWith('party')?{partyId:'duo-'+(++parties),token:'test-token'}:url.endsWith('question')?{questionId:'q'+parties,question:'运动前为什么热身？',receipt}:url.endsWith('judge')?{verdict:'correct',explanation:'让身体逐步进入运动状态。',monsterReaction:'答对了。',receipt}:{closed:true})))
  vi.stubGlobal('fetch',fetchImpl)
  render(createElement(PartyGame,{solo:false,onExit:vi.fn()}))
  fireEvent.click(screen.getByRole('button',{name:/双人同屏躲障碍/}))
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'开启摄像头'})))
  act(()=>FakeWorker.instances[0].reply({type:'ready'}))
  expect(screen.getByRole('region',{name:'玩家 1（镜像左侧）选择出战角色'})).toBeTruthy()
  expect(screen.getByRole('region',{name:'玩家 2（镜像右侧）选择出战角色'})).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'开始游戏'}))
  duoFeed(10,0,0,true)
  expect(screen.getByRole('heading',{name:'上半身入镜，马上开局'})).toBeTruthy()
  duoFeed(10)
  expect(document.querySelectorAll('.squat-monster-sprite')).toHaveLength(2)
  expect(screen.queryByRole('button',{name:'双人合作'})).toBeNull()
  duoFeed(10,-.03,.03)
  expect(screen.getByLabelText('上半身位置').getAttribute('value')).not.toBe(screen.getByLabelText('玩家 2 上半身位置').getAttribute('value'))
  duoFeed(40,0,.1)
  expect(screen.getByRole('heading',{name:'本次冒险结束'})).toBeTruthy()
  for(const owner of [1,2]) {
    await act(async()=>fireEvent.click(screen.getByRole('button',{name:`玩家 ${owner}答题复活（一次）`})))
    fireEvent.change(screen.getByLabelText('你的答案'),{target:{value:'让身体逐步进入运动状态'}})
    await act(async()=>fireEvent.click(screen.getByRole('button',{name:'提交复活答案'})))
    duoFeed(40,0,0,true)
    expect(screen.getByRole('heading',{name:'回到镜头前，准备复活'})).toBeTruthy()
    duoFeed(40)
    expect(screen.getByRole('heading',{name:'上下移动，躲开障碍'})).toBeTruthy()
    duoFeed(20)
    expect(screen.getByRole('heading',{name:'上下移动，躲开障碍'})).toBeTruthy()
    duoFeed(80,0,.14)
    expect(screen.getByRole('heading',{name:'本次冒险结束'})).toBeTruthy()
    expect(screen.queryByRole('button',{name:'玩家 1答题复活（一次）'})).toBeNull()
  }
  expect(screen.queryByRole('button',{name:'玩家 2答题复活（一次）'})).toBeNull()
  expect(screen.getAllByRole('dialog',{name:'这次冒险，值得留下名字！'})).toHaveLength(1)
  expect(screen.getByLabelText('搭档队名')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'这次先不留名'}))
  duoFeed(5)
  expect(screen.queryByRole('dialog',{name:'这次冒险，值得留下名字！'})).toBeNull()
  expect(screen.getByText(/复活机会已经用完啦/)).toBeTruthy()
  expect(fetchImpl.mock.calls.filter(([u])=>u.endsWith('judge'))).toHaveLength(2)
  expect(media).toHaveBeenCalledTimes(1)
  expect(FakeWorker.instances).toHaveLength(1)
})

it('records the final score with the actual run avatar only after finishing, without any upload',async()=>{
  render(createElement(PartyGame,{solo:true,onExit:vi.fn()}))
  fireEvent.click(screen.getByRole('button',{name:/怪兽躲障碍/}))
  fireEvent.click(screen.getByRole('button',{name:/幽灵伙伴/}))
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'开启摄像头'})))
  act(()=>FakeWorker.instances[0].reply({type:'ready'}))
  fireEvent.click(screen.getByRole('button',{name:'开始游戏'}))
  feed(10);feed(24,-.048);feed(30)
  expect(screen.queryByRole('dialog',{name:'这次冒险，值得留下名字！'})).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:/巨龙伙伴/}))
  fireEvent.click(screen.getByRole('button',{name:'结束本局，记录成绩'}))
  const dialog=screen.getByRole('dialog',{name:'这次冒险，值得留下名字！'})
  expect(dialog.querySelector('svg')?.getAttribute('aria-label')).toContain('迷雾幽灵')
  expect(within(dialog).getByText('1',{selector:'strong'})).toBeTruthy()
  fireEvent.change(screen.getByLabelText('趣味昵称'),{target:{value:'跳不动团子'}})
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'登上荣耀墙'})))
  expect(readGlory()).toHaveLength(1)
  expect(readGlory()[0]).toMatchObject({score:1,mode:'solo',name:'跳不动团子',avatars:[{id:'ghost'}]})
  expect(screen.getByRole('dialog',{name:'怪兽荣耀墙'})).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'关闭荣耀墙窗口'}))
  expect(screen.queryByRole('button',{name:'保存本局成绩'})).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
  expect(media).toHaveBeenCalledTimes(1)
})

it('starts and controls two visible bodies with near-center, lower-confidence and slower observations',async()=>{
  render(createElement(PartyGame,{solo:false,onExit:vi.fn()}))
  fireEvent.click(screen.getByRole('button',{name:/双人同屏躲障碍/}))
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'开启摄像头'})))
  act(()=>FakeWorker.instances[0].reply({type:'ready'}))
  fireEvent.click(screen.getByRole('button',{name:'开始游戏'}))
  const send=(drop:number,partial=false)=>act(()=>{
    now+=300
    const candidates=[.56,.44].map((x,i)=>{
      const f=poseFrame(now-900,158,158,i===0?drop:0)
      f.landmarks=f.landmarks.map(p=>({...p,x:p.x+x-.5}))
      f.landmarks[11].visibility=partial&&i===0?.1:.35;f.landmarks[12].visibility=.35
      f.landmarks[0]={x,y:.1,visibility:.6}
      return f
    })
    FakeWorker.instances[0].reply({type:'result',duoMode:true,timestamp:now-900,candidates,personCount:2})
    const waiting=[...callbacks.values()];callbacks.clear();waiting.forEach(cb=>cb(now))
  })
  send(0)
  expect(screen.getByRole('heading',{name:'上下移动，躲开障碍'})).toBeTruthy()
  send(-.04,true)
  expect(Number(screen.getByLabelText('上半身位置').getAttribute('value'))).toBeLessThan(.5)
  expect(Number(screen.getByLabelText('玩家 2 上半身位置').getAttribute('value'))).toBe(.5)
  expect(screen.getByText(/玩家 1：已捕捉 · 玩家 2：已捕捉/)).toBeTruthy()
  expect(screen.getByText('玩家 1 · 站这边')).toBeTruthy()
  expect(media).toHaveBeenCalledTimes(1)
})

it('routes solo and duo through their own entrances without an internal player-count switch',()=>{
  render(createElement(PartyGame,{solo:false,onExit:vi.fn()}))
  fireEvent.change(screen.getByLabelText('玩家 1 昵称'),{target:{value:'小树'}})
  fireEvent.change(screen.getByLabelText('玩家 1 运动'),{target:{value:'jumping-jack'}})
  expect(screen.getByRole('button',{name:/轮流运动闯关/})).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:/双人同屏躲障碍/}))
  expect(screen.getByText('双人同屏躲障碍',{selector:'strong'})).toBeTruthy()
  expect(screen.queryByRole('group',{name:'彩蛋人数'})).toBeNull()
  expect(screen.queryByRole('button',{name:'单人冒险'})).toBeNull()
  expect(document.querySelectorAll('.squat-monster-sprite')).toHaveLength(2)
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'返回多人派对'}))
  expect((screen.getByLabelText('玩家 1 昵称') as HTMLInputElement).value).toBe('小树')
  expect((screen.getByLabelText('玩家 1 运动') as HTMLSelectElement).value).toBe('jumping-jack')
})

it('keeps the same video and camera stream when expanding the following camera panel',async()=>{
  render(createElement(PartyGame,{solo:true,onExit:vi.fn()}))
  fireEvent.click(screen.getByRole('button',{name:/怪兽躲障碍/}))
  expect(screen.getByText('单人怪兽躲障碍',{selector:'strong'})).toBeTruthy()
  expect(screen.queryByRole('group',{name:'彩蛋人数'})).toBeNull()
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'开启摄像头'})))
  act(()=>FakeWorker.instances[0].reply({type:'ready'}))
  const video=screen.getByLabelText('本地摄像头实时画面')
  fireEvent.click(screen.getByRole('button',{name:'展开摄像头设置'}))
  expect(screen.getByRole('complementary',{name:'跟随摄像头'}).classList.contains('is-expanded')).toBe(true)
  fireEvent.click(screen.getByRole('button',{name:'收起摄像头设置'}))
  expect(screen.getByLabelText('本地摄像头实时画面')).toBe(video)
  expect(media).toHaveBeenCalledTimes(1)
  expect(FakeWorker.instances).toHaveLength(1)
  expect(stop).not.toHaveBeenCalled()
})
