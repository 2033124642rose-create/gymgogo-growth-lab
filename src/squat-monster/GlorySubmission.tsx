import {useEffect,useRef,useState} from 'react'
import GloryDialog from './GloryDialog'
import RunnerCharacter from './RunnerCharacter'
import {gloryThumbnail,saveGlory,validGloryName,type GloryDraft} from './gloryStore'

export default function GlorySubmission({draft,onClose,onSaved,storage}:{draft:GloryDraft;onClose:()=>void;onSaved:()=>void;storage?:Storage}) {
  const [name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const pending=useRef(false),cancelled=useRef(false)
  useEffect(()=>{cancelled.current=false;return()=>{cancelled.current=true}},[])
  const close=()=>{cancelled.current=true;onClose()}
  async function submit(e:React.FormEvent) {
    e.preventDefault()
    if(pending.current)return
    if(!validGloryName(name)){setError('请输入 1–12 字的趣味昵称，不使用真实姓名；不能包含控制字符或尖括号。');return}
    pending.current=true;setBusy(true);setError('')
    try{
      const avatars=await Promise.all(draft.avatars.map(async a=>({id:a.id,...(a.id==='self'&&a.image?{image:await gloryThumbnail(a.image)}:{})})))
      if(cancelled.current)return
      saveGlory({...draft,avatars,name:name.trim(),createdAt:Date.now()},storage)
      onSaved()
    }catch(e){if(!cancelled.current)setError(e instanceof Error?e.message:'成绩未保存，请重试。')}
    finally{pending.current=false;if(!cancelled.current)setBusy(false)}
  }
  return <GloryDialog title="这次冒险，值得留下名字！" onClose={close}>
    <div className="glory-submit-hero"><div className="glory-avatars">{draft.avatars.map((a,i)=><RunnerCharacter key={i} id={a.id} image={a.image}/>)}</div><p>本局获得 <strong>{draft.score}</strong> 分</p></div>
    <form onSubmit={submit}><label htmlFor="glory-name">{draft.mode==='duo'?'搭档队名':'趣味昵称'}</label><input id="glory-name" autoComplete="off" maxLength={24} placeholder={draft.mode==='duo'?'例如：蹲不下去组合':'请输入你的江湖名号'} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/>
      <p>成绩和头像仅保存在当前浏览器，删除该记录时一并清除。照片不会上传；清除浏览器数据后榜单也会消失。</p>
      {error&&<p role="alert">{error}</p>}
      <div className="glory-submit-actions"><button className="primary-button" disabled={busy} type="submit">{busy?'正在保存…':'登上荣耀墙'}</button><button type="button" onClick={close}>这次先不留名</button></div>
    </form>
  </GloryDialog>
}
