import { expect, it } from 'vitest'
import { PartySession } from '../src/party/PartySession'
import type { ExerciseType } from '../src/exercise/types'
import { poseFrame } from './squat-fixtures'

function runParty(choices: ExerciseType[]) {
  return new PartySession(choices.map((_,i)=>'玩家'+i), undefined, {exercises:choices})
}
function ready(game: PartySession, now: number) {
  game.prepare(now)
  for(let i=0;i<72;i++){
    const frame=poseFrame(now+i*90)
    for(const hand of [15,16]) frame.landmarks[hand].y=.56
    for(const [i,ankle] of [[29,27],[31,27],[30,28],[32,28]]) frame.landmarks[i]={...frame.landmarks[ankle]}
    game.frame(frame)
  }
  expect(game.snapshot().phase).toBe('active')
}
it.each([2,4,6])('completes a %i player party across three levels with equal normalized contribution', size=>{
  const pool: ExerciseType[]=['squat','jumping-jack','rope-free-jump']
  const game=runParty(Array.from({length:size},(_,i)=>pool[i%3]))
  let now=100
  for(let level=0;level<3;level++){
    for(let i=0;i<size;i++){
      ready(game,now);now+=7000
      const before=game.snapshot(), p=before.players[i]
      expect(before.currentId).toBe(p.id)
      for(let rep=1;rep<=p.targetCount;rep++) expect(game.acceptRep(before.attempt,rep)).toBe(true)
      const after=game.snapshot()
      expect(after.players[i].count).toBe(p.targetCount)
      expect(after.players[i].teamContribution).toBe(level+1)
      expect(after.teamEnergy).toBeCloseTo((i+1)/size)
      expect(game.acceptRep(before.attempt,p.targetCount+1)).toBe(false)
      if(i<size-1){expect(after.hp).toBeGreaterThan(0);game.next(now)}
    }
    expect(game.snapshot().hp).toBe(0)
    expect(game.snapshot().teamCombos).toBe(level+1)
    game.nextLevel(now)
  }
  expect(game.snapshot().phase).toBe('won')
})
it('rejects multi-person frames, keeps a skipped rep and isolates the next player',()=>{
  const game=runParty(['squat','jumping-jack'])
  game.prepare(0)
  for(let i=0;i<65;i++) game.frame({...poseFrame(i*90),personCount:2})
  expect(game.snapshot().phase).toBe('preparing')
  expect(game.snapshot().message).toContain('一人入镜')
  game.cancel(6000)
  ready(game,6100)
  const attempt=game.snapshot().attempt
  game.acceptRep(attempt,1)
  game.skip(13000)
  game.skip(13100)
  expect(game.snapshot().phase).toBe('blocked')
  game.resume(13200)
  expect(game.snapshot().players.map(p=>p.count)).toEqual([1,0])
  expect(game.acceptRep(attempt,2)).toBe(false)
})

it('requires an empty camera or manual confirmation after auto handoff',()=>{
  const game=runParty(['squat','jumping-jack'])
  ready(game,100)
  const first=game.snapshot()
  game.acceptRep(first.attempt,1);game.acceptRep(first.attempt,2)
  game.next(7000);game.prepare(7000,true)
  for(let i=0;i<75;i++)game.frame({...poseFrame(7000+i*90),personCount:1})
  expect(game.snapshot().phase).toBe('preparing')
  expect(game.snapshot().players[1].count).toBe(0)
  expect(game.snapshot().message).toContain('清空画面')
  game.frame({...poseFrame(14000),personCount:0})
  for(let i=1;i<75;i++){
    const frame=poseFrame(14000+i*90)
    frame.landmarks[15].y=frame.landmarks[16].y=.56
    game.frame({...frame,personCount:1})
  }
  expect(game.snapshot()).toMatchObject({phase:'active',exercise:'jumping-jack'})
})

it('gates each mixed turn on its own target and quiz, including after restore',()=>{
  let game = new PartySession(['甲','乙'],undefined,{exercises:['squat','jumping-jack'],knowledgeChallenge:true})
  for(let i=0;i<2;i++){
    ready(game,100+i*8000)
    const state=game.snapshot(), player=state.players[i]
    for(let rep=1;rep<=player.targetCount;rep++)expect(game.acceptRep(state.attempt,rep)).toBe(true)
    expect(game.snapshot().phase).toBe('quizGenerating')
    expect(game.frame(poseFrame(7600+i*8000)).attack).toBe(false)
    expect(game.snapshot().hp).toBeGreaterThan(0)
    const question=game.beginQuestion()!
    expect(question.playerId).toBe(player.id)
    game.receiveQuiz(question,{questionId:'fixture-'+i,question:'协议测试题'})
    const verdict=game.submitAnswer('合成答案')!
    game.receiveQuiz(verdict,{verdict:'correct',explanation:'合成解释',monsterReaction:'合成反馈'})
    if(i===0){game.next(7800);game=PartySession.restore(JSON.stringify(game.checkpoint()));expect(game.snapshot().phase).toBe('paused');game.resume(7900)}
  }
  expect(game.snapshot()).toMatchObject({phase:'levelWon',teamEnergy:1,teamCombos:1,hp:0})
})


it('starts the rope-free countdown with low-confidence toe landmarks and counts a jump after landing',()=>{
  const game=runParty(['rope-free-jump','squat'])
  game.prepare(0)
  const frame=(time:number,lift=0)=>{
    const pose=poseFrame(time)
    for(const i of [11,12,23,24,27,28]){
      pose.landmarks[i].y-=lift
      pose.landmarks[i].visibility=.58
    }
    for(const i of [29,30,31,32])pose.landmarks[i].visibility=.25
    return pose
  }
  let time=0
  const digits=new Set<number>()
  for(;time<=7200;time+=180){
    const pose=frame(time)
    if(time===2880)pose.landmarks[27].y-=.035
    game.frame(pose)
    digits.add(game.snapshot().digit)
  }
  expect([...digits]).toEqual(expect.arrayContaining([3,2,1]))
  expect(game.snapshot().phase).toBe('active')
  game.frame(frame(time,.03))
  expect(game.snapshot().players[0].count).toBe(0)
  game.frame(frame(time+180))
  expect(game.snapshot().players[0].count).toBe(1)
  game.frame(frame(time+360,.023))
  game.frame(frame(time+540))
  expect(game.snapshot().players[0].count).toBe(2)
})
