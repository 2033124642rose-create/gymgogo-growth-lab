import {randomBytes} from 'node:crypto'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {handleAISettings,readPersonalCookie} from './personal-ai-cookie.mjs'
import {personalEnv} from '../shared/personal-ai.mjs'
import {createQuizService} from './quiz.mjs'
export function personalAIDevPlugin(){return {name:'personal-ai-settings',configureServer(server){
  const services=new Map();let loading
  const env=()=>loading??=(async()=>{await mkdir('.local',{recursive:true});let key;try{key=await readFile('.local/personal-ai-cookie-key','utf8')}catch(e){if(e.code!=='ENOENT')throw e;key=randomBytes(48).toString('hex');await writeFile('.local/personal-ai-cookie-key',key,{mode:0o600,flag:'wx'})}return {PERSONAL_AI_CONFIG_SECRET:key,PERSONAL_AI_ENABLED:'true'}})()
  server.httpServer?.once('close',()=>{for(const core of services.values())core.close()})
  server.middlewares.use((req,res,next)=>{
    const route=req.url?.split('?')[0]
    if(route!=='/api/ai-settings'&&!route?.startsWith('/api/personal-quiz/'))return next()
    void (async()=>{
      const host=req.headers.host||'',remote=req.socket?.remoteAddress
      const send=(value,status=200)=>{res.statusCode=status;res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value))}
      if(!/^(127\.0\.0\.1|localhost)(?::\d+)?$/.test(host)||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote))return send({error:'local_only'},403)
      if(req.headers.origin&&req.headers.origin!=='http://'+host||req.headers['sec-fetch-site']==='cross-site'||req.method!=='GET'&&req.headers.origin!=='http://'+host)return send({error:'origin'},403)
      const headers=new Headers();for(const [name,value] of Object.entries(req.headers))if(typeof value==='string')headers.set(name,value)
      const configEnv=await env()
      if(route==='/api/ai-settings'){
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)return send({error:'配置过长。'},413);chunks.push(chunk)}
        const response=await handleAISettings(new Request('http://'+host+req.url,{method:req.method,headers,body:chunks.length?Buffer.concat(chunks):undefined}),configEnv)
        res.statusCode=response.status;response.headers.forEach((value,key)=>res.setHeader(key,value));return res.end(await response.text())
      }
      const request=new Request('http://'+host+req.url,{headers}),config=await readPersonalCookie(request,configEnv)
      if(!config)return send({error:'personal_ai_missing'},409)
      if(!services.has(config.id)){
        if(services.size>=16)return send({error:'model_busy'},429)
        services.set(config.id,createQuizService({env:personalEnv(config),personalAI:true,filename:'.local/personal-quiz-'+config.id+'.json'}))
      }
      return services.get(config.id).handler(req,res)
    })().catch(()=>{if(!res.writableEnded){res.statusCode=503;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:'personal_ai_unavailable'}))}})
  })
}}}
