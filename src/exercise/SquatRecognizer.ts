import type { PoseFrame } from '../camera/pose'
import { SquatCounter } from '../squat/SquatCounter'
import { completed, type ExerciseRecognizer } from './types'

export class SquatRecognizer implements ExerciseRecognizer {
  readonly exerciseType = 'squat'
  readonly counter: SquatCounter
  private paused = false
  private destroyed = false
  private lastFrame = -Infinity
  constructor(readonly playerId: string, target?: number) { this.counter = new SquatCounter(target) }
  reset() { this.counter.reset() }
  seed(frame: PoseFrame) { this.counter.acceptReadyBaseline(frame) }
  interrupt(message?: string) { return this.counter.interrupt(message) }
  process(frame: PoseFrame | null) {
    const allowed = !this.paused && !this.destroyed &&
      (!frame || (Number.isFinite(frame.timestamp) && frame.timestamp > this.lastFrame))
    if (allowed && frame) this.lastFrame = frame.timestamp
    const state = allowed ? (frame ? this.counter.update(frame) : this.interrupt()) : this.counter.getState()
    const event = allowed && frame && state.rep ? completed(this.playerId, this.exerciseType, frame.timestamp) : null
    return { state, event, message: state.message }
  }
  pause() { this.paused = true; this.interrupt() }
  resume() { this.interrupt(); this.paused = false }
  destroy() { this.pause(); this.destroyed = true }
}
