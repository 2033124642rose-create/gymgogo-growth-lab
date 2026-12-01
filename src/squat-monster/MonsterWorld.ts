export const MONSTER_WORLD={width:960,height:540,playerX:220,radius:23,top:85,bottom:455,obstacleWidth:76,speed:150,spacing:340} as const
export interface Obstacle { id:number;x:number;center:number;gap:number;passed:boolean }
export interface MonsterSnapshot { y:number;ys:number[];hitPlayer:number|null;score:number;over:boolean;intensity:number;obstacles:Obstacle[] }
const clamp=(value:number,low:number,high:number)=>Math.max(low,Math.min(high,value))

export class MonsterWorld {
  private y:number=MONSTER_WORLD.top
  private score=0
  private over=false
  private obstacles:Obstacle[]=[]
  private nextId=0
  private elapsed=0
  private ys=[MONSTER_WORLD.top as number]
  private hitPlayer:number|null=null
  constructor(private readonly random:()=>number=Math.random) {this.reset(.5)}
  reset(depth:number,secondDepth?:number) {
    this.y=this.target(depth);this.score=0;this.over=false;this.nextId=0;this.elapsed=0
    this.ys=[this.y,...(secondDepth===undefined?[]:[this.target(secondDepth)])];this.hitPlayer=null
    this.obstacles=[
      {id:this.nextId++,x:MONSTER_WORLD.width*.62,center:190,gap:200,passed:false},
      {id:this.nextId++,x:MONSTER_WORLD.width*.62+MONSTER_WORLD.spacing,center:360,gap:170,passed:false},
    ]
    return this.snapshot()
  }
  private target(depth:number) {
    return MONSTER_WORLD.top+clamp(Number.isFinite(depth)?depth:0,0,1)*(MONSTER_WORLD.bottom-MONSTER_WORLD.top)
  }
  revive() {
    // Preserve earned score and difficulty, discard the collision site without scoring it.
    // Even at maximum speed the first new obstacle is over 3.5 seconds away.
    this.over=false;this.y=this.target(.5)
    this.ys=this.ys.map(()=>this.y);this.hitPlayer=null
    this.obstacles=[
      {id:this.nextId++,x:MONSTER_WORLD.width+200,center:270,gap:240,passed:false},
      {id:this.nextId++,x:MONSTER_WORLD.width+200+MONSTER_WORLD.spacing,center:360,gap:170,passed:false},
    ]
    return this.snapshot()
  }
  private intensity() {return (1-Math.cos(this.elapsed/6))/2}
  snapshot():MonsterSnapshot {return {ys:[...this.ys],hitPlayer:this.hitPlayer,intensity:this.intensity(),y:this.y,score:this.score,over:this.over,obstacles:this.obstacles.map(obstacle=>({...obstacle}))}}
  step(elapsedSeconds:number,depth:number,secondDepth?:number) {
    if (this.over || !Number.isFinite(elapsedSeconds) || elapsedSeconds<=0 || !Number.isFinite(depth)||(this.ys.length===2&&!Number.isFinite(secondDepth))) return this.snapshot()
    let remaining=Math.min(elapsedSeconds,.25)
    const r=MONSTER_WORLD
    while (remaining>0 && !this.over) {
      const dt=Math.min(remaining,1/120)
      remaining-=dt
      this.elapsed+=dt
      this.ys=this.ys.map((y,i)=>y+(this.target(i===0?depth:secondDepth!)-y)*(1-Math.exp(-dt/0.1)))
      this.y=this.ys[0]
      for (const obstacle of this.obstacles) {
        obstacle.x-=(r.speed+this.intensity()*85)*dt
        const gapTop=obstacle.center-obstacle.gap/2,gapBottom=obstacle.center+obstacle.gap/2
        for(let i=0;i<this.ys.length;i++) {
          const x=r.playerX+i*80,y=this.ys[i]
          const dx=x-clamp(x,obstacle.x,obstacle.x+r.obstacleWidth)
          const topDy=y-clamp(y,0,gapTop),bottomDy=y-clamp(y,gapBottom,r.height)
          if(dx*dx+Math.min(topDy*topDy,bottomDy*bottomDy)<=r.radius*r.radius){this.over=true;this.hitPlayer=i;break}
        }
        if(this.over)break
        if (!obstacle.passed && obstacle.x+r.obstacleWidth<r.playerX-r.radius) {obstacle.passed=true;this.score++}
      }
      const last=this.obstacles.at(-1)!
      if (last.x<=r.width-r.spacing) {
        const gap=215-this.intensity()*65
        // Alternate lanes so staying still cannot clear consecutive obstacles.
        const center=last.center<270?355+this.random()*20:165+this.random()*10
        this.obstacles.push({id:this.nextId++,x:last.x+r.spacing,center,gap,passed:false})
      }
      this.obstacles=this.obstacles.filter(obstacle=>obstacle.x+r.obstacleWidth>0)
    }
    return this.snapshot()
  }
}
