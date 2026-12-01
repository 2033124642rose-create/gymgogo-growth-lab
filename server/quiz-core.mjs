import { createAIClient } from './ai/client.mjs'
import { randomUUID,createHash,timingSafeEqual } from 'node:crypto'
import { createQuizEngine } from '../shared/quiz-engine.mjs'
const fail=error=>({error})
export function createQuizService(options={}) {
  const {env=process.env,fetchImpl=fetch,timeoutMs}=options
  const core=createQuizEngine({...options,env,ai:createAIClient({env,fetchImpl,timeoutMs}),runtime:{
    uuid:randomUUID,sha:value=>createHash('sha256').update(value).digest('hex'),
    equal:(a,b)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b)),
  }})
  const {capability,createParty,evaluate,sessionAction}=core
  async function handler(req,res){
    const send=(status,value)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(value))}
    const host=req.headers.host||'',remote=req.socket?.remoteAddress
    if(!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote))return send(403,fail('local_only'))
    if(req.headers.origin&&req.headers.origin!==`http://${host}`)return send(403,fail('origin'))
    const route=req.url?.split('?')[0].split('/').at(-1)
    if(route==='status'&&req.method==='GET')return send(200,capability())
    if(req.method!=='POST')return send(405,fail('method_not_allowed'))
    if(!req.headers['content-type']?.includes('application/json'))return send(415,fail('content_type'))
    try{
      const chunks=[];let size=0;for await(const chunk of req){const bytes=Buffer.from(chunk);size+=bytes.length;if(size>2048)return send(413,fail('too_large'));chunks.push(bytes)}
      const input=JSON.parse(Buffer.concat(chunks).toString('utf8')),token=req.headers['x-party-token']
      let value
      if(route==='party')value=createParty(input.players,input.mode)
      else if(route==='question'||route==='judge'){
        if(input.kind!==(route==='question'?'question':'judge'))return send(400,fail('invalid_operation'))
        value=await evaluate(input,token)
      }else if(['state','advance','retry','close'].includes(route))value=sessionAction(route,input.partyId,token,input)
      else return send(404,fail('not_found'))
      send(value.error?409:200,value)
    }catch{send(400,fail('invalid_request'))}
  }
  return {...core,handler}
}
