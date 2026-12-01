import { describe, expect, it } from 'vitest'
import { JumpingJackRecognizer } from '../src/exercise/JumpingJackRecognizer'
import { RopeFreeJumpRecognizer } from '../src/exercise/RopeFreeJumpRecognizer'
import { SquatRecognizer } from '../src/exercise/SquatRecognizer'
import type { ExerciseRecognizer } from '../src/exercise/types'
import type { PoseFrame } from '../src/camera/pose'
import { makeSequence, poseFrame } from './squat-fixtures'

type Shape = { arms?: boolean; wristY?: number; spread?: number; lift?: number; left?: number; right?: number; hip?: number; heel?: number; lost?: boolean; visibility?: number }
function rig(recognizer: ExerciseRecognizer) {
  let time = 0
  let count = 0
  function hold(n: number, shape: Shape = {}, interval = 40) {
    for (let i = 0; i < n; i++) {
      const frame = poseFrame(time += interval)
      const p = frame.landmarks
      if(shape.visibility!==undefined)for(const point of p)point.visibility=shape.visibility
      const rise = shape.lift ?? 0
      for (const joint of [11,12,23,24,25,26]) p[joint].y -= shape.hip ?? rise
      for (const [side, indexes] of [[-1,[27,29,31]],[1,[28,30,32]]] as const) {
        const height = side === -1 ? shape.left : shape.right
        for (const joint of indexes) {
          p[joint].x = .5 + side*(shape.spread ?? .07)
          p[joint].y = .91 - (height ?? rise) - (joint < 31 ? (shape.heel ?? 0) : 0)
        }
      }
      for (const joint of [15,16]) p[joint].y = shape.wristY ?? (shape.arms ? .12 : .54)
      if (shape.lost) p[27].visibility = 0
      const result = recognizer.process(frame)
      if (result.event) {
        count++
        expect(result.event).toMatchObject({playerId:recognizer.playerId,exerciseType:recognizer.exerciseType,timestamp:time,eventType:'rep-completed'})
      }
      expect(recognizer.process(frame).event).toBeNull()
    }
  }
  return { hold, get count() { return count } }
}

describe('jumping jack synthetic frames', () => {
  it('accepts a smaller coordinated opening and slightly lower wrists at moderate confidence',()=>{
    const r=rig(new JumpingJackRecognizer('player-1'))
    r.hold(8,{visibility:.55})
    r.hold(6,{spread:.1025,wristY:.225,visibility:.55})
    expect(r.count).toBe(0)
    r.hold(6,{visibility:.55})
    expect(r.count).toBe(1)
  })
  const opened = { arms:true, spread:.18 }
  it('counts complete consecutive motions and rejects an open starting posture', () => {
    const r = rig(new JumpingJackRecognizer('player-1'))
    r.hold(12, opened); r.hold(8)
    expect(r.count).toBe(0)
    for(let i=0;i<3;i++){ r.hold(7, opened); r.hold(6) }
    expect(r.count).toBe(3)
  })
  it('counts a modest opening with wrists at shoulder height and a natural stance', () => {
    const r = rig(new JumpingJackRecognizer('player-1'))
    const closed = { spread:.105, wristY:.275 }
    r.hold(8, closed)
    r.hold(6, { spread:.148, wristY:.204 })
    expect(r.count).toBe(0)
    r.hold(6, closed)
    expect(r.count).toBe(1)
  })
  it.each([{arms:true},{spread:.18},{arms:true,spread:.10}])('ignores partial or shallow movement %o', shape => {
    const r = rig(new JumpingJackRecognizer('player-1'))
    r.hold(10); r.hold(10, shape); r.hold(10)
    expect(r.count).toBe(0)
  })
  it('rejects outliers, missing joints, paused and stale partial cycles', () => {
    const recognizer = new JumpingJackRecognizer('player-1')
    const r = rig(recognizer)
    r.hold(1500)
    r.hold(1,opened);r.hold(10)
    r.hold(8,opened);expect(r.count).toBe(0)
    r.hold(1,{lost:true});r.hold(10)
    r.hold(8,opened);recognizer.pause();r.hold(10);recognizer.resume();r.hold(10)
    expect(r.count).toBe(0)
    r.hold(8,opened);r.hold(8);expect(r.count).toBe(1)
    recognizer.destroy();r.hold(8,opened);r.hold(8);expect(r.count).toBe(1)
    const next = rig(new JumpingJackRecognizer('player-2'))
    next.hold(8);expect(next.count).toBe(0)
  })
})

