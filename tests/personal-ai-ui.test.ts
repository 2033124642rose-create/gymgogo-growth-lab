import {createElement} from 'react'
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react'
import {afterEach,it,expect,vi} from 'vitest'
import AISettings from '../src/ai-settings/AISettings'
import {CHOICE_KEY} from '../src/ai-settings/choice'
afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals()})
it('saves local model preferences across remount without an API key or a model request',async()=>{
 const fetcher=vi.fn(async()=>Response.json({available:false}, {status:503}));vi.stubGlobal('fetch',fetcher)
 const page=render(createElement(AISettings));fireEvent.click(screen.getByRole('button',{name:'AI设置'}))
 fireEvent.change(screen.getByLabelText('模型名称'),{target:{value:'my-local-model'}})
 fireEvent.click(screen.getByRole('button',{name:'保存并使用'}))
 await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('已保存'))
 expect(JSON.parse(localStorage.getItem(CHOICE_KEY)!)).toMatchObject({mode:'ollama',model:'my-local-model'})
 expect(fetcher.mock.calls.every(args=>args[0]==='/api/ai-settings')).toBe(true)
 page.unmount();render(createElement(AISettings));fireEvent.click(screen.getByRole('button',{name:'AI设置'}))
 expect((screen.getByLabelText('模型名称') as HTMLInputElement).value).toBe('my-local-model')
})
it('sends user key only in the settings POST and never writes it into browser storage',async()=>{
 const fetcher=vi.fn(async(_url:any,options:any)=>Response.json(options?.method==='POST'?{available:true,configured:true,id:crypto.randomUUID(),mode:'cloud',vendor:'bailian',baseUrl:'https://dashscope.aliyuncs.com/compatible-mode/v1',model:'qwen-flash'}:{available:true,configured:false}));vi.stubGlobal('fetch',fetcher)
 render(createElement(AISettings));await waitFor(()=>expect(fetcher).toHaveBeenCalled())
 fireEvent.click(screen.getByRole('button',{name:'AI设置'}));fireEvent.click(screen.getByLabelText('云端 API'))
 fireEvent.change(screen.getByLabelText('API Key'),{target:{value:'fixture-personal-key'}})
 fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'保存并使用'}))
 await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('已保存'))
 const post=fetcher.mock.calls.find(args=>args[1]?.method==='POST')!
 expect(JSON.parse(post[1].body).apiKey).toBe('fixture-personal-key')
 expect(JSON.stringify(localStorage)).not.toContain('fixture-personal-key')
 expect((screen.getByLabelText('API Key') as HTMLInputElement).value).toBe('')
})
