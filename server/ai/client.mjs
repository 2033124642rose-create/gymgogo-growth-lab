import { resolveAIConfig } from './config.mjs'
import { openAICompatibleJSON } from './openai-compatible.mjs'
import { ollamaGenerateJSON } from './ollama.mjs'

export function createAIClient({env=process.env,fetchImpl=fetch,timeoutMs}={}) {
  const resolved=resolveAIConfig(env)
  // Local model loading shares the inference request's bounded waiting time.
  const timeoutLimit=resolved.ok&&resolved.config.provider==='ollama'?90000:12000
  // Only this safe status / model identity may be used in capabilities and receipts.
  const status=resolved.ok?{ready:true,notice:''}:{ready:false,notice:resolved.notice}
  return {
    status:()=>({...status}),
    model:resolved.ok?resolved.config.model:null,
    provider:resolved.ok?resolved.config.provider:null,
    async generateJSON({messages,maxTokens,temperature}) {
      if(!resolved.ok)throw Error('model_config')
      if(!Array.isArray(messages)||!messages.length||Buffer.byteLength(JSON.stringify(messages),'utf8')>9000)throw Error('input_too_large')
      if(!Number.isInteger(maxTokens)||maxTokens<1||maxTokens>400||!Number.isFinite(temperature)||temperature<0||temperature>2)throw Error('invalid_model_request')
      const controller=new AbortController()
      const timer=setTimeout(()=>controller.abort(),Number.isFinite(timeoutMs)?Math.max(1,Math.min(timeoutLimit,timeoutMs)):timeoutLimit)
      const abort=new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(Error('model_timeout')),{once:true}))
      try {
        // No retries or fallback providers: each call corresponds to exactly one reserved attempt.
        const adapter=resolved.config.provider==='ollama'?ollamaGenerateJSON:openAICompatibleJSON
        return await Promise.race([adapter(resolved.config,{messages,maxTokens,temperature},{fetchImpl,signal:controller.signal}),abort])
      }catch(error){
        if(controller.signal.aborted)throw Error('model_timeout')
        // Never propagate transport messages, URLs, headers or raw provider bodies.
        if(['model_format','model_forbidden','model_quota_exhausted','model_busy','model_unavailable'].includes(error?.message))throw error
        throw Error('model_unavailable')
      }finally{clearTimeout(timer)}
    },
  }
}
