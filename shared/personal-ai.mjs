// Public-safe metadata and validation. No site keys or environment fallbacks.
export const CLOUD_ENDPOINTS={
  bailian:['https://dashscope.aliyuncs.com/compatible-mode/v1','https://dashscope-intl.aliyuncs.com/compatible-mode/v1'],
  deepseek:['https://api.deepseek.com/v1','https://api.deepseek.com'],
  openai:['https://api.openai.com/v1'],
}
export function validatePersonalAI(input,existing=null){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['mode','vendor','baseUrl','model','apiKey','consent'].includes(k)))throw Error('配置格式不正确。')
  const {mode,vendor}=input
  const baseUrl=typeof input.baseUrl==='string'?input.baseUrl.trim().replace(/\/+$/,''):'',model=typeof input.model==='string'?input.model.trim():''
  if(!/^[-a-zA-Z0-9_.:/@]{1,100}$/.test(model))throw Error('请填写有效的模型名称。')
  if(mode==='ollama'){
    if(!/^http:\/\/(127\.0\.0\.1|localhost):11434$/.test(baseUrl))throw Error('本地地址仅支持 http://127.0.0.1:11434 或 http://localhost:11434。')
    return {mode,vendor:'ollama',baseUrl,model}
  }
  if(mode!=='cloud'||!CLOUD_ENDPOINTS[vendor]?.includes(baseUrl))throw Error('请选择支持的官方API地址，暂不接受任意代理地址。')
  if(input.consent!==true)throw Error('请先确认已了解API调用费用和Key处理方式。')
  const apiKey=input.apiKey===''&&existing?.vendor===vendor&&existing.baseUrl===baseUrl?existing.apiKey:input.apiKey
  if(typeof apiKey!=='string'||!apiKey||apiKey.length>1024||/[\x00-\x20\x7f]/.test(apiKey))throw Error('请填写有效的API Key；更换服务商或接口地址时需重新填写。')
  return {mode,vendor,baseUrl,model,apiKey}
}
export const personalMetadata=config=>config?{configured:true,id:config.id,mode:config.mode,vendor:config.vendor,baseUrl:config.baseUrl,model:config.model}:{configured:false}
export function personalEnv(config){return {AI_PROVIDER:config.vendor==='bailian'?'bailian':'openai-compatible',AI_API_STYLE:'openai-compatible',
  AI_BASE_URL:config.baseUrl,AI_ALLOWED_HOSTS:new URL(config.baseUrl).hostname,AI_MODEL:config.model,AI_API_KEY:config.apiKey,
  GYMGO_QUIZ_ENABLED:'true',PUBLIC_AI_ENABLED:'false',QUIZ_MAX_LEVEL:'3',AI_DAILY_LIMIT:'60'}
}
