import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import GlorySubmission from '../src/squat-monster/GlorySubmission'
import GloryWall from '../src/squat-monster/GloryWall'
import type {GloryDraft} from '../src/squat-monster/gloryStore'
import '../src/style.css'
import '../src/squat-monster/squat-monster.css'

// Development-only UI harness. Fixture scores stay in memory and never reach the user's boards.
const values=new Map<string,string>()
const memory:Storage={get length(){return values.size},clear:()=>values.clear(),key:i=>[...values.keys()][i]??null,getItem:k=>values.get(k)??null,setItem:(k,v)=>{values.set(k,v)},removeItem:k=>{values.delete(k)}}
function Preview(){
  const [draft,setDraft]=useState<GloryDraft|null>(null),[wall,setWall]=useState(false)
  return <main style={{maxWidth:900,margin:'40px auto',padding:20,color:'#e5efc9'}}><h1>荣耀墙界面验收</h1><p>以下均为样例成绩，仅保存在本页内存中，不写入真实荣耀墙。</p>
    <button onClick={()=>setDraft({id:'sample-solo',mode:'solo',score:24,avatars:[{id:'ghost'}]})}>演示单人结算</button>
    <button onClick={()=>setDraft({id:'sample-duo',mode:'duo',score:42,avatars:[{id:'slime'},{id:'dragon'}]})}>演示双人结算</button>
    <button onClick={()=>setWall(true)}>查看样例荣耀墙</button>
    {draft&&<GlorySubmission storage={memory} draft={draft} onClose={()=>setDraft(null)} onSaved={()=>{setDraft(null);setWall(true)}}/>}
    {wall&&<GloryWall storage={memory} initialMode="solo" onClose={()=>setWall(false)}/>}
  </main>
}
createRoot(document.getElementById('root')!).render(<Preview/> )
