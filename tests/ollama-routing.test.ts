// @vitest-environment node
import {describe,it,expect,vi} from 'vitest'
const {services}=vi.hoisted(()=>({services:[] as any[]}))
vi.mock('vite',async original=>({...await original<typeof import('vite')>(),loadEnv:()=>({GYMGO_LOCAL_OWN_KEY:'true'})}))
vi.mock('../server/review.mjs',()=>({createReviewService:()=>({handler:vi.fn()})}))
vi.mock('../server/quiz.mjs',()=>({createQuizService:(options:any)=>{
  const service={options,handler:vi.fn(),close:vi.fn()};services.push(service);return service
}}))
import config from '../vite.config'
describe('local development provider selection',()=>{
  it('defaults every route to Ollama, requires explicit cloud and rejects unknown providers',()=>{
    const resolved=(config as Function)({mode:'test',command:'serve'})
    let handler:any
    resolved.plugins[1].configureServer({httpServer:{once:vi.fn()},middlewares:{use:(h:any)=>{handler=h}}})
    const [cloud,local]=services
    for(const route of ['status','party','question','judge','state','advance','retry','close']){
      handler({url:'/api/quiz/'+route,headers:{}},{},vi.fn())
      handler({url:'/api/quiz/'+route,headers:{'x-gymgo-ai-provider':'ollama'}},{},vi.fn())
    }
    expect(local.handler).toHaveBeenCalledTimes(16)
    expect(cloud.handler).not.toHaveBeenCalled()
    handler({url:'/api/quiz/question',headers:{'x-gymgo-ai-provider':'cloud'}},{},vi.fn())
    expect(cloud.handler).toHaveBeenCalledTimes(1)
    const res={statusCode:0,end:vi.fn()}
    handler({url:'/api/quiz/judge',headers:{'x-gymgo-ai-provider':'unknown'}},res,vi.fn())
    expect(res.statusCode).toBe(400)
    expect(local.options.env.AI_PROVIDER).toBe('ollama')
    expect(local.options.env.AI_MODEL).toBe('qwen3.5:9b')
  })
})
