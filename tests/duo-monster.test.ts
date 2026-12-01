import {expect,it} from 'vitest'
import {DuoTracker} from '../src/squat-monster/DuoTracker'
import {MonsterWorld,MONSTER_WORLD} from '../src/squat-monster/MonsterWorld'
import {poseFrame} from './squat-fixtures'
function person(x:number,drop=0){const p=poseFrame(0,158,158,drop);p.landmarks=p.landmarks.map(a=>({...a,x:a.x+x-.5}));return p}
it('binds mirrored left/right roles independently of model output order or vertical movement',()=>{
  const tracker=new DuoTracker(),left=person(.75),right=person(.25)
  expect(tracker.select([left,right],100)).toEqual([left,right])
  expect(tracker.select([right,left],200)).toEqual([left,right])
  const moved=person(.75,.15)
  expect(tracker.select([right,moved],300)).toEqual([moved,right])
  expect(tracker.select([right],400)).toEqual([null,right])
  expect(tracker.select([right,left],500)).toEqual([left,right])
  expect(tracker.select([right,left],500)).toEqual([null,null])
})
it('does not duplicate one pose, accept a third person or guess through ambiguous lanes',()=>{
  const tracker=new DuoTracker(),left=person(.75),right=person(.25)
  expect(tracker.select([left],100)).toEqual([left,null])
  expect(tracker.select([left,right,person(.5)],200)).toEqual([null,null])
  expect(tracker.select([person(.7),left],300)).toEqual([null,null])
  const nearCenter=person(.51)
  expect(tracker.select([nearCenter,right],400)).toEqual([nearCenter,right])
  const weak=person(.75);weak.landmarks[11].visibility=.1
  expect(tracker.select([weak,right],500)).toEqual([null,right])
})
it('allows lower-confidence shoulders, distance changes and a single shoulder with a visible face',()=>{
  const tracker=new DuoTracker(),left=person(.75),right=person(.25)
  expect(tracker.select([left,right],100)).toEqual([left,right])
  const far=person(.65)
  far.landmarks[11].x=.625;far.landmarks[12].x=.675
  far.landmarks[11].visibility=.36;far.landmarks[12].visibility=.36
  expect(tracker.select([far,right],200)).toEqual([far,right])
  far.landmarks[11].visibility=.1;far.landmarks[0]={x:.65,y:.1,visibility:.6}
  expect(tracker.select([far,right],300)).toEqual([far,right])
  expect(tracker.select([person(.52),person(.48)],400)).toEqual([null,null])
})
it.each([0,1])('ends the shared round if player %s alone hits an obstacle',collider=>{
  const world=new MonsterWorld(()=>.5),safe=(190-MONSTER_WORLD.top)/370
  world.reset(safe,safe)
  const depths=[safe,safe];depths[collider]=1
  for(let i=0;i<50;i++)world.step(.1,depths[0],depths[1])
  expect(world.snapshot()).toMatchObject({over:true,hitPlayer:collider,score:0})
  const revived=world.revive()
  expect(revived.ys).toEqual([270,270])
  for(let i=0;i<30;i++)world.step(.1,0,1)
  expect(world.snapshot().over).toBe(false)
})
it('controls two independent positions while scoring a team obstacle only once',()=>{
  const world=new MonsterWorld(()=>.5),safe=(190-85)/370
  world.reset(safe,safe)
  world.step(.1,.1,.4)
  expect(world.snapshot().ys[0]).toBeLessThan(world.snapshot().ys[1])
  world.reset(safe,safe)
  for(let i=0;i<34;i++)world.step(.1,safe,safe)
  expect(world.snapshot()).toMatchObject({over:false,score:1})
})
