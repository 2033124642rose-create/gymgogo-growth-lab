import {readPersonalCookie,settingsJSON} from '../../../server/personal-ai-cookie.mjs'
export async function onRequest({request,env}){
  const url=new URL(request.url),route=url.pathname.split('/').at(-1)
  if(!['status','party','question','judge','state','advance','retry','close'].includes(route))return settingsJSON({error:'not_found'},404)
  if(request.method!==(route==='status'?'GET':'POST'))return settingsJSON({error:'method_not_allowed'},405)
  if(request.headers.get('sec-fetch-site')==='cross-site'||request.headers.get('origin')&&request.headers.get('origin')!==url.origin||request.method==='POST'&&request.headers.get('origin')!==url.origin)return settingsJSON({error:'origin'},403)
  if(env.PERSONAL_AI_ENABLED!=='true'||!env.QUIZ_SERVICE)return settingsJSON({error:'personal_ai_disabled'},503)
  let config;try{config=await readPersonalCookie(request,env)}catch{return settingsJSON({error:'personal_ai_missing'},409)}
  if(!config)return settingsJSON({error:'personal_ai_missing'},409)
  const source=request.headers.get('CF-Connecting-IP');if(!source)return settingsJSON({error:'source_unavailable'},403)
  try{
    let body
    if(request.method==='POST'){
      if(!request.headers.get('content-type')?.startsWith('application/json'))return settingsJSON({error:'invalid_request'},415)
      const reader=request.body?.getReader();if(!reader)return settingsJSON({error:'invalid_request'},400)
      const chunks=[];let size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2048){await reader.cancel();return settingsJSON({error:'too_large'},413)}chunks.push(value)}
      body=new Uint8Array(size);let offset=0;for(const value of chunks){body.set(value,offset);offset+=value.length}
    }
    const headers=new Headers({'X-Verified-Source':source,'Content-Type':'application/json','X-Personal-AI':JSON.stringify(config)})
    const token=request.headers.get('X-Party-Token');if(token)headers.set('X-Party-Token',token)
    return await env.QUIZ_SERVICE.fetch(new Request('https://quiz.internal/personal/'+route,{method:request.method,headers,body}))
  }catch{return settingsJSON({error:'store_unavailable'},503)}
}
