import { EXERCISES } from '../exercise/config'
import type { ExerciseType } from '../exercise/types'
import { Monster } from '../game/ForestScene'

const diagrams: Record<ExerciseType, readonly string[]> = {
  squat: ['24,16 24,30 18,45 M24,30 30,45 M16,25 24,19 32,25','24,19 20,31 31,33 27,45 M24,20 34,27 40,26','24,16 24,30 18,45 M24,30 30,45 M16,25 24,19 32,25'],
  'jumping-jack': ['24,16 24,30 21,45 M24,30 27,45 M17,33 24,19 31,33','24,16 24,30 11,45 M24,30 37,45 M9,8 24,19 39,8','24,16 24,30 21,45 M24,30 27,45 M17,33 24,19 31,33'],
  'rope-free-jump': ['24,16 24,30 19,45 M24,30 29,45 M16,28 24,19 32,28','24,11 24,25 19,39 M24,25 29,39 M16,23 24,14 32,23','24,16 24,30 19,45 M24,30 29,45 M16,28 24,19 32,28'],
}

function Pose({ exercise, step }: { exercise: ExerciseType; step: number }) {
  return <svg viewBox="0 0 48 50" aria-hidden="true" focusable="false">
    <path d="M7 47H41" stroke="currentColor" opacity=".3"/>
    <circle cx="24" cy={exercise==='squat'&&step===1?13:exercise==='rope-free-jump'&&step===1?6:10} r="4" fill="currentColor"/>
    <path d={'M'+diagrams[exercise][step]} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>
}

export default function ExerciseSetup({ selected, taught, choose, finish, chooseMonster }: {
  selected: ExerciseType | null
  taught: boolean
  choose: (value: ExerciseType) => void
  finish: () => void
  chooseMonster?: () => void
}) {
  return <section className="exercise-setup" aria-label="选择运动并学习动作">
    <div className={chooseMonster?'exercise-options exercise-options-with-monster':'exercise-options'} role="group" aria-label="选择运动">
      {(Object.keys(EXERCISES) as ExerciseType[]).map(key=><button type="button" key={key} aria-pressed={selected===key} onClick={()=>choose(key)}>
        <Pose exercise={key} step={1}/><strong>{EXERCISES[key].name}挑战</strong>
        <span>{EXERCISES[key].hint}</span>{key==='rope-free-jump'&&<small>实验识别</small>}
      </button>)}
      {chooseMonster&&<button type="button" className="monster-recommended" onClick={chooseMonster}>
        <span className="monster-recommend-label">★ 推荐体验 · 彩蛋游戏</span>
        <span className="squat-monster-card-art"><Monster hit={false} defeated={false} damageCount={0} label="GymGoGo 小怪兽"/></span>
        <strong>怪兽躲障碍</strong><span className="squat-monster-name">Squat Monster</span><small className="squat-monster-badge">单人 · 上半身控制</small>
        <span>移动上半身，控制 GymGoGo 小怪兽上下躲避障碍，挑战最高分。</span>
      </button>}
    </div>
    {selected&&<section className="exercise-guide" aria-label={EXERCISES[selected].name+'动作教学'}>
      <h2>{EXERCISES[selected].name}动作教学</h2>
      <ol>{EXERCISES[selected].steps.map((step,i)=><li key={i}><Pose exercise={selected} step={i}/><span>{step}</span></li>)}</ol>
      {selected==='rope-free-jump'&&<p>无需跳绳。请把双脚和脚尖完整留在画面中。</p>}
      {!taught&&<button type="button" className="primary-button" onClick={finish}>完成教学</button>}
    </section>}
  </section>
}

export function ExerciseMotionArt({exercise}:{exercise:ExerciseType}) {
  return <div className="exercise-motion-art" role="img" aria-label={EXERCISES[exercise].steps.join(' → ')}>
    {EXERCISES[exercise].steps.map((step,index)=><div key={step}><Pose exercise={exercise} step={index}/><span>{step}</span></div>)}
  </div>
}
