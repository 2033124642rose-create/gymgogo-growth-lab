import {useState} from 'react'
import RunnerCharacter,{CHARACTERS,type CharacterId} from './RunnerCharacter'
import type {PhotoResult} from './cartoonAvatar'

export default function CharacterPicker({selected,image,onSelect,onImage,capture,playerName}:{selected:CharacterId;image:string|null;onSelect:(id:CharacterId)=>void;onImage:(image:string|null)=>void;capture:()=>PhotoResult;playerName?:string}) {
  const [draft,setDraft]=useState<string|null>(null),[notice,setNotice]=useState('')
  function photograph(){const result=capture();if(result.image){setDraft(result.image);setNotice('头像已制作，喜欢的话点击使用；也可以重拍。')}else setNotice(result.error!)}
  return <section className="monster-character-picker" aria-label={playerName?playerName+'选择出战角色':'选择出战角色'}>
    <h2>{playerName?playerName+' · ':''}选择你的出战角色</h2>
    <div className="monster-character-options">{CHARACTERS.map(c=><button type="button" key={c.id} aria-pressed={selected===c.id} onClick={()=>{onSelect(c.id);setNotice('')}}>
      <RunnerCharacter id={c.id} image={image}/><strong>{c.name}</strong><small>{c.id==='self'?'拍照制作专属头像':'已驯服 · 一起出战'}</small>
    </button>)}</div>
    {selected==='self'&&<div className="monster-photo-tools">
      <p>先开启摄像头，面向镜头拍一张。使用本地卡通滤镜和伙伴身体，照片不上传。只有主动登上荣耀墙时才保存小头像，其他照片离开此玩法即清除。</p>
      <button type="button" onClick={photograph}>{draft||image?'重拍头像':'拍一张，制作卡通头像'}</button>
      {draft&&<div className="monster-photo-preview"><RunnerCharacter id="self" image={draft}/><button type="button" onClick={()=>{onImage(draft);setDraft(null);setNotice('已使用你的卡通头像，可以开始游戏啦！')}}>使用这个角色</button></div>}
      {image&&<button type="button" onClick={()=>{onImage(null);setDraft(null);setNotice('照片已清除，当前使用默认卡通角色。')}}>清除我的照片</button>}
      <p role="status">{notice||(!image?'未拍照时可以先用默认卡通角色体验。':'已使用你的卡通头像。')}</p>
    </div>}
  </section>
}
