import {useEffect,useRef,useState} from 'react'
import {CLOUD_ENDPOINTS,validatePersonalAI,type AIChoice} from '../../shared/personal-ai.mjs'
import {readChoice,saveChoice} from './choice'
import './ai-settings.css'
const DEFAULTS={bailian:'qwen-flash',deepseek:'deepseek-chat',openai:''}
type Vendor=keyof typeof DEFAULTS
export default function AISettings({enabled=true}:{enabled?:boolean}){
  const [open,setOpen]=useState(false),[choice,setChoice]=useState<AIChoice|null>(null),[savedCloud,setSavedCloud]=useState<AIChoice|null>(null)
  const [cloudReady,setCloudReady]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
  const [mode,setMode]=useState<'cloud'|'ollama'>('ollama'),[vendor,setVendor]=useState<Vendor>('bailian')
  const [baseUrl,setBaseUrl]=useState('http://127.0.0.1:11434'),[model,setModel]=useState('qwen3.5:9b'),[key,setKey]=useState(''),[consent,setConsent]=useState(false)
  const panel=useRef<HTMLElement>(null),opener=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    if(!enabled)return
    let alive=true
    try{setChoice(readChoice())}catch{setNotice('AI设置无法读取，请重新设置或清除个人配置。')}
    void fetch('/api/ai-settings',{cache:'no-store'}).then(async response=>{
      const value=await response.json();if(!alive)return
      setCloudReady(value.available===true)
      if(value.configured&&response.ok){setSavedCloud(value);if(!readChoice()){saveChoice(value);setChoice(value)}}
    }).catch(()=>{if(alive)setCloudReady(false)})
    return()=>{alive=false}
  },[enabled])
  useEffect(()=>{if(!open)return;panel.current?.focus();const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy){setOpen(false);setKey('');opener.current?.focus()}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[open,busy])
  if(!enabled)return null
  function changeMode(next:'cloud'|'ollama'){
    setMode(next);setKey('');setConsent(false);setNotice('')
    setBaseUrl(next==='ollama'?'http://127.0.0.1:11434':CLOUD_ENDPOINTS[vendor][0]);setModel(next==='ollama'?'qwen3.5:9b':DEFAULTS[vendor])
  }
  function changeVendor(next:Vendor){setVendor(next);setBaseUrl(CLOUD_ENDPOINTS[next][0]);setModel(DEFAULTS[next]);setKey('');setConsent(false)}
  function show(){
    const current=choice||savedCloud
    if(current){setMode(current.mode);setVendor(current.vendor==='ollama'?'bailian':current.vendor as Vendor);setBaseUrl(current.baseUrl);setModel(current.model)}
    setKey('');setConsent(false);setNotice('');setOpen(true)
  }
  async function save(event:React.FormEvent){
    event.preventDefault();if(busy)return;setBusy(true);setNotice('')
    try{
      let next:AIChoice
      if(mode==='ollama'){
        const checked=validatePersonalAI({mode,baseUrl,model})
        // No key is stored here. Identical saves retain local question deduplication state.
        next={configured:true,id:choice?.mode==='ollama'&&choice.baseUrl===checked.baseUrl&&choice.model===checked.model?choice.id:crypto.randomUUID(),mode,vendor:'ollama',baseUrl:checked.baseUrl,model:checked.model}
      }else{
        const response=await fetch('/api/ai-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode,vendor,baseUrl,model,apiKey:key,consent})})
        const value=await response.json();if(!response.ok)throw Error(value.error||'保存失败，未调用模型。');next=value;setSavedCloud(value)
      }
      saveChoice(next);setChoice(next);setKey('');setConsent(false)
      setNotice('已保存，刷新与下次访问继续使用。未调用模型；请重新创建挑战。清除浏览器数据、配置有效期届满或网站更换加密密钥后需重新设置。')
    }catch(error){setNotice(error instanceof Error?error.message:'保存失败，未调用模型。')}finally{setBusy(false)}
  }
  async function clear(){
    if(busy)return;setBusy(true)
    try{
      const response=await fetch('/api/ai-settings',{method:'DELETE'});if(!response.ok)throw Error('无法清除服务器配置Cookie，请稍后再试。')
      saveChoice(null);setChoice(null);setSavedCloud(null);setKey('');setNotice('个人配置已清除，后续新挑战使用网站原有设置。')
    }catch(error){setNotice(error instanceof Error?error.message:'清除失败。')}finally{setBusy(false)}
  }
  async function probe(){
    if(busy)return;setBusy(true);setNotice('正在检查本机Ollama，仅查询已安装模型，不生成题目…')
    try{
      const checked=validatePersonalAI({mode:'ollama',baseUrl,model})
      await (await import('./browserQuiz')).probeOllama({configured:true,id:crypto.randomUUID(),mode:'ollama',vendor:'ollama',baseUrl:checked.baseUrl,model:checked.model})
      setNotice('已连接本机Ollama并找到模型；尚未执行模型推理。请保存后进入游戏。')
    }catch(error){setNotice(error instanceof Error?error.message:'本地连接失败。')}finally{setBusy(false)}
  }
  return <section className="local-ai-panel" aria-label="个人AI设置"><div><strong>你的AI</strong><span>{choice?`${choice.mode==='ollama'?'本地模型':'自己的API'} · ${choice.model}`:'使用网站默认AI设置'}</span></div><button ref={opener} className="help-button" onClick={show}>AI设置</button>
    {open&&<div className="local-ai-backdrop"><section ref={panel} tabIndex={-1} className="local-ai-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-settings-title">
      <header><h2 id="ai-settings-title">个人AI设置</h2><button disabled={busy} onClick={()=>{setOpen(false);setKey('');opener.current?.focus()}}>关闭</button></header>
      <p>只影响当前浏览器，不修改其他用户的配置。更改后需重新创建挑战；不会自动切换服务或重复请求。</p>
      <form onSubmit={save}><fieldset disabled={busy}><legend>选择AI来源</legend><label><input type="radio" name="personal-mode" checked={mode==='ollama'} onChange={()=>changeMode('ollama')}/>本地 Ollama</label><label><input type="radio" name="personal-mode" checked={mode==='cloud'} onChange={()=>changeMode('cloud')}/>云端 API</label></fieldset>
        {mode==='cloud'&&<label>API服务<select disabled={busy} value={vendor} onChange={e=>changeVendor(e.target.value as Vendor)}><option value="bailian">阿里云百炼</option><option value="deepseek">DeepSeek</option><option value="openai">OpenAI官方接口</option></select></label>}
        <label>接口地址{mode==='cloud'?<select disabled={busy} value={baseUrl} onChange={e=>setBaseUrl(e.target.value)}>{CLOUD_ENDPOINTS[vendor].map(url=><option key={url} value={url}>{url}</option>)}</select>:<input disabled={busy} value={baseUrl} required onChange={e=>setBaseUrl(e.target.value)} spellCheck={false}/>}</label>
        <label>模型名称<input disabled={busy} required maxLength={100} value={model} onChange={e=>setModel(e.target.value)} placeholder="填写模型ID" spellCheck={false}/></label>
        {mode==='cloud'?<>
          {!cloudReady&&<p role="alert">网站个人API后端尚未就绪，请先选择本地模型，或等待维护者配置服务。</p>}
          <label>API Key<input disabled={busy} type="password" maxLength={1024} autoComplete="off" value={key} onChange={e=>setKey(e.target.value)} placeholder={savedCloud?'相同服务和地址可留空沿用已保存Key':'填写你自己的API Key'}/></label>
          <p className="local-ai-note">Key通过HTTPS发送给网站服务端，服务端会为调用模型而解密使用。Key不在页面回显、不写入源码或浏览器localStorage，按当前浏览器加密保存在HttpOnly Cookie中，最长保留一年。不跨设备同步；请只向信任的网站提供Key。网站请求限制不等于你的账单金额上限。</p>
          <label className="local-ai-consent"><input disabled={busy} required type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>我了解Key处理方式，已检查自己的服务商额度与收费设置；调用费用由我自己的账号承担。</label>
        </>:<>
          <p className="local-ai-note">连接的是你正在使用的设备，不是网站服务器。请先安装Ollama并下载模型；手机需要本机有可用服务，否则请选择API。浏览器可能要求“本地网络访问”授权，Ollama需允许当前网站来源。</p>
          <details><summary>本地连接需要哪些设置？</summary><p className="local-ai-note">在运行Ollama的电脑上，将OLLAMA_ORIGINS设置为当前网站的完整来源（如 https://gymgogo-growth-lab.pages.dev，不带路径），重启Ollama。不要设置为*，无需把Ollama端口开放到公网。不同浏览器可能仍限制HTTPS网页访问本机HTTP；失败时请使用支持的Chrome/Edge或选择API。</p></details>
          <button type="button" className="help-button" disabled={busy} onClick={()=>void probe()}>检查本地连接</button>
        </>}
        <p className="local-ai-note">保存不发起模型请求，也不能证明Key、余额或模型可用。设置适用于普通三关AI知识挑战；怪兽彩蛋复活仍保留原本地模型规则。</p>
        <button className="primary-button" disabled={busy||mode==='cloud'&&!cloudReady} type="submit">{busy?'处理中…':'保存并使用'}</button>
        {(choice||savedCloud)&&<button disabled={busy} type="button" className="help-button" onClick={()=>void clear()}>清除个人配置，恢复网站默认</button>}
        {notice&&<p role="status">{notice}</p>}
      </form>
    </section></div>}
  </section>
}
