import { expect, it } from 'vitest'
import { PlayerTracker, TRACKER_RULES } from '../src/camera/PlayerTracker'
import { poseFrame } from './squat-fixtures'
function person(x=.5) {
  const frame=poseFrame(0)
  for(const p of frame.landmarks)p.x+=x-.5
  return {landmarks:frame.landmarks,worldLandmarks:frame.worldLandmarks}
}
it('locks the centered player and ignores detection-order swaps and passersby',()=>{
  const tracker=new PlayerTracker(), player=person(), passer=person(.85)
  expect(tracker.select([player],0).pose).toBeNull()
  expect(tracker.select([player],650).pose).toBe(player)
  expect(tracker.select([passer,player],750).pose).toBe(player)
  expect(tracker.select([person(.51),passer],850).pose?.landmarks[11].x).toBeCloseTo(.43)
})
it('blocks overlapping people and never switches to a distant passer',()=>{
  const tracker=new PlayerTracker(), player=person()
  tracker.select([player],0);tracker.select([player],650)
  expect(tracker.select([person(.51),person(.52)],750).pose).toBeNull()
  expect(tracker.select([person(.9)],850).pose).toBeNull()
  expect(tracker.select([player],950).pose).toBeNull()
  tracker.reset();tracker.select([player],1000)
  expect(tracker.select([player],1700).pose).toBe(player)
})
it('waits for confirmation after loss exceeds the short recovery window',()=>{
  const tracker=new PlayerTracker(), player=person()
  tracker.select([player],0);tracker.select([player],650)
  expect(tracker.select([],800).pose).toBeNull()
  expect(tracker.select([player],650+TRACKER_RULES.lossToleranceMs+1).pose).toBeNull()
  expect(tracker.select([player],3300).pose).toBeNull()
  tracker.reset()
  tracker.select([player],3500)
  expect(tracker.select([player],4200).pose).toBe(player)
})

it('automatically relocks a stable single entrant after a long absence',()=>{
  const tracker=new PlayerTracker(),player=person()
  tracker.select([player],0);tracker.select([player],650)
  expect(tracker.select([],5000).pose).toBeNull()
  for(let time=5100;time<5900;time+=100)expect(tracker.select([player],time).pose).toBeNull()
  expect(tracker.select([player],5900).pose).toBe(player)
  expect(tracker.select([player],6000).pose).toBe(player)
})

it('restarts automatic relocking when another person or a frame gap interrupts confirmation',()=>{
  const tracker=new PlayerTracker(),player=person()
  tracker.select([player],0);tracker.select([player],650)
  tracker.select([player],5000)
  expect(tracker.select([player,person(.8)],5200).pose).toBeNull()
  tracker.select([player],5300)
  expect(tracker.select([player],6000).pose).toBeNull()
  for(let time=6100;time<6800;time+=100)expect(tracker.select([player],time).pose).toBeNull()
  expect(tracker.select([player],6800).pose).toBe(player)
})

it('keeps the original body-size guard during automatic relocking',()=>{
  const tracker=new PlayerTracker(),player=person(),stranger=person()
  tracker.select([player],0);tracker.select([player],650)
  for(const p of stranger.landmarks){p.x=.5+(p.x-.5)*.55;p.y=.4+(p.y-.4)*.55}
  for(let time=5000;time<=6500;time+=100)expect(tracker.select([stranger],time).pose).toBeNull()
})

it('automatically confirms the original player after a two-second loss without stale poses',()=>{
  const tracker=new PlayerTracker(),player=person()
  tracker.select([player],0);tracker.select([player],650)
  expect(tracker.select([],750).pose).toBeNull()
  expect(tracker.select([person(.51)],2650).pose).toBeNull()
  expect(tracker.select([person(.51)],2750).pose).toBeNull()
  const observed=person(.51)
  expect(tracker.select([observed],2850).pose).toBe(observed)
})

