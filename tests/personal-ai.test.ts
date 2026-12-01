// @vitest-environment node
import {it,expect,vi} from 'vitest'
import {createHash} from 'node:crypto'
import {handleAISettings,readPersonalCookie} from '../server/personal-ai-cookie.mjs'
import {validatePersonalAI} from '../shared/personal-ai.mjs'
import {sha256} from '../src/ai-settings/sha256'
import {createBrowserQuiz} from '../src/ai-settings/browserQuiz'
import {onRequest as personalRoute} from '../functions/api/personal-quiz/[[route]].js'
const env={PERSONAL_AI_ENABLED:'true',PERSONAL_AI_CONFIG_SECRET:'fixture-encryption-secret-'.repeat(4)}
const config={mode:'cloud',vendor:'deepseek',baseUrl:'https://api.deepseek.com/v1',model:'deepseek-chat',apiKey:'fixture-user-key-do-not-echo',consent:true}
const req=(method='GET',body?:unknown,cookie='',origin='https://game.example')=>new Request('https://game.example/api/ai-settings',{method,headers:{origin,cookie,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
const cookie=(response:Response)=>response.headers.get('set-cookie')!.split(';')[0]

it('encrypts per-browser API keys, survives new requests, never echoes the key, and makes no model call',async()=>{
 const fetcher=vi.spyOn(globalThis,'fetch')
 try{
  const a=await handleAISettings(req('POST',config),env)
  expect(a.status).toBe(200);const h=a.headers.get('set-cookie')!
  expect(h).toContain('HttpOnly');expect(h).toContain('Secure');expect(h).toContain('SameSite=Strict');expect(h).toContain('Max-Age=31536000')
  expect(h).not.toContain(config.apiKey);expect(await a.text()).not.toContain(config.apiKey)
  expect(await (await handleAISettings(req('GET',undefined,cookie(a)),env)).json()).toMatchObject({configured:true,model:'deepseek-chat'})
  expect(await readPersonalCookie(req('GET',undefined,cookie(a)),env)).toMatchObject({apiKey:config.apiKey})
  expect(await (await handleAISettings(req(),env)).json()).toMatchObject({configured:false})
  expect(fetcher).not.toHaveBeenCalled()
 }finally{fetcher.mockRestore()}
})
it('isolates browsers, keeps a key only for the same provider/base, and clears configuration',async()=>{
 const a=await handleAISettings(req('POST',config),env),b=await handleAISettings(req('POST',{...config,apiKey:'fixture-other-user-key'}),env)
 expect((await readPersonalCookie(req('GET',undefined,cookie(a)),env))!.apiKey).toBe(config.apiKey)
 expect((await readPersonalCookie(req('GET',undefined,cookie(b)),env))!.apiKey).toBe('fixture-other-user-key')
 expect((await handleAISettings(req('POST',{...config,model:'another-model',apiKey:''},cookie(a)),env)).status).toBe(200)
 expect((await handleAISettings(req('POST',{...config,vendor:'openai',baseUrl:'https://api.openai.com/v1',apiKey:''},cookie(a)),env)).status).toBe(400)
 expect((await handleAISettings(req('DELETE'),env)).headers.get('set-cookie')).toContain('Max-Age=0')
})
it('fails closed on tampering, origin changes, missing deployment secret and oversized bodies',async()=>{
 const a=await handleAISettings(req('POST',config),env)
 expect((await handleAISettings(req('GET',undefined,cookie(a)+'x'),env)).status).toBe(409)
 expect((await handleAISettings(req('POST',config,'','https://evil.example'),env)).status).toBe(403)
 expect((await handleAISettings(req('POST',config),{})).status).toBe(503)
 expect((await handleAISettings(req('POST',{...config,apiKey:'x'.repeat(5000)}),env)).status).toBe(413)
 expect((await handleAISettings(new Request('https://other.example/api/ai-settings',{headers:{cookie:cookie(a)}}),env)).status).toBe(409)
})
it('blocks SSRF endpoints, private addresses, credentials and invalid keys',()=>{
 for(const url of ['http://127.0.0.1:11434','https://127.0.0.1/v1','https://169.254.169.254/','https://api.deepseek.com.evil.example/v1','https://u:p@api.deepseek.com/v1','https://api.deepseek.com/v1?key=x'])expect(()=>validatePersonalAI({...config,baseUrl:url})).toThrow()
 expect(()=>validatePersonalAI({...config,consent:false})).toThrow()
 expect(()=>validatePersonalAI({mode:'ollama',baseUrl:'http://192.168.1.2:11434',model:'local-model'})).toThrow()
})
it('personal Pages API strips caller credentials and forwards only the encrypted-cookie key to the bound Worker',async()=>{
 const a=await handleAISettings(req('POST',config),env)
 const service={fetch:vi.fn(async(request:Request)=>{
   const internal=JSON.parse(request.headers.get('X-Personal-AI')!)
   expect(internal.apiKey).toBe(config.apiKey);expect(request.headers.get('X-Verified-Source')).toBe('192.0.2.1')
   expect(request.headers.get('authorization')).toBeNull()
   return Response.json({enabled:true})
 })}
 const request=new Request('https://game.example/api/personal-quiz/status',{headers:{cookie:cookie(a),'CF-Connecting-IP':'192.0.2.1',authorization:'Bearer attacker','X-Personal-AI':'attacker'}})
 const response=await personalRoute({request,env:{...env,QUIZ_SERVICE:service}})
 expect(response.status).toBe(200);expect(service.fetch).toHaveBeenCalledOnce();expect(await response.text()).not.toContain(config.apiKey)
 const missing=await personalRoute({request:new Request('https://game.example/api/personal-quiz/status',{headers:{'CF-Connecting-IP':'192.0.2.1'}}),env:{...env,QUIZ_SERVICE:service}})
 expect(missing.status).toBe(409);expect(service.fetch).toHaveBeenCalledOnce()
})
it('browser SHA256 matches Node for empty, Unicode and multi-block inputs',()=>{
 for(const text of ['','abc','运动准备','x'.repeat(600)])expect(sha256(text)).toBe(createHash('sha256').update(text).digest('hex'))
})
it('browser Ollama reuses the same prompts, returns real-transport fixture results, deduplicates and restores after refresh',async()=>{
 const choice={configured:true as const,id:crypto.randomUUID(),mode:'ollama' as const,vendor:'ollama',baseUrl:'http://127.0.0.1:11434',model:'fixture-local'}
 const map=new Map<string,string>(),storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v)}} as Storage
 const fetcher=vi.fn(async(url:any,init:any)=>{
   expect(url).toBe('http://127.0.0.1:11434/api/generate');const body=JSON.parse(init.body)
   expect(body.system).toContain(calls===0?'出题员':'裁判');calls++
   return Response.json({response:JSON.stringify(calls===1?{question:'运动前为何需要热身呢？',referenceAnswer:'让身体逐渐做好运动准备。',keyPoints:['活动关节'],explanation:'帮助身体逐渐适应运动。',topic:'warmup',difficulty:1,answerability:'clear'}:{verdict:'correct',basis:'matches_core',explanation:'回答表达了身体逐渐适应运动的核心意思。',monsterReaction:'这回算你聪明，我先撤啦！'})})
 }) as typeof fetch
 let calls=0
 const run=createBrowserQuiz(choice,{fetchImpl:fetcher,storage}),c:any=await run('party',{players:1,mode:'solo'})
 const op={partyId:c.partyId,levelId:'slime-forest',levelAttemptId:1,playerId:'player-1',operationId:1,kind:'question'}
 const q:any=await run('question',op,c);expect(q).toMatchObject({source:'ai',receipt:{provider:'ollama',model:'fixture-local'}})
 expect(await run('question',op,c)).toEqual(q)
 const refreshed=createBrowserQuiz(choice,{fetchImpl:fetcher,storage})
 expect(await refreshed('question',op,c)).toEqual(q)
 expect(await refreshed('judge',{...op,kind:'judge',operationId:2,questionId:q.questionId,answer:'先把关节活动开，让自己慢慢进入状态。'},c)).toMatchObject({verdict:'correct',monsterReaction:'这回算你聪明，我先撤啦！'})
 expect(calls).toBe(2)
})
