import {useId} from 'react'
import PartyMonster from '../party/PartyMonster'
import {PARTY_LEVELS} from '../party/levels'
export type CharacterId='slime'|'ghost'|'dragon'|'self'
export const CHARACTERS=[{id:'slime',name:'史莱姆伙伴'},{id:'ghost',name:'幽灵伙伴'},{id:'dragon',name:'巨龙伙伴'},{id:'self',name:'卡通版自己'}] as const

export default function RunnerCharacter({id,image,crashed=false}:{id:CharacterId;image?:string|null;crashed?:boolean}) {
  const clip=useId()
  if(id!=='self')return <PartyMonster level={PARTY_LEVELS.find(l=>l.visual===id)!} hit={crashed} defeated={crashed} count={0} total={1}/>
  return <svg className="monster personal-monster" viewBox="0 0 440 370" role="img" aria-label="我的卡通角色">
    <defs><clipPath id={clip}><ellipse cx="220" cy="135" rx="129" ry="116"/></clipPath></defs>
    <ellipse cx="220" cy="332" rx="110" ry="16" fill="#142e35" opacity=".3"/>
    <path d="M139 243Q95 206 82 249l48 33m171-39q44-37 57 6l-48 33" fill="#ac91ec" stroke="#64518c" strokeWidth="7"/>
    <path d="M149 207q71-35 142 0l28 99q-99 46-198 0Z" fill="#a991e5" stroke="#64518c" strokeWidth="7"/>
    <ellipse cx="220" cy="275" rx="48" ry="31" fill="#f6dda8"/>
    <path d="m220 250 8 15 18 3-13 13 3 18-16-8-16 8 3-18-13-13 18-3Z" fill="#fff4c3"/>
    <path d="m108 76-24-33 46 13m182 0 35-23-15 47" fill="#e1bcff" stroke="#64518c" strokeWidth="7"/>
    <ellipse cx="220" cy="135" rx="137" ry="124" fill="#ffeab7" stroke="#64518c" strokeWidth="7"/>
    {image?<image href={image} x="91" y="19" width="258" height="232" preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`}/>:<g fill="#7560a1"><ellipse cx="175" cy="118" rx="17" ry="24"/><path d="m250 112 25 14-25 12" fill="none" stroke="#7560a1" strokeWidth="10" strokeLinecap="round"/><path d="M176 160q44 52 88 0" fill="#7560a1"/><path d="M215 185q25-6 21 23-26 4-21-23" fill="#ed8ca4"/></g>}
    <g fill="#fa8baf" opacity=".65"><ellipse cx="125" cy="167" rx="24" ry="13"/><ellipse cx="315" cy="167" rx="24" ry="13"/></g>
    <g stroke="#ffeab7" strokeWidth="5" strokeLinecap="round"><path d="m98 151 15 10m-13 1 15 10m192-21 15 10m-13 1 15 10"/></g>
    <text x="342" y="100" fill="#ffdc75" fontSize="38" transform="rotate(15 342 100)">✦</text>
    <path d="m151 316-14 16m152-16 14 16" stroke="#ffeab7" strokeWidth="16" strokeLinecap="round"/>
    {crashed&&<text x="305" y="80" fontSize="46">✦</text>}
  </svg>
}