it('requires consecutive observations and rejects old timestamps during recovery',()=>{
  const tracker=new PlayerTracker(),player=person()
  tracker.select([player],0);tracker.select([player],650)
  tracker.select([player],1200)
  expect(tracker.select([player],1100).pose).toBeNull()
  expect(tracker.select([],1300).pose).toBeNull()
  expect(tracker.select([player],1400).pose).toBeNull()
  expect(tracker.select([player],1500).pose).toBeNull()
  expect(tracker.select([player],1600).pose).toBe(player)
})

it('revalidates after long intentional standby without resetting the player or accepting a passer',()=>{
  const tracker=new PlayerTracker(),player=person()
  tracker.select([player],0);tracker.select([player],650)
  tracker.resume(30000)
  expect(tracker.select([person(.9)],30100).pose).toBeNull()
  expect(tracker.select([player],30200).pose).toBeNull()
  expect(tracker.select([player],30300).pose).toBeNull()
  expect(tracker.select([player],30400).pose).toBe(player)
})

it('does not let standby override an ambiguous identity',()=>{
  const tracker=new PlayerTracker()
  tracker.select([person()],0);tracker.select([person()],650)
  tracker.select([person(.50),person(.51)],750)
  tracker.resume(30000)
  for(const time of [30100,30200,30300])expect(tracker.select([person()],time).pose).toBeNull()
})
it('waits for a single centered entrant before establishing a lock',()=>{
  const tracker=new PlayerTracker()
  expect(tracker.select([person(.45),person(.55)],100).pose).toBeNull()
  expect(tracker.select([person(.9)],800).pose).toBeNull()
  const player=person()
  tracker.select([player],900)
  expect(tracker.select([player],1550).pose).toBe(player)
})

it('does not silently recover onto the remaining person after an ambiguous crossing',()=>{
  const tracker=new PlayerTracker()
  tracker.select([person()],0);tracker.select([person()],650)
  expect(tracker.select([person(.50),person(.61)],750).pose).toBeNull()
  expect(tracker.select([person(.50)],850).pose).toBeNull()
})
it('rejects a same-position background person with a different initial body size',()=>{
  const tracker=new PlayerTracker()
  tracker.select([person()],0);tracker.select([person()],650)
  const stranger=person()
  for(const p of stranger.landmarks){p.x=.5+(p.x-.5)*.55;p.y=.4+(p.y-.4)*.55}
  expect(tracker.select([stranger],750).pose).toBeNull()
})

it('keeps real detected points through moderate visibility fluctuations without inventing points',()=>{
  const tracker=new PlayerTracker()
  tracker.select([person()],0);tracker.select([person()],650)
  const observed=person()
  for(const i of [11,12,23,24])observed.landmarks[i].visibility=.58
  expect(tracker.select([observed],750).pose).toBe(observed)
})
it('keeps a crouching player when shoulder-to-hip distance changes but shoulder size remains stable',()=>{
  const tracker=new PlayerTracker()
  tracker.select([person()],0);tracker.select([person()],650)
  const crouched=person()
  crouched.landmarks[11].y=crouched.landmarks[12].y=.36
  crouched.landmarks[23].y=crouched.landmarks[24].y=.48
  expect(tracker.select([crouched],850).pose).toBe(crouched)
  expect(tracker.select([person()],1000).pose).not.toBeNull()
})
it('distinguishes absent detection from uncertain joints and does not send stale poses',()=>{
  const tracker=new PlayerTracker()
  tracker.select([person()],0);tracker.select([person()],650)
  expect(tracker.select([],750)).toMatchObject({pose:null,message:expect.stringContaining('未检测到人体')})
  const uncertain=person();uncertain.landmarks[11].visibility=.2
  expect(tracker.select([uncertain],850)).toMatchObject({pose:null,message:expect.stringContaining('关键点不够清晰')})
  expect(tracker.select([person()],950).pose).not.toBeNull()
})
