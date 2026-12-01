// @vitest-environment node
import {it,expect} from 'vitest'
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {build} from 'esbuild'
it('executes personal-key quiz calls in workerd, isolates two visitors and never uses the site key or budget',async()=>{
 const bundle=await build({entryPoints:['cloudflare/worker.mjs'],bundle:true,write:false,format:'esm',platform:'neutral',external:['node:*']})
 const calls:{key:string;model:string}[]=[]
 const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'personal-test',modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-10-30',compatibilityFlags:['nodejs_compat'],durableObjects:{QUIZ_BUDGET:{className:'QuizBudget',useSQLite:true}},
  bindings:{PUBLIC_AI_ENABLED:'false',FREE_QUOTA_CONFIRMED:'false',PERSONAL_AI_ENABLED:'true',SOURCE_HASH_SECRET:'fixture-source-secret-at-least-32-characters',AI_API_KEY:'fixture-site-key-must-not-be-used',QUIZ_ADMIN_TOKEN:'fixture-admin-token-with-at-least-32-chars'},
  outboundService:async request=>{
   const body:any=await request.json();calls.push({key:request.headers.get('authorization')||'',model:body.model})
   expect(new URL(request.url).hostname).toBe('api.deepseek.com')
   const question=body.messages[0].content.includes('出题员'),answer=JSON.parse(body.messages[1].content).answer
   const verdict=answer==='明确错误'?'incorrect':answer==='意思不明'?'uncertain':'correct'
   return Response.json({choices:[{message:{content:JSON.stringify(question?{question:'运动前为何应该循序热身？',referenceAnswer:'让身体逐渐做好准备。',keyPoints:['循序适应'],explanation:'热身帮助身体做好运动准备。',topic:'warmup',difficulty:1,answerability:'clear'}:{verdict,basis:verdict==='incorrect'?'contradicts_core':verdict==='uncertain'?'insufficient':'matches_core',explanation:verdict==='uncertain'?'信息不足无法判断。':'根据核心含义给出判断。',monsterReaction:'嘿嘿，这局结果揭晓啦！'})}}]})
  }}]}))
 try{
  const cfg=(id:string,key:string)=>({id,mode:'cloud',vendor:'deepseek',baseUrl:'https://api.deepseek.com/v1',model:'fixture-personal-model',apiKey:key})
  const a=cfg('11111111-1111-4111-a111-111111111111','fixture-user-a'),b=cfg('22222222-2222-4222-a222-222222222222','fixture-user-b')
  const run=(route:string,input?:unknown,token?:string,config=a)=>mf.dispatchFetch('https://internal/personal/'+route,{method:input?'POST':'GET',headers:{'X-Verified-Source':'192.0.2.10','X-Personal-AI':JSON.stringify(config),'Content-Type':'application/json',...(token?{'X-Party-Token':token}:{})},body:input?JSON.stringify(input):undefined})
  expect(await (await run('status')).json()).toMatchObject({enabled:true,soloSupported:true})
  const aParty:any=await (await run('party',{players:1,mode:'solo'})).json(),bParty:any=await (await run('party',{players:1,mode:'solo'},undefined,b)).json()
  const op={partyId:aParty.partyId,levelId:'slime-forest',levelAttemptId:1,playerId:'player-1',operationId:1,kind:'question'}
  const q:any=await (await run('question',op,aParty.token)).json();expect(q).toMatchObject({source:'ai'})
  expect(await (await run('question',op,aParty.token)).json()).toEqual(q);expect(calls).toHaveLength(1)
  expect(await (await run('state',{partyId:aParty.partyId},aParty.token,b)).json()).toMatchObject({error:'session_invalid'})
  expect(await (await run('judge',{...op,operationId:2,kind:'judge',questionId:q.questionId,answer:'说清楚核心意思的另一种表述'},aParty.token)).json()).toMatchObject({verdict:'correct'})
  const bOp={...op,partyId:bParty.partyId}
  const bq:any=await (await run('question',bOp,bParty.token,b)).json()
  expect(await (await run('judge',{...bOp,operationId:2,kind:'judge',questionId:bq.questionId,answer:'意思不明'},bParty.token,b)).json()).toMatchObject({verdict:'uncertain'})
  expect(await (await run('judge',{...bOp,operationId:3,kind:'judge',questionId:bq.questionId,answer:'明确错误'},bParty.token,b)).json()).toMatchObject({verdict:'incorrect'})
  expect(calls).toHaveLength(5);expect(calls.map(c=>c.key)).toEqual(['Bearer fixture-user-a','Bearer fixture-user-a','Bearer fixture-user-b','Bearer fixture-user-b','Bearer fixture-user-b'])
  const site=await mf.dispatchFetch('https://internal/admin-status',{headers:{'X-Verified-Source':'192.0.2.10',authorization:'Bearer fixture-admin-token-with-at-least-32-chars'}})
  expect(await site.json()).toMatchObject({totalCalls:0})
  const tooMany=[]
  for(let i=0;i<8;i++)tooMany.push(await (await run('question',op,aParty.token)).json())
  expect(tooMany.some((v:any)=>v.error==='rate_limited')).toBe(true);expect(calls).toHaveLength(5)
 }finally{await mf.dispose()}
},20000)

it.each(['total','daily','source','broken'])('fails closed for personal admission %s limits and storage failures',async(kind)=>{
 const {DatabaseSync}=await import('node:sqlite'),{QuizBudget}=await import('../cloudflare/worker.mjs')
 const db=new DatabaseSync(':memory:'),source='a'.repeat(64),day=new Date(Date.now()+8*3600000).toISOString().slice(0,10)
 const storage={sql:{exec(sql:string,...args:unknown[]){if(kind==='broken')throw Error('fixture-store-offline');const stmt=db.prepare(sql);if(sql.startsWith('SELECT'))return {toArray:()=>stmt.all(...args as [])};stmt.run(...args as []);return {toArray:()=>[]}}},transactionSync<T>(fn:()=>T){db.exec('BEGIN');try{const value=fn();db.exec('COMMIT');return value}catch(e){db.exec('ROLLBACK');throw e}}}
 try{
  if(kind!=='broken'){
   db.exec('CREATE TABLE personal_admission (id INTEGER PRIMARY KEY,body TEXT NOT NULL)')
   db.prepare('INSERT INTO personal_admission VALUES(1,?)').run(JSON.stringify({total:kind==='total'?1000:0,day,daily:kind==='daily'?300:0,sources:{[source]:{calls:kind==='source'?60:0,recent:[]}}}))
  }
  const object=new QuizBudget({storage},{PERSONAL_AI_ENABLED:'true'})
  const response=await object.fetch(new Request('https://internal/personal-admission',{headers:{'X-Quiz-Source':source}}))
  expect(response.status).toBe(kind==='broken'?503:429)
  expect(await response.json()).toMatchObject({error:kind==='broken'?'store_unavailable':'budget_exhausted'})
 }finally{db.close()}
})
