import type {PoseCandidate} from '../camera/PlayerTracker'
import {upperBodyAnchor} from '../camera/upperBody'

// Roles belong to fixed mirrored screen halves, never to detector array indices.
// No face/ReID claim: players must keep their sides rather than cross over.
export class DuoTracker {
  private timestamp=-Infinity
  reset(){this.timestamp=-Infinity}
  select(candidates:PoseCandidate[],timestamp:number):[PoseCandidate|null,PoseCandidate|null] {
    if(!Number.isFinite(timestamp)||timestamp<=this.timestamp)return [null,null]
    this.timestamp=timestamp
    if(candidates.length>2)return [null,null]
    const bodies=candidates.flatMap(pose=>{
      const point=upperBodyAnchor(pose.landmarks)
      return point?[{pose,...point}]:[]
    })
    if(bodies.length===2&&Math.abs(bodies[0].x-bodies[1].x)<.10)return [null,null]
    return [0,1].map(role=>{
      // Camera preview is mirrored: raw x > .5 is screen-left (P1).
      const lane=bodies.filter(p=>role===0?p.x>.5:p.x<.5)
      if(lane.length!==1)return null
      const current=lane[0]
      return current.pose
    }) as [PoseCandidate|null,PoseCandidate|null]
  }
}
