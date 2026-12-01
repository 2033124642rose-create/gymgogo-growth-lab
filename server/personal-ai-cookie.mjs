import {validatePersonalAI,personalMetadata} from '../shared/personal-ai.mjs'
const encoder=new TextEncoder(),decoder=new TextDecoder(),YEAR=365*86400
export const settingsJSON=(value,status=200,headers={})=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}})
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const unb64=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
export function cookieName(request){return new URL(request.url).protocol==='https:'?'__Host-gymgogo-personal-ai':'gymgogo-personal-ai'}
async function key(env){
  const secret=env.PERSONAL_AI_CONFIG_SECRET
  if(typeof secret!=='string'||secret.length<64)throw Error('settings_unavailable')
  return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',encoder.encode(secret)),{name:'AES-GCM'},false,['encrypt','decrypt'])
}
export async function readPersonalCookie(request,env){
  const name=cookieName(request)+'=',raw=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name))?.slice(name.length)
  if(!raw)return null
  try{
    if(raw.length>3800)throw Error()
    const [iv,data]=raw.split('.')
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv),additionalData:encoder.encode(new URL(request.url).origin)},await key(env),unb64(data))
    const config=JSON.parse(decoder.decode(plain))
    if(!/^[a-f0-9-]{36}$/.test(config.id)||!Number.isFinite(config.expires)||config.expires<Date.now()||config.expires>Date.now()+YEAR*1000+60000)throw Error()
    return {...validatePersonalAI({mode:'cloud',vendor:config.vendor,baseUrl:config.baseUrl,model:config.model,apiKey:config.apiKey,consent:true}),id:config.id,expires:config.expires}
  }catch{throw Error('settings_invalid')}
}
async function seal(config,request,env){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(new URL(request.url).origin)},await key(env),encoder.encode(JSON.stringify(config)))
  const value=b64(iv)+'.'+b64(new Uint8Array(data))
  if(value.length>3800)throw Error('settings_size')
  return cookieName(request)+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+YEAR+(new URL(request.url).protocol==='https:'?'; Secure':'')
}
export async function handleAISettings(request,env){
  const url=new URL(request.url),origin=request.headers.get('origin')
  if(url.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(url.hostname))return settingsJSON({error:'个人配置需要HTTPS连接。'},403)
  if((origin&&origin!==url.origin)||request.headers.get('sec-fetch-site')==='cross-site'||request.method!=='GET'&&origin!==url.origin)return settingsJSON({error:'不允许跨站修改配置。'},403)
  if(request.method==='DELETE')return settingsJSON({configured:false},200,{'Set-Cookie':cookieName(request)+'=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'+(url.protocol==='https:'?'; Secure':'')})
  if(env.PERSONAL_AI_ENABLED!=='true'||!env.PERSONAL_AI_CONFIG_SECRET||env.PERSONAL_AI_CONFIG_SECRET.length<64)return settingsJSON({available:false,error:'当前网站尚未配置个人API服务；本地Ollama仍可设置。'},503)
  if(request.method==='GET'){
    try{return settingsJSON({available:true,...personalMetadata(await readPersonalCookie(request,env))})}catch{return settingsJSON({available:true,error:'个人配置无法读取，请重新保存；不会改用网站Key。'},409)}
  }
  if(request.method!=='POST')return settingsJSON({error:'不支持此操作。'},405)
  if(!request.headers.get('content-type')?.startsWith('application/json'))return settingsJSON({error:'请求格式不正确。'},415)
  try{
    const reader=request.body?.getReader();if(!reader)return settingsJSON({error:'请求为空。'},400)
    let size=0;const chunks=[]
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return settingsJSON({error:'配置过长。'},413)}chunks.push(value)}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
    let input;try{input=JSON.parse(decoder.decode(bytes))}catch{return settingsJSON({error:'请求格式不正确。'},400)}
    let existing;try{existing=await readPersonalCookie(request,env)}catch{/* Explicitly replacing damaged or expired settings is allowed. */}
    let config;try{config=validatePersonalAI(input,existing)}catch(error){return settingsJSON({error:error.message},400)}
    if(config.mode!=='cloud')return settingsJSON({error:'本地模型设置应保存在用户浏览器。'},400)
    config={...config,id:crypto.randomUUID(),expires:Date.now()+YEAR*1000}
    const cookie=await seal(config,request,env)
    return settingsJSON({available:true,...personalMetadata(config)},200,{'Set-Cookie':cookie})
  }catch{return settingsJSON({error:'无法安全保存配置；未请求模型。'},503)}
}
