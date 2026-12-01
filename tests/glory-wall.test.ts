import {createElement} from 'react'
import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {GLORY_KEY,clearGlory,deleteGlory,readGlory,saveGlory,rankedGlory,gloryThumbnail,type GloryEntry} from '../src/squat-monster/gloryStore'
import GloryWall from '../src/squat-monster/GloryWall'
import GlorySubmission from '../src/squat-monster/GlorySubmission'

let storage:Map<string,string>
beforeEach(()=>{
  storage=new Map()
  vi.stubGlobal('localStorage',{getItem:vi.fn((k:string)=>storage.get(k)??null),setItem:vi.fn((k:string,v:string)=>storage.set(k,v)),removeItem:vi.fn((k:string)=>storage.delete(k))})
  vi.stubGlobal('fetch',vi.fn())
})
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})
const entry=(id:string,score=10,mode:'solo'|'duo'='solo'):GloryEntry=>({id,mode,name:id,score,createdAt:1000+score,avatars:mode==='solo'?[{id:'slime'}]:[{id:'dragon'},{id:'ghost'}]})

it('persists separate boards, ranks equal scores together and never duplicates a round',()=>{
  saveGlory(entry('A',10));saveGlory(entry('B',20));saveGlory(entry('C',20));saveGlory(entry('队伍',99,'duo'))
  expect(saveGlory({...entry('A',100),name:'改名不能重复'})).toBe(false)
  expect(readGlory()).toHaveLength(4)
  expect(rankedGlory(readGlory(),'solo').map(r=>r.rank)).toEqual([1,1,3])
  expect(rankedGlory(readGlory(),'duo')[0].entry.name).toBe('队伍')
})
it('deletes the record and its stored photo without clearing other application data',()=>{
  const photo='data:image/png;base64,cGhvdG8='
  saveGlory({...entry('头像'),avatars:[{id:'self',image:photo}]})
  storage.set('gymgogo.unrelated','keep')
  deleteGlory('头像')
  expect(storage.get(GLORY_KEY)).not.toContain(photo)
  saveGlory(entry('其他'))
  clearGlory()
  expect(storage.has(GLORY_KEY)).toBe(false)
  expect(storage.get('gymgogo.unrelated')).toBe('keep')
  expect(fetch).not.toHaveBeenCalled()
})
it('preserves damaged records and reports write failures instead of claiming success',()=>{
  storage.set(GLORY_KEY,'bad json')
  expect(()=>saveGlory(entry('新记录'))).toThrow('原记录未被覆盖')
  expect(storage.get(GLORY_KEY)).toBe('bad json')
  clearGlory()
  vi.mocked(localStorage.setItem).mockImplementation(()=>{throw Error('quota')})
  expect(()=>saveGlory(entry('新记录'))).toThrow('未能保存')
  expect(readGlory()).toEqual([])
})
it('rejects invalid names, tampered scores and remote avatar URLs',()=>{
  expect(()=>saveGlory({...entry('A'),name:'   '})).toThrow()
  expect(()=>saveGlory({...entry('A'),name:'这是超过十二个字的超级长昵称呀'})).toThrow()
  expect(()=>saveGlory(entry('A',NaN))).toThrow()
  expect(()=>saveGlory({...entry('A'),avatars:[{id:'self',image:'https://example.com/photo.png'}]})).toThrow()
  expect(localStorage.setItem).not.toHaveBeenCalled()
})
it('requires confirmation to delete one entry or clear both boards',()=>{
  saveGlory(entry('团子',12));saveGlory(entry('搭档',25,'duo'))
  render(createElement(GloryWall,{initialMode:'solo',onClose:vi.fn()}))
  expect(within(screen.getByLabelText('独行勇者成绩')).getByText('团子')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'删除 团子 的成绩'}))
  expect(readGlory()).toHaveLength(2)
  fireEvent.click(screen.getByRole('button',{name:'取消删除'}))
  expect(readGlory()).toHaveLength(2)
  fireEvent.click(screen.getByRole('button',{name:'删除 团子 的成绩'}))
  fireEvent.click(screen.getByRole('button',{name:'确认删除'}))
  expect(readGlory().map(e=>e.name)).toEqual(['搭档'])
  fireEvent.click(screen.getByRole('button',{name:'默契搭档榜'}))
  expect(screen.getByText('搭档')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'清空本机荣耀墙'}))
  expect(readGlory()).toHaveLength(1)
  fireEvent.click(screen.getByRole('button',{name:'确认删除'}))
  expect(readGlory()).toEqual([])
})
it('saves the supplied score and two avatars once despite double-clicking submit',async()=>{
  const saved=vi.fn(),close=vi.fn(),draft={id:'round',mode:'duo' as const,score:24,avatars:[{id:'slime' as const},{id:'ghost' as const}]}
  render(createElement(GlorySubmission,{draft,onSaved:saved,onClose:close}))
  expect(screen.getByText('24')).toBeTruthy()
  expect(screen.getByLabelText('搭档队名')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('搭档队名'),{target:{value:'蹲不下去组合'}})
  const button=screen.getByRole('button',{name:'登上荣耀墙'})
  await act(async()=>{fireEvent.click(button);fireEvent.click(button)})
  expect(saved).toHaveBeenCalledTimes(1)
  expect(readGlory()[0]).toMatchObject({name:'蹲不下去组合',score:24,avatars:draft.avatars})
  expect(fetch).not.toHaveBeenCalled()
})
it('keeps the draft and reports a quota error, and declining leaves no record',async()=>{
  vi.mocked(localStorage.setItem).mockImplementation(()=>{throw Error('quota')})
  const saved=vi.fn(),close=vi.fn()
  render(createElement(GlorySubmission,{draft:entry('r'),onSaved:saved,onClose:close}))
  fireEvent.change(screen.getByLabelText('趣味昵称'),{target:{value:'团子'}})
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'登上荣耀墙'})))
  expect(screen.getByRole('alert').textContent).toContain('未能保存')
  expect(saved).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'这次先不留名'}))
  expect(close).toHaveBeenCalledTimes(1)
  expect(storage.size).toBe(0)
})
it('creates a 96px local thumbnail only from an explicit local photo',async()=>{
  let image:HTMLImageElement
  vi.stubGlobal('Image',class{onload=()=>{};onerror=()=>{};constructor(){image=this as unknown as HTMLImageElement}set src(_value:string){queueMicrotask(()=>this.onload())}})
  const draw=vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:draw} as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue('data:image/webp;base64,dGh1bWI=')
  expect(await gloryThumbnail('data:image/png;base64,cGhvdG8=')).toBe('data:image/webp;base64,dGh1bWI=')
  expect(draw).toHaveBeenCalledWith(image!,0,0,96,96)
  await expect(gloryThumbnail('https://example.com/photo.png')).rejects.toThrow('头像格式异常')
  expect(fetch).not.toHaveBeenCalled()
})
