import {createQuizEngine} from '../../shared/quiz-engine.mjs'
import {validatePersonalAI,type AIChoice} from '../../shared/personal-ai.mjs'
import {sha256} from './sha256'
import type {QuizCredentials} from '../party/quizClient'

export const LOCAL_CONNECTION_ERROR='无法连接你电脑上的Ollama。请确认服务已启动、模型已下载；为当前网站配置精确的OLLAMA_ORIGINS，并允许浏览器访问本地网络。不会改用云端API。'
async function boundedJSON(response:Response,max=64000){
  if(!response.ok)throw Error('model_unavailable')
  const reader=response.body?.getReader();if(!reader)throw Error('model_format')
  const chunks:Uint8Array[]=[];let size=0
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('model_format')}chunks.push(value)}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  return JSON.parse(new TextDecoder().decode(bytes))
}
export async function probeOllama(choice:AIChoice,fetchImpl:typeof fetch=fetch){
  validatePersonalAI({mode:'ollama',baseUrl:choice.baseUrl,model:choice.model})
  try{
    const response=await fetchImpl(choice.baseUrl+'/api/tags',{signal:AbortSignal.timeout(8000),credentials:'omit',redirect:'error'})
    const value=await boundedJSON(response)
    if(!Array.isArray(value.models)||!value.models.some((m:{name?:string;model?:string})=>[m.name,m.model].includes(choice.model)))throw Error('model_missing')
  }catch(e){throw Error(e instanceof Error&&e.message==='model_missing'?'Ollama已连接，但未找到此模型；请先在本机下载对应模型。':LOCAL_CONNECTION_ERROR)}
}
export function createBrowserQuiz(choice:AIChoice,{fetchImpl=fetch,storage=localStorage}:{fetchImpl?:typeof fetch;storage?:Storage}={}){
  validatePersonalAI({mode:'ollama',baseUrl:choice.baseUrl,model:choice.model})
  const storeKey='gymgogo.personal-ai.local-turns.'+choice.id
  const engine=createQuizEngine({env:{QUIZ_MAX_LEVEL:'3'},localOwnKey:true,
    runtime:{uuid:()=>crypto.randomUUID(),sha:sha256,equal:(a:string,b:string)=>a===b},
    openStore:()=>({
      read(){const raw=storage.getItem(storeKey);if(!raw)return {version:1,totalCalls:0,totalReservedMicro:0,day:'',dailyCalls:0,reservedMicro:0,recent:[],parties:{}};const value=JSON.parse(raw);if(value.version!==1||!value.parties||!Array.isArray(value.recent))throw Error('store_unavailable');return value},
      write(change:(data:unknown)=>unknown){const data=this.read(),result=change(data),text=JSON.stringify(data);if(text.length>1000000)throw Error('store_unavailable');storage.setItem(storeKey,text);return structuredClone(result)},close(){},
    }),
    ai:{provider:'ollama',model:choice.model,status:()=>({ready:true}),async generateJSON(input:{messages:{role:string;content:string}[];maxTokens:number;temperature:number}){
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000)
      try{
        const system=input.messages.find(m=>m.role==='system')?.content||'',prompt=input.messages.filter(m=>m.role!=='system').map(m=>m.content).join('\n')
        const response=await fetchImpl(choice.baseUrl+'/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',signal:controller.signal,body:JSON.stringify({model:choice.model,system,prompt,stream:false,think:false,format:'json',options:{temperature:input.temperature,num_predict:input.maxTokens}})})
        const envelope=await boundedJSON(response,32000)
        if(typeof envelope.response!=='string')throw Error('model_format')
        return JSON.parse(envelope.response.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i,'').replace(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i,'$1'))
      }catch(e){if(controller.signal.aborted)throw Error('model_timeout');throw e}finally{clearTimeout(timer)}
    }},
  })
  return async(route:string,input:Record<string,unknown>|undefined,credentials?:QuizCredentials)=>{
    if(route==='status')return engine.capability()
    if(route==='party')return engine.createParty(typeof input?.players==='number'?input.players:NaN,typeof input?.mode==='string'?input.mode:undefined)
    if(['question','judge'].includes(route))return input?.kind===route?engine.evaluate(input,credentials?.token||''):{error:'invalid_operation'}
    if(['state','advance','retry','close'].includes(route))return engine.sessionAction(route,typeof input?.partyId==='string'?input.partyId:'',credentials?.token||'',input)
    return {error:'not_found'}
  }
}
let cached:{id:string;run:ReturnType<typeof createBrowserQuiz>}|null=null
export async function browserQuizRequest(choice:AIChoice,route:string,input?:unknown,credentials?:QuizCredentials){
  if(!navigator.locks)throw Error('当前浏览器不支持安全的本地问答并发控制，请使用新版Chrome或Edge，或选择云端API。')
  return navigator.locks.request('gymgogo-local-ai-'+choice.id,async()=>{
    if(cached?.id!==choice.id)cached={id:choice.id,run:createBrowserQuiz(choice)}
    return cached!.run(route,input as Record<string,unknown>|undefined,credentials)
  })
}
