import type { Point } from '../camera/pose'
import { middle, PoseCycleRecognizer, torso } from './PoseCycleRecognizer'

export const JUMP_RULES = {
  maxGapMs: 700, baselineFrames: 3, calibrationTolerance: .11, groundTolerance: .065, landingTolerance: .11, takeoffLift: .055,
  airborneLift: .06, minHipLift: .035, maxFootDifference: .17,
  maxTakeoffMs: 400, minFlightMs: 70, maxFlightMs: 750, maxDrift: .5,
}
type Phase = 'READY' | 'TAKEOFF' | 'AIRBORNE'
function foot(ankle: Point, heel?: Point, toe?: Point) {
  const visibleY = (point?: Point) => point && (point.visibility ?? 0) >= .5 && Number.isFinite(point.y) &&
    point.x > .01 && point.x < .99 && point.y > .01 && point.y < .99 ? point.y : null
  return {ankle:ankle.y, heel:visibleY(heel), toe:visibleY(toe)}
}

function footLift(base: ReturnType<typeof foot>, current: ReturnType<typeof foot>) {
  // Compare the same landmarks on both frames. Include the toes whenever visible to reject heel raises.
  const lifts = [base.ankle-current.ankle]
  for (const joint of ['heel','toe'] as const) {
    if (base[joint] !== null && current[joint] !== null) lifts.push(base[joint]-current[joint])
  }
  return Math.min(...lifts)
}

function sample(p: Point[]) {
  return {
    left: foot(p[27],p[29],p[31]), right: foot(p[28],p[30],p[32]),
    hip: middle(p[23].y,p[24].y), x: middle(p[23].x,p[24].x), scale: torso(p),
  }
}
export class RopeFreeJumpRecognizer extends PoseCycleRecognizer {
  readonly exerciseType = 'rope-free-jump'
  get ready() { return this.stable >= this.rules.baselineFrames && this.phase === 'READY' && this.onGround }
  private onGround = false
  private phase: Phase = 'READY'
  private neutral: ReturnType<typeof sample> | null = null
  private stable = 0
  private since = 0
  constructor(playerId: string, private readonly rules = JUMP_RULES) {
    super(playerId,[11,12,23,24,27,28],rules.maxGapMs,.5)
  }
  beginCounting() { this.phase = 'READY' }
  protected clear() {
    this.phase = 'READY'; this.neutral = null; this.stable = 0; this.onGround = false
  }
  protected step(p: Point[], now: number) {
    const r = this.rules
    const current = sample(p)
    const base = this.neutral
    const result = (message: string, done = false) => ({done, message})
    if (current.scale < .045) { this.clear(); return result('请全身入镜、自然站立') }
    if (this.stable < r.baselineFrames) {
      const tol = current.scale*r.calibrationTolerance
      const stable = base && Math.abs(base.left.ankle-current.left.ankle)<tol && Math.abs(base.right.ankle-current.right.ankle)<tol &&
        Math.abs(base.hip-current.hip)<tol
      if (!stable) { this.neutral = current; this.stable = 1 }
      else this.stable++
      this.onGround = this.stable >= r.baselineFrames
      return result('双脚着地，保持稳定以建立基准')
    }
    const scale = base!.scale
    const left = footLift(base!.left,current.left)/scale, right = footLift(base!.right,current.right)/scale
    const lift = Math.min(left,right)
    const hipLift = (base!.hip-current.hip)/scale
    const ankleOffset = Math.max(Math.abs(base!.left.ankle-current.left.ankle),Math.abs(base!.right.ankle-current.right.ankle))/scale
    const grounded = ankleOffset <= r.groundTolerance
    this.onGround = grounded
    if (Math.abs(current.x-base!.x) > scale*r.maxDrift ||
        Math.abs(current.scale-scale) > scale*.22 || Math.abs(left-right) > r.maxFootDifference) {
      this.clear(); return result('请双脚同步原地起跳')
    }
    const toesVisible = base!.left.toe !== null && current.left.toe !== null &&
      base!.right.toe !== null && current.right.toe !== null
    const airborne = lift >= r.airborneLift && hipLift >= (toesVisible ? r.minHipLift : .075)
    switch (this.phase) {
      case 'READY':
        if (lift >= r.takeoffLift && hipLift > 0) {
          this.phase = airborne ? 'AIRBORNE' : 'TAKEOFF'
          this.since = now
        }
        break
      case 'TAKEOFF':
        if (grounded || now-this.since > r.maxTakeoffMs) { this.clear(); break }
        if (airborne) this.phase = 'AIRBORNE'
        break
      case 'AIRBORNE':
        if (now-this.since > r.maxFlightMs) { this.clear(); break }
        if (!airborne && ankleOffset <= r.landingTolerance) {
          const done = now-this.since >= r.minFlightMs
          this.phase = 'READY'
          return result(done ? '完成一次双脚跳跃' : '未确认有效腾空', done)
        }
        break
    }
    return result(this.phase === 'READY' ? '保持站位，双脚一起轻跳' : '等待双脚落地')
  }
}
