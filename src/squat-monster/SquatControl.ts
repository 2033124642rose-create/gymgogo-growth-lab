import type {PoseFrame} from '../camera/pose'
import {upperBodyAnchor} from '../camera/upperBody'

// Only measured shoulders are required. Lower-body landmarks may be absent.
export class SquatControl {
  constructor(private readonly partialUpperBody=false) {}
  private centerY:number|null=null
  private range=.2
  private latest:{y:number;width:number}|null=null
  private lastTimestamp=-Infinity
  center() {
    if (!this.latest) return
    this.centerY=this.latest.y
    this.range=Math.max(.12,this.latest.width*1.4)
  }
  update(frame:PoseFrame|null):{depth:number}|null {
    if (!frame || !Number.isFinite(frame.timestamp) || frame.timestamp<=this.lastTimestamp) return null
    if(this.partialUpperBody) {
      const point=upperBodyAnchor(frame.landmarks)
      if(!point)return null
      this.lastTimestamp=frame.timestamp
      this.latest={y:point.y,width:point.partial?(this.latest?.width??point.width):point.width}
      if(this.centerY===null)this.center()
      return {depth:Math.max(0,Math.min(1,.5+(point.y-this.centerY!)/this.range))}
    }
    const left=frame.landmarks[11],right=frame.landmarks[12]
    if (![left,right].every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&
      p.x>.02&&p.x<.98&&p.y>.02&&p.y<.98&&(p.visibility??0)>=.5)) return null
    const width=Math.hypot(left.x-right.x,left.y-right.y)
    if (width<.025) return null
    this.lastTimestamp=frame.timestamp
    this.latest={y:(left.y+right.y)/2,width}
    if (this.centerY===null) this.center()
    return {depth:Math.max(0,Math.min(1,.5+(this.latest.y-this.centerY!)/this.range))}
  }
}