describe('rope-free jump synthetic frames', () => {
  it('accepts a lower two-foot jump only after returning to the ground',()=>{
    const r=rig(new RopeFreeJumpRecognizer('player-1'))
    r.hold(8)
    r.hold(4,{lift:.016})
    expect(r.count).toBe(0)
    r.hold(4)
    expect(r.count).toBe(1)
  })
  it('counts normal and smaller two-foot cycles only after landing', () => {
    const r = rig(new RopeFreeJumpRecognizer('player-1'))
    r.hold(10)
    for (const lift of [.048,.023,.048]) {
      r.hold(1,{lift:.02});r.hold(3,{lift});r.hold(3)
    }
    expect(r.count).toBe(3)
  })
  it.each([{heel:.05,hip:.035},{hip:-.06},{hip:.06},{left:.08,hip:.03},{lift:.012}])('rejects non-flight motion %o', shape => {
    const r = rig(new RopeFreeJumpRecognizer('player-1'))
    r.hold(1500);r.hold(6,shape);r.hold(8)
    expect(r.count).toBe(0)
  })
  it('counts a short jump captured in one airborne frame at low frame rates', () => {
    const r = rig(new RopeFreeJumpRecognizer('player-1'))
    r.hold(6, {}, 260)
    r.hold(1, {lift:.023}, 260)
    expect(r.count).toBe(0)
    r.hold(1, {}, 260)
    expect(r.count).toBe(1)
  })
  it('ignores an isolated upward tracking spike followed by immediate grounding', () => {
    const r = rig(new RopeFreeJumpRecognizer('player-1'))
    r.hold(6)
    r.hold(1, {lift:.04})
    r.hold(4)
    expect(r.count).toBe(0)
  })
  it('discards an airborne candidate on camera interruption and recalibrates', () => {
    const recognizer = new RopeFreeJumpRecognizer('player-1')
    const r = rig(recognizer)
    r.hold(10);r.hold(4,{lift:.05});recognizer.process(null);r.hold(10)
    expect(r.count).toBe(0)
    r.hold(4,{lift:.05});r.hold(6);expect(r.count).toBe(1)
  })
})

it('adapts accepted deep and shallow squats, and emits nothing during pause', () => {
  const squats = new SquatRecognizer('player-1')
  const seq = makeSequence()
  const events = (frames: PoseFrame[]) => frames.flatMap(frame => {
    const event = squats.process(frame).event
    expect(squats.process(frame).event).toBeNull()
    return event ? [event] : []
  })
  events(seq.hold(175,0,700))
  expect(events([...seq.hold(95,.10,500),...seq.hold(175,0,600)])).toHaveLength(1)
  squats.pause()
  expect(events([...seq.hold(95,.10,500),...seq.hold(175,0,600)])).toHaveLength(0)
  squats.resume()
  events(seq.hold(175,0,700))
  expect(events([...seq.hold(130,.08,500),...seq.hold(175,0,600)])).toHaveLength(1)
})

it('recognizes opening and closing when the detector supplies only one frame every 260 ms',()=>{
  const r = rig(new JumpingJackRecognizer('player-1'))
  r.hold(5,{},260)
  r.hold(2,{arms:true,spread:.135},260)
  r.hold(2,{},260)
  expect(r.count).toBe(1)
})
