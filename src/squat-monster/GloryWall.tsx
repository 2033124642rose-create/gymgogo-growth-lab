import {useEffect,useState} from 'react'
import RunnerCharacter from './RunnerCharacter'
import GloryDialog from './GloryDialog'
import {GLORY_KEY,readGlory,deleteGlory,clearGlory,rankedGlory,type GloryEntry,type GloryMode} from './gloryStore'

export default function GloryWall({initialMode,onClose,storage}:{initialMode:GloryMode;onClose:()=>void;storage?:Storage}) {
  const [mode,setMode]=useState(initialMode),[entries,setEntries]=useState<GloryEntry[]>([]),[error,setError]=useState('')
  const [confirmation,setConfirmation]=useState<{id?:string;name?:string}|null>(null)
  const [storageInfo,setStorageInfo]=useState(false)
  function refresh(){try{setEntries(readGlory(storage));setError('')}catch(e){setError(e instanceof Error?e.message:'本机存储不可用。')}}
  useEffect(()=>{refresh();const sync=(e:StorageEvent)=>{if(e.key===GLORY_KEY||e.key===null)refresh()};window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync)},[])
  function remove(){try{if(confirmation?.id)deleteGlory(confirmation.id,storage);else clearGlory(storage);setConfirmation(null);refresh()}catch{setError('删除未能完成，请检查浏览器存储后重试。')}}
  const ranked=rankedGlory(entries,mode)
  return <GloryDialog title="怪兽荣耀墙" onClose={onClose}>
    <div className="glory-wall-content">
    <div className="glory-hero"><span className="glory-hero-cup" aria-hidden="true">🏆</span><div><span className="glory-kicker">MONSTER HALL OF FAME</span><h3>每一次躲闪，都值得闪耀</h3><p>带上你的怪兽伙伴，把高分留在这里。</p></div><span className="glory-hero-stars" aria-hidden="true">✦<br/>✧</span></div>
    <div className="glory-tabs" role="group" aria-label="荣耀墙榜单"><button aria-pressed={mode==='solo'} onClick={()=>setMode('solo')}>独行勇者榜</button><button aria-pressed={mode==='duo'} onClick={()=>setMode('duo')}>默契搭档榜</button></div>
    {!error&&<div className="glory-board-meta"><span>{mode==='solo'?'一个人的闪亮冒险':'两个人的默契传奇'}</span><span>{ranked.length} 条战绩 · 最高 <strong>{ranked[0]?.entry.score??'—'}</strong> 分</span></div>}
    {error&&<p role="alert">{error}</p>}
    {!error&&ranked.length===0&&<div className="glory-empty-adventure"><div className="glory-empty-cast" aria-hidden="true"><RunnerCharacter id="ghost"/><RunnerCharacter id="slime"/><RunnerCharacter id="dragon"/><span>✦</span></div><h3>{mode==='solo'?'头号勇者，虚位以待！':'最佳搭档，就等你们！'}</h3><p>伙伴们已经就位，第一份高分由你创造。</p><button onClick={onClose}>去挑战，留下名字 →</button></div>}
    <ol className="glory-list" aria-label={mode==='solo'?'独行勇者成绩':'默契搭档成绩'}>{ranked.map(({entry,rank})=><li key={entry.id} data-rank={rank}>
      <span className="glory-rank">{rank<=3?['🥇','🥈','🥉'][rank-1]:'#'+rank}</span>
      <div className="glory-avatars">{entry.avatars.map((a,i)=><RunnerCharacter key={i} id={a.id} image={a.image}/>)}</div>
      <div className="glory-person"><strong>{entry.name}</strong><small>{new Date(entry.createdAt).toLocaleDateString('zh-CN')}</small></div>
      <strong className="glory-score">{entry.score}<small>分</small></strong><button aria-label={'删除 '+entry.name+' 的成绩'} onClick={()=>setConfirmation({id:entry.id,name:entry.name})}>删除</button>
    </li>)}</ol>
    {confirmation&&<div className="glory-confirm" role="alert"><p>{confirmation.id?`删除「${confirmation.name}」的成绩及该记录保存的头像？`:'清空两个榜单的全部成绩和头像？此操作无法撤销。'}</p><button onClick={remove}>确认删除</button><button onClick={()=>setConfirmation(null)}>取消删除</button></div>}
    <div className="glory-footer"><span>同分并列 · 本机最多 100 条</span><button className="glory-info-toggle" aria-expanded={storageInfo} onClick={()=>setStorageInfo(v=>!v)}>本机保存说明 {storageInfo?'−':'＋'}</button><button className="glory-clear" disabled={!error&&!entries.length} onClick={()=>setConfirmation({})}>清空本机荣耀墙</button></div>
    {storageInfo&&<p className="glory-storage-note">成绩与头像仅保存在当前浏览器，刷新、关掉页面后仍保留，不会每日清零。手动删除或清除本站浏览器数据才会移除；无痕模式关闭后可能丢失，换设备不会同步。</p>}
    </div>
  </GloryDialog>
}
