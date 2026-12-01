import {describe,expect,it} from 'vitest'
import {SquatControl} from '../src/squat-monster/SquatControl'
import {MonsterWorld,MONSTER_WORLD} from '../src/squat-monster/MonsterWorld'
import {poseFrame} from './squat-fixtures'

describe('upper-body continuous control without a calibration workflow',()=>{
  it('uses the same relaxed criteria as duo tracking while preserving strict single-player control',()=>{
    const relaxed=new SquatControl(true),strict=new SquatControl()
    const frame=poseFrame(100)
    frame.landmarks[11].visibility=.35;frame.landmarks[12].visibility=.35
    expect(relaxed.update(frame)?.depth).toBe(.5)
    expect(strict.update(frame)).toBeNull()
    const partial=poseFrame(200,158,158,.04)
    partial.landmarks[11].visibility=.1;partial.landmarks[0]={x:.5,y:.1,visibility:.6}
    expect(relaxed.update(partial)?.depth).toBeGreaterThan(.5)
    expect(strict.update(partial)).toBeNull()
  })
  it('uses only shoulders and follows upward and downward movement immediately',()=>{
    const control=new SquatControl()
    const upper=(time:number,drop:number)=>{
      const frame=poseFrame(time,158,158,drop)
      frame.landmarks=frame.landmarks.slice(0,13)
      return frame
    }
    expect(control.update(upper(100,0))?.depth).toBe(.5)
    expect(control.update(upper(200,-.05))!.depth).toBeLessThan(.5)
    expect(control.update(upper(300,.05))!.depth).toBeGreaterThan(.5)
    control.center()
    expect(control.update(upper(400,.05))?.depth).toBe(.5)
  })
  it('rejects missing shoulders and stale observations',()=>{
    const control=new SquatControl()
    control.update(poseFrame(100))
    expect(control.update(poseFrame(100))).toBeNull()
    expect(control.update({...poseFrame(200),landmarks:[]})).toBeNull()
    const weak=poseFrame(300);weak.landmarks[11].visibility=.1
    expect(control.update(weak)).toBeNull()
  })
  it('bounds the motion range and resets the center without extra steps',()=>{
    const control=new SquatControl()
    control.update(poseFrame(100))
    expect(control.update(poseFrame(200,175,175,.4))?.depth).toBe(1)
    control.center()
    expect(control.update(poseFrame(300,175,175,.4))?.depth).toBe(.5)
  })
})
describe('independent obstacle world',()=>{
  it('moves down for deeper squats and up when standing',()=>{
    const world=new MonsterWorld(()=>.5)
    const start=world.snapshot().y
    const down=world.step(.1,1).y
    const middle=world.step(.1,.5).y
    expect(down).toBeGreaterThan(start)
    expect(middle).toBeGreaterThan(MONSTER_WORLD.top)
    expect(world.step(.1,0).y).toBeLessThan(middle)
  })
  it('scores each passed obstacle once, detects collision and resets cleanly',()=>{
    const world=new MonsterWorld(()=>.5)
    const safeDepth=(190-MONSTER_WORLD.top)/(MONSTER_WORLD.bottom-MONSTER_WORLD.top)
    world.reset(safeDepth)
    expect(world.snapshot().obstacles[0].x).toBeLessThan(MONSTER_WORLD.width)
    for(let frame=0;frame<34;frame++)world.step(.1,safeDepth)
    expect(world.snapshot()).toMatchObject({score:1,over:false})
    world.step(.1,safeDepth)
    expect(world.snapshot().score).toBe(1)
    world.reset(1)
    for(let frame=0;frame<70;frame++)world.step(.1,1)
    expect(world.snapshot()).toMatchObject({score:0,over:true})
    const ended=world.snapshot()
    expect(world.step(.1,0)).toEqual(ended)
    expect(world.reset(0)).toMatchObject({score:0,over:false,y:MONSTER_WORLD.top})
  })
  it('rejects invalid timing and does not expose mutable obstacle state',()=>{
    const world=new MonsterWorld(()=>.5),original=world.snapshot()
    expect(world.step(NaN,1)).toEqual(original)
    expect(world.step(-1,1)).toEqual(original)
    original.obstacles[0].x=0
    expect(world.snapshot().obstacles[0].x).toBeGreaterThan(0)
  })
  it('revives with earned score and difficulty intact and clears the collision site',()=>{
    const world=new MonsterWorld(()=>.5)
    for(let i=0;i<34;i++)world.step(.1,(190-85)/370)
    for(let i=0;i<30;i++)world.step(.1,0)
    const ended=world.snapshot()
    expect(ended.over).toBe(true)
    expect(ended.score).toBe(1)
    const revived=world.revive()
    expect(revived).toMatchObject({over:false,score:1,intensity:ended.intensity,y:270})
    expect(revived.obstacles.every(o=>!o.passed&&o.x>MONSTER_WORLD.width)).toBe(true)
    for(let i=0;i<30;i++)world.step(.1,1)
    expect(world.snapshot()).toMatchObject({over:false,score:1})
  })
  it('requires movement and cycles between harder and easier sections',()=>{
    for(const depth of [0,.25,.5,.75,1]) {
      const still=new MonsterWorld(()=>.5)
      still.reset(depth)
      for(let i=0;i<150;i++)still.step(.1,depth)
      expect(still.snapshot().over).toBe(true)
    }
    const moving=new MonsterWorld(()=>.5)
    const intensities:number[]=[],gaps=new Set<number>()
    for(let i=0;i<800;i++) {
      const obstacle=moving.snapshot().obstacles.find(o=>!o.passed)!
      const view=moving.step(.1,(obstacle.center-MONSTER_WORLD.top)/(MONSTER_WORLD.bottom-MONSTER_WORLD.top))
      intensities.push(view.intensity)
      view.obstacles.forEach(o=>gaps.add(Math.round(o.gap)))
      expect(view.over).toBe(false)
    }
    expect(moving.snapshot().score).toBeGreaterThan(20)
    expect(Math.max(...intensities)).toBeGreaterThan(.99)
    expect(intensities[380]).toBeLessThan(.01)
    expect(gaps.size).toBeGreaterThan(10)
  })
})
