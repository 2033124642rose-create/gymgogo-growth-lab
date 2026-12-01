import type { Point } from './pose'

export interface PoseCandidate { landmarks: Point[]; worldLandmarks: Point[] }
type Anchor = { x: number; y: number; scale: number; width: number }
export const TRACKER_RULES = {
  lossToleranceMs: 2500, recoveryGapMs: 300, recoveryConfirmMs: 200, recoveryFrames: 3,
  relockConfirmMs: 800, relockFrames: 5,
} as const
function anchor(candidate: PoseCandidate, upperBody=false): Anchor | null {
  const p = candidate.landmarks
  const required=upperBody?[11,12]:[11,12,23,24]
  if (!required.every(i => p[i] && (p[i].visibility ?? 0) >= .5 && Number.isFinite(p[i].x) && Number.isFinite(p[i].y))) return null
  if (upperBody) {
    const width=Math.hypot(p[11].x-p[12].x,p[11].y-p[12].y)
    return width>.025?{x:(p[11].x+p[12].x)/2,y:(p[11].y+p[12].y)/2,scale:width,width}:null
  }
  const x = (p[11].x+p[12].x+p[23].x+p[24].x)/4
  const y = (p[11].y+p[12].y+p[23].y+p[24].y)/4
  const scale = Math.hypot((p[11].x+p[12].x-p[23].x-p[24].x)/2,(p[11].y+p[12].y-p[23].y-p[24].y)/2)
  const width = Math.hypot(p[11].x-p[12].x,p[11].y-p[12].y)
  return Number.isFinite(x+y+scale+width) && scale>.04 && width>.025 ? {x,y,scale,width} : null
}
function distance(a: Anchor, b: Anchor) {
  return Math.hypot(a.x-b.x,a.y-b.y)/b.scale + Math.abs(Math.log(a.scale/b.scale))
}
export class PlayerTracker {
  constructor(private readonly upperBody=false) {}
  private locked: Anchor | null = null
  private original: Anchor | null = null
  private candidate: Anchor | null = null
  private since = 0
  private lastSeen = 0
  private expired = false
  private recovering = false
  private recoveryFrames = 0
  private lastObservation = -Infinity
  reset() {
    this.locked=null; this.original=null; this.candidate=null; this.expired=false
    this.recovering=false; this.recoveryFrames=0; this.lastObservation=-Infinity
  }
  resume(now: number) {
    // Intentional inference standby is not evidence that the player left.
    // Keep identity constraints and require fresh observations before counting.
    if (!this.locked || this.expired) return
    this.lastSeen=now; this.lastObservation=now
    this.recovering=true; this.candidate=null; this.recoveryFrames=0
  }
  select(candidates: PoseCandidate[], now: number) {
    if (!Number.isFinite(now) || now<=this.lastObservation) return {pose:null,message:'等待新的玩家识别帧'}
    const observationGap=now-this.lastObservation
    this.lastObservation=now
    const all = candidates.map(pose=>({pose,point:anchor(pose,this.upperBody)})).filter(item=>item.point!==null) as {pose:PoseCandidate;point:Anchor}[]
    const result = (pose: PoseCandidate | null, message: string) => ({pose,message})
    if (this.locked && now-this.lastSeen>TRACKER_RULES.lossToleranceMs) this.expired=true
    if (!all.length) { this.candidate=null; this.recoveryFrames=0 }
    if (!all.length && !this.expired) {
      this.candidate=null; this.recoveryFrames=0
      return result(null,candidates.some(p=>p.landmarks.length>0)?(this.upperBody?'已检测到人体，请让双肩清晰入镜。':'已检测到人体，但肩髋关键点不够清晰，请调整光线或站位。'):'本帧未检测到人体，请保持全身入镜。')
    }
    if (this.expired) {
      // Explicitly reacquire a single centered entrant after prolonged loss.
      // Keep the original size guard and never output a pose during confirmation.
      const entrant=all[0]
      if (candidates.length!==1 || !entrant || Math.abs(entrant.point.x-.5)>=.23 ||
        Math.abs(Math.log(entrant.point.width/this.original!.width))>=.45) {
        this.candidate=null; this.recoveryFrames=0
        return result(null,'请当前玩家独自回到中央，站稳后自动锁定；也可手动重新锁定。')
      }
      if (!this.candidate || distance(entrant.point,this.candidate)>.22 || observationGap>TRACKER_RULES.recoveryGapMs) {
        this.candidate=entrant.point; this.since=now; this.recoveryFrames=0
      }
      this.recoveryFrames++
      if (now-this.since<TRACKER_RULES.relockConfirmMs || this.recoveryFrames<TRACKER_RULES.relockFrames)
        return result(null,'正在自动锁定，请当前玩家在中央站稳…')
      this.locked=entrant.point; this.lastSeen=now; this.expired=false
      this.recovering=false; this.candidate=null; this.recoveryFrames=0
      return result(entrant.pose,'已自动锁定，重新就位后继续动作')
    }
    if (!this.locked) {
      const centered=all.filter(item=>Math.abs(item.point.x-.5)<.23)
      if (centered.length!==1) {this.candidate=null;return result(null,'请挑战者独自站在画面中央。')}
      const current=centered[0]
      if (!this.candidate || distance(current.point,this.candidate)>.22) {
        this.candidate=current.point;this.since=now
      }
      if(now-this.since<(this.upperBody?200:600))return result(null,'请在中央站稳，正在锁定玩家…')
      this.locked=current.point;this.original=current.point;this.lastSeen=now
      return result(current.pose,'已锁定当前玩家')
    }
    const ranked=all.map(item=>({...item,score:distance(item.point,this.locked!)})).sort((a,b)=>a.score-b.score)
    const best=ranked[0]
    const original = this.original!
    // Keep the initial body size as an immutable reference; never learn a passer as the target.
    const matches = best && Math.abs(best.point.x-this.locked.x) < original.width*.75 &&
      Math.abs(Math.log(best.point.width/original.width)) < .45 &&
      Math.abs(best.point.y-this.locked.y) < original.scale*.9
    const ambiguous=ranked[1] && (Math.abs(best.point.x-ranked[1].point.x) < original.width*1.15 && Math.abs(best.point.y-ranked[1].point.y)<original.scale*.9 || ranked[1].score-best.score<.3)
    if (ambiguous) {
      this.expired = true
      this.candidate=null; this.recoveryFrames=0
      return result(null,'人物交叉，计数已暂停；请当前玩家独自在中央站稳，系统将自动锁定。')
    }
    if (!matches) {
      this.candidate=null; this.recoveryFrames=0
      return result(null,'人体位置或尺寸与锁定玩家差异较大，已暂停计数。请回到原站位或重新锁定。')
    }
    if (this.recovering || now-this.lastSeen>TRACKER_RULES.recoveryGapMs) {
      this.recovering=true
      if (!this.candidate || distance(best.point,this.candidate)>.22 || observationGap>TRACKER_RULES.recoveryGapMs) {
        this.candidate=best.point; this.since=now; this.recoveryFrames=0
      }
      this.recoveryFrames++
      if (now-this.since<TRACKER_RULES.recoveryConfirmMs || this.recoveryFrames<TRACKER_RULES.recoveryFrames)
        return result(null,'正在重新确认原玩家，请保持主要关节入镜…')
      this.recovering=false; this.candidate=null; this.recoveryFrames=0
    }
    this.locked=best.point;this.lastSeen=now
    return result(best.pose,'已锁定当前玩家 · 旁人经过可继续')
  }
}
