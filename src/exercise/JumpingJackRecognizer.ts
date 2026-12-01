import type { Point } from '../camera/pose'
import { PoseCycleRecognizer, torso } from './PoseCycleRecognizer'

export const JACK_RULES = {
  confirmFrames: 2, maxGapMs: 700, minCycleMs: 220, maxCycleMs: 3500,
  maxClosedWidth: 1, openedExtraWidth: .25, closedTolerance: .24, shoulderTolerance: .12, loweredWrist: .20,
}
export class JumpingJackRecognizer extends PoseCycleRecognizer {
  readonly exerciseType = 'jumping-jack'
  get ready() { return this.baseline !== null && this.openedAt === null && this.neutral }
  private neutral = false
  private baseline: { scale: number; width: number } | null = null
  private openedAt: number | null = null
  private consecutive = 0
  private readyAt = 0
  private lastClosedAt = 0
  constructor(playerId: string, private readonly rules = JACK_RULES) {
    super(playerId, [11,12,15,16,23,24,27,28], rules.maxGapMs,.5)
  }
  protected clear() { this.baseline = null; this.openedAt = null; this.consecutive = 0 }
  protected step(p: Point[], now: number) {
    const r = this.rules
    const scale = this.baseline?.scale ?? torso(p)
    const width = Math.abs(p[27].x - p[28].x)
    if (scale < .045) { this.clear(); return { done: false, message: '请正面直立' } }
    const lowered = p[15].y > p[11].y + scale*r.loweredWrist && p[16].y > p[12].y + scale*r.loweredWrist
    const raised = p[15].y < p[11].y + scale*r.shoulderTolerance && p[16].y < p[12].y + scale*r.shoulderTolerance
    const closed = lowered && width <= (this.baseline ? this.baseline.width + scale*r.closedTolerance : scale*r.maxClosedWidth)
    this.neutral = closed
    if (this.openedAt !== null && now - this.openedAt > r.maxCycleMs) this.clear()
    if (!this.baseline) {
      if (this.confirm(closed)) { this.baseline = {scale, width}; this.readyAt = now; this.lastClosedAt = now }
      return { done: false, message: '双脚并拢、双手放下就位' }
    }
    if (this.openedAt === null) {
      if (closed) this.lastClosedAt = now
      if (this.confirm(raised && width >= this.baseline.width + scale*r.openedExtraWidth)) this.openedAt = now
      return { done: false, message: this.openedAt !== null ? '已识别打开，请双脚并拢、双手放下' : raised ? '已举手，请再打开双脚' : '双脚打开，双手举到肩高' }
    }
    if (!this.confirm(closed)) return { done: false, message: '双脚并拢、双手放下' }
    const done = now - Math.max(this.readyAt, this.lastClosedAt) >= r.minCycleMs
    this.openedAt = null
    this.lastClosedAt = now
    return { done, message: done ? '完成一次开合跳' : '动作太快，请完整开合' }
  }
  private confirm(condition: boolean) {
    this.consecutive = condition ? this.consecutive + 1 : 0
    if (this.consecutive < this.rules.confirmFrames) return false
    this.consecutive = 0
    return true
  }
}
