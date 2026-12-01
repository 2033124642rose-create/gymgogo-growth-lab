import type {Point} from './pose'

// A partially visible upper body is enough for casual two-person play.
// A lone shoulder needs a visible nose too; never infer a person from one noisy point.
export function upperBodyAnchor(points:Point[],confidence=.3) {
  const valid=(p:Point|undefined):p is Point=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>.01&&p.x<.99&&p.y>.01&&p.y<.99&&(p.visibility??0)>=confidence
  const a=points[11],b=points[12],nose=points[0]
  if(valid(a)&&valid(b)) {
    const width=Math.hypot(a.x-b.x,a.y-b.y)
    if(width>.015&&width<.75)return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,width,partial:false}
  }
  const shoulder=valid(a)?a:valid(b)?b:null
  if(shoulder&&valid(nose)&&(nose.visibility??0)>=.4&&nose.y<shoulder.y+.05) {
    return {x:nose.x,y:shoulder.y,width:Math.max(.05,Math.abs(shoulder.x-nose.x)*2),partial:true}
  }
  return null
}
