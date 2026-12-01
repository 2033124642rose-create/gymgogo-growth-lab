import {validatePersonalAI,personalEnv} from '../shared/personal-ai.mjs'
import {createQuizService} from '../server/quiz-core.mjs'
import {openBudgetStore} from './budget-store.mjs'
import {createHmac,timingSafeEqual} from 'node:crypto'
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}})
const bounded=(v,fallback,max)=>{const n=Number(v??fallback);if(!Number.isInteger(n)||n<1||n>max)throw Error('configuration');return n}
export async function readJSON(request){
  if(!request.headers.get('content-type')?.includes('application/json'))throw Error('invalid_request')
  const reader=request.body?.getReader();if(!reader)throw Error('invalid_request')
  let size=0;const chunks=[]
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2048){await reader.cancel();throw Error('too_large')}chunks.push(Buffer.from(value))}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
export class QuizBudget {
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.tail=Promise.resolve();this.queued=0}
  async fetch(request){
    if(new URL(request.url).pathname==='/personal-admission')return this.admitPersonal(request)
    // Serialize the entire model operation. Queue admission is NOT an accounting mechanism.
    if(this.queued>=4)return json({error:'party_busy'},429)
    this.queued++
    const previous=this.tail;let release
    this.tail=new Promise(resolve=>{release=resolve})
    try{await previous;return await this.run(request)}catch{return json({error:'store_unavailable'},503)}
    finally{this.queued--;release()}
  }
  admitPersonal(request){
    if(this.env.PERSONAL_AI_ENABLED!=='true')return json({error:'personal_ai_disabled'},503)
    const source=request.headers.get('X-Quiz-Source')
    if(!/^[a-f0-9]{64}$/.test(source||''))return json({error:'source_unavailable'},403)
    try{return this.ctx.storage.transactionSync(()=>{
      this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS personal_admission (id INTEGER PRIMARY KEY CHECK(id=1),body TEXT NOT NULL)')
      const rows=this.ctx.storage.sql.exec('SELECT body FROM personal_admission WHERE id=1').toArray()
      const state=rows.length?JSON.parse(rows[0].body):{total:0,day:'',daily:0,sources:{}}
      if(!Number.isSafeInteger(state.total)||state.total<0||!Number.isSafeInteger(state.daily)||state.daily<0||!state.sources)throw Error()
      const now=Date.now(),day=new Date(now+8*3600000).toISOString().slice(0,10)
      if(state.day!==day){state.day=day;state.daily=0;state.sources={}}
      const entry=state.sources[source]??{calls:0,recent:[]}
      if(!Number.isSafeInteger(entry.calls)||entry.calls<0||!Array.isArray(entry.recent)||entry.recent.some(t=>!Number.isFinite(t)))throw Error()
      entry.recent=entry.recent.filter(t=>now-t<60000)
      if(state.total>=1000||state.daily>=300||entry.calls>=60)return json({error:'budget_exhausted'},429)
      if(entry.recent.length>=10)return json({error:'rate_limited'},429)
      state.total++;state.daily++;entry.calls++;entry.recent.push(now);state.sources[source]=entry
      const body=JSON.stringify(state);if(body.length>1000000)throw Error()
      this.ctx.storage.sql.exec('INSERT INTO personal_admission(id,body) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body',body)
      return json({allowed:true})
    })}catch{return json({error:'store_unavailable'},503)}
  }
  async run(request){
    let env=this.env,personal=null
    const url=new URL(request.url),route=url.pathname.split('/').at(-1)
    if(url.pathname.startsWith('/personal/')){
      if(env.PERSONAL_AI_ENABLED!=='true')return json({error:'personal_ai_disabled'},503)
      try{
        const supplied=JSON.parse(request.headers.get('X-Personal-AI')||'null')
        personal=validatePersonalAI({mode:'cloud',vendor:supplied.vendor,baseUrl:supplied.baseUrl,model:supplied.model,apiKey:supplied.apiKey,consent:true})
        env={...env,...personalEnv(personal),PUBLIC_AI_ENABLED:'true',FREE_QUOTA_CONFIRMED:'true'}
      }catch{return json({error:'personal_ai_missing'},403)}
    }
    if(route!=='admin-status'&&(env.PUBLIC_AI_ENABLED!=='true'||env.FREE_QUOTA_CONFIRMED!=='true'))return json(route==='status'?{enabled:false,notice:'AI知识挑战暂未启用，纯运动冒险仍可使用。'}:{error:'disabled'})
    const limits={total:bounded(env.QUIZ_APPROVED_CALLS,1000,1000000),daily:bounded(env.QUIZ_DAILY_CALLS,300,1000000),sourceDaily:bounded(env.QUIZ_SOURCE_DAILY_CALLS,60,1000000),sourceMinute:bounded(env.QUIZ_SOURCE_MINUTE_CALLS,10,1000000)}
    const source=request.headers.get('X-Quiz-Source')
    if(!/^[a-f0-9]{64}$/.test(source||''))return json({error:'source_unavailable'},403)
    const store=openBudgetStore(this.ctx.storage,{source,limits,personal:!!personal})
    if(route==='admin-status'){
      const expected=env.QUIZ_ADMIN_TOKEN||'',actual=request.headers.get('Authorization')||''
      if(expected.length<32||actual.length!==expected.length+7||!timingSafeEqual(Buffer.from(actual.slice(7)),Buffer.from(expected))||!actual.startsWith('Bearer '))return json({error:'forbidden'},403)
      const d=store.read();return json({totalCalls:d.totalCalls,reservedCny:d.totalReservedMicro/1e6,day:d.day,dailyCalls:d.dailyCalls,limits})
    }
    const core=createQuizService({env:{...env,GYMGO_QUIZ_ENABLED:'true',QUIZ_APPROVED_CALLS:String(limits.total),QUIZ_DAILY_CALLS:String(limits.daily)},openStore:()=>store,cloud:true,personalAI:!!personal,timeoutMs:bounded(env.MODEL_TIMEOUT_MS,12000,12000)})
    const capability=core.capability()
    // A read failure must close even the capability check.
    store.read()
    if(route==='status')return json({...capability,notice:capability.enabled?'AI知识挑战已启用，每人每关一道题；受全站及来源额度保护。':capability.notice})
    if(!capability.enabled)return json({error:'disabled'},503)
    const input=await readJSON(request),token=request.headers.get('X-Party-Token')
    let result
    if(route==='party')result=core.createParty(input.players,input.mode)
    else if(['question','judge'].includes(route)){
      if(input.kind!==route)return json({error:'invalid_operation'},400)
      result=await core.evaluate(input,token)
    }else if(['state','advance','retry','close'].includes(route))result=core.sessionAction(route,input.partyId,token,input)
    else return json({error:'not_found'},404)
    return json(result,result.error?409:200)
  }
}
// No public Worker route: only a Pages service binding may reach the singleton.
export default {async fetch(request,env){
  if(!env.QUIZ_BUDGET||!env.SOURCE_HASH_SECRET||env.SOURCE_HASH_SECRET.length<32)return json({error:'disabled'},503)
  const source=request.headers.get('X-Verified-Source')
  if(!source||source.length>64)return json({error:'source_unavailable'},403)
  const headers=new Headers(request.headers)
  headers.delete('X-Verified-Source');headers.set('X-Quiz-Source',createHmac('sha256',env.SOURCE_HASH_SECRET).update(source).digest('hex'))
  const url=new URL(request.url)
  if(url.pathname.startsWith('/personal/')){
    if(env.PERSONAL_AI_ENABLED!=='true')return json({error:'personal_ai_disabled'},503)
    let config
    try{
      config=JSON.parse(headers.get('X-Personal-AI')||'null')
      if(!/^[a-f0-9-]{36}$/.test(config.id))throw Error()
      validatePersonalAI({mode:'cloud',vendor:config.vendor,baseUrl:config.baseUrl,model:config.model,apiKey:config.apiKey,consent:true})
    }catch{return json({error:'personal_ai_missing'},403)}
    const route=url.pathname.split('/').at(-1)
    if(!['status','party','question','judge','state','advance','retry','close'].includes(route))return json({error:'not_found'},404)
    if(['question','judge'].includes(route)){
      // Conservative admission counts are independent of model billing and the site ledger.
      // Duplicate attempts also occupy admission slots; no automatic refund or retry.
      const gateHeaders=new Headers({'X-Quiz-Source':headers.get('X-Quiz-Source')})
      const admitted=await env.QUIZ_BUDGET.get(env.QUIZ_BUDGET.idFromName('personal-admission-v1')).fetch(new Request('https://quiz.internal/personal-admission',{method:'POST',headers:gateHeaders}))
      if(!admitted.ok)return admitted
    }
    return env.QUIZ_BUDGET.get(env.QUIZ_BUDGET.idFromName('personal-user-'+config.id)).fetch(new Request(request,{headers}))
  }
  // Ignore any injected personal headers on the original website-service route.
  headers.delete('X-Personal-AI')
  return env.QUIZ_BUDGET.get(env.QUIZ_BUDGET.idFromName('global-budget-v1')).fetch(new Request(request,{headers}))
}}
