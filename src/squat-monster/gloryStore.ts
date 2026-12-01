import type {CharacterId} from './RunnerCharacter'

export const GLORY_KEY='gymgogo.monster-glory.v1'
export type GloryMode='solo'|'duo'
export interface GloryAvatar {id:CharacterId;image?:string}
export interface GloryEntry {id:string;mode:GloryMode;name:string;score:number;createdAt:number;avatars:GloryAvatar[]}
export type GloryDraft=Omit<GloryEntry,'name'|'createdAt'>
const ids=['slime','ghost','dragon','self']
export function validGloryName(name:string) {return name.trim().length>0&&Array.from(name.trim()).length<=12&&!/[\u0000-\u001f\u007f<>]/.test(name)}
function validAvatar(v:GloryAvatar) {
  return v&&ids.includes(v.id)&&(v.image===undefined||(v.id==='self'&&v.image.length<=80000&&/^data:image\/(png|webp);base64,[A-Za-z0-9+/]+=*$/.test(v.image)))
}
function validEntry(v:GloryEntry) {
  return v&&typeof v.id==='string'&&v.id.length>0&&v.id.length<=100&&['solo','duo'].includes(v.mode)&&
    typeof v.name==='string'&&validGloryName(v.name)&&Number.isSafeInteger(v.score)&&v.score>=0&&v.score<=1000000&&
    Number.isSafeInteger(v.createdAt)&&v.createdAt>0&&Array.isArray(v.avatars)&&v.avatars.length===(v.mode==='duo'?2:1)&&v.avatars.every(validAvatar)
}
export function readGlory(storage:Storage=localStorage):GloryEntry[] {
  const raw=storage.getItem(GLORY_KEY)
  if(!raw)return []
  try {
    if(raw.length>2200000)throw Error()
    const value=JSON.parse(raw)
    if(value.version!==1||!Array.isArray(value.entries)||value.entries.length>100||!value.entries.every(validEntry)||new Set(value.entries.map((v:GloryEntry)=>v.id)).size!==value.entries.length)throw Error()
    return value.entries
  }catch{throw Error('本机荣耀墙记录无法读取，请先检查浏览器存储；原记录未被覆盖。')}
}
function write(entries:GloryEntry[],storage:Storage) {
  const raw=JSON.stringify({version:1,entries})
  if(entries.length>100||raw.length>2200000)throw Error('荣耀墙空间已满，请先删除部分记录再保存。')
  try{storage.setItem(GLORY_KEY,raw)}catch{throw Error('浏览器未能保存成绩，可能存储空间不足或存储被禁用；请删除部分记录后重试。')}
}
export function saveGlory(entry:GloryEntry,storage:Storage=localStorage) {
  if(!validEntry(entry))throw Error('昵称或成绩信息不完整，尚未保存。')
  const entries=readGlory(storage)
  if(entries.some(v=>v.id===entry.id))return false
  write([...entries,entry],storage);return true
}
export function deleteGlory(id:string,storage:Storage=localStorage) {write(readGlory(storage).filter(v=>v.id!==id),storage)}
export function clearGlory(storage:Storage=localStorage) {storage.removeItem(GLORY_KEY)}
export function rankedGlory(entries:GloryEntry[],mode:GloryMode) {
  const sorted=entries.filter(v=>v.mode===mode).sort((a,b)=>b.score-a.score||b.createdAt-a.createdAt||a.id.localeCompare(b.id))
  return sorted.map((entry,i)=>({entry,rank:i>0&&entry.score===sorted[i-1].score?sorted.findIndex(v=>v.score===entry.score)+1:i+1}))
}

// Save a small copy only after explicit submission; the original camera photo stays in memory.
export async function gloryThumbnail(image:string):Promise<string> {
  if(!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(image))throw Error('头像格式异常，请重新拍照后再保存。')
  const picture=new Image()
  await new Promise<void>((resolve,reject)=>{
    picture.onload=()=>resolve();picture.onerror=()=>reject(Error('头像处理失败，成绩未保存。'));picture.src=image
  })
  const canvas=document.createElement('canvas');canvas.width=96;canvas.height=96
  const ctx=canvas.getContext('2d')
  if(!ctx)throw Error('无法保存头像，请检查浏览器支持后重试。')
  ctx.drawImage(picture,0,0,96,96)
  const result=canvas.toDataURL('image/webp',.85)
  if(result.length>80000)throw Error('头像文件较大，成绩未保存，请重拍后重试。')
  return result
}
