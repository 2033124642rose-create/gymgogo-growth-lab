import type { Point, PoseFrame } from '../camera/pose'
import { completed, type ExerciseRecognizer, type ExerciseType } from './types'

export abstract class PoseCycleRecognizer implements ExerciseRecognizer {
  abstract readonly exerciseType: ExerciseType
  private paused = false
  private destroyed = false
  private lastFrame = -Infinity
  constructor(readonly playerId: string, private readonly joints: readonly number[], private readonly maxGapMs: number, private readonly minVisibility = 0.65) {}
  protected abstract clear(): void
  protected abstract step(points: Point[], now: number): { done: boolean; message: string }
  reset() { this.clear() }
  pause() { this.paused = true; this.reset() }
  resume() { this.reset(); this.paused = false }
  destroy() { this.pause(); this.destroyed = true }
  process(frame: PoseFrame | null) {
    if (this.destroyed || this.paused) return { event: null, message: '动作识别已暂停' }
    if (frame && (!Number.isFinite(frame.timestamp) || frame.timestamp <= this.lastFrame))
      return { event: null, message: '等待新姿态帧' }
    const gap = frame ? frame.timestamp - this.lastFrame : Infinity
    if (frame) this.lastFrame = frame.timestamp
    if (!frame || !this.joints.every(index => {
      const p = frame.landmarks[index]
      return p && (p.visibility ?? 0) >= this.minVisibility && Number.isFinite(p.x) && Number.isFinite(p.y) &&
        p.x > .01 && p.x < .99 && p.y > .01 && p.y < .99
    })) {
      this.clear()
      return { event: null, message: '关键点不可用，请全身入镜并重新就位' }
    }
    if (gap > this.maxGapMs) this.clear()
    const result = this.step(frame.landmarks, frame.timestamp)
    return { event: result.done ? completed(this.playerId, this.exerciseType, frame.timestamp) : null, message: result.message }
  }
}
export const middle = (a: number, b: number) => (a + b) / 2
export function torso(points: Point[]) {
  return middle(points[23].y, points[24].y) - middle(points[11].y, points[12].y)
}
