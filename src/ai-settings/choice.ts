import {validatePersonalAI,type AIChoice} from '../../shared/personal-ai.mjs'
export const CHOICE_KEY='gymgogo.personal-ai.choice.v1'
export function readChoice():AIChoice|null {
  const raw=localStorage.getItem(CHOICE_KEY)
  if(!raw)return null
  const v=JSON.parse(raw)
  if(v.configured!==true||!/^[-a-f0-9]{36}$/.test(v.id)||!['cloud','ollama'].includes(v.mode))throw Error('AI设置损坏，请重新保存或清除个人配置。')
  if(v.mode==='ollama')validatePersonalAI({mode:v.mode,baseUrl:v.baseUrl,model:v.model})
  // Only safe metadata is read from browser storage; cloud keys live in HttpOnly cookies.
  return {configured:true,id:v.id,mode:v.mode,vendor:v.vendor,baseUrl:v.baseUrl,model:v.model}
}
export function saveChoice(v:AIChoice|null){if(v)localStorage.setItem(CHOICE_KEY,JSON.stringify({configured:true,id:v.id,mode:v.mode,vendor:v.vendor,baseUrl:v.baseUrl,model:v.model}));else localStorage.removeItem(CHOICE_KEY)}
