import { RopeFreeJumpRecognizer } from '../exercise/RopeFreeJumpRecognizer'
import { KnowledgeTurns } from './KnowledgeTurns'
import type { KnowledgePhase, QuizContext, QuizOperation } from './KnowledgeTurns'
import { defaultHat, isHatId } from '../ar/hats'
import type { HatId } from '../ar/hats'
import { ReadyGate } from '../game/ReadyGate'
import { EXERCISES, isExercise } from '../exercise/config'
import type { ExerciseRecognizer, ExerciseType } from '../exercise/types'
import { SquatRecognizer } from '../exercise/SquatRecognizer'
import type { PoseFrame } from '../camera/pose'
import { PARTY_LEVELS } from './levels'
import type { PartyLevel } from './levels'

export type PartyPhase = 'ready' | 'preparing' | 'active' | 'turnComplete' | 'paused' | 'blocked' | 'levelWon' | 'won' | 'exited' | KnowledgePhase | 'levelFailed'
export interface PartyPlayer { id: string; name: string; count: number; hat: HatId; counts: number[]; totalCount: number; exerciseType: ExerciseType; targetCount: number; completionRate: number; comboProgress: number; comboCount: number; quizStatus: string; turnStatus: string; teamContribution: number }
export interface PartySnapshot {
  teamEnergy: number; teamCombos: number; levelTarget: number; mixed: boolean; exercise: ExerciseType; levelIndex: number; level: PartyLevel; completedLevels: number; rewards: string[]; teamTotal: number;
  phase: PartyPhase; players: PartyPlayer[]; currentId: string; queue: string[];
  total: number; hp: number; maxHp: number; attempt: number; digit: number; stableMs: number;
  message: string; readyPhase: string;
  knowledgeChallenge: boolean; levelAttemptId: number; quiz: ReturnType<KnowledgeTurns['snapshot']>;
  failedAttempts: { levelIndex: number; levelAttemptId: number; counts: number[] }[];
}
export function validateNames(names: string[], solo = false): string | null {
  if (solo ? names.length !== 1 : names.length < 2 || names.length > 6) return solo ? '单人模式仅限一位玩家。' : '请选择 2–6 位玩家。'
  if (names.some(name => !name.trim() || Array.from(name.trim()).length > 12)) return '每位玩家的昵称需为 1–12 个字符。'
  return null
}
export const NO_EFFECT = { attack: false, countdown: false, won: false, levelWon: false }
const PHASES: PartyPhase[] = ['ready','preparing','active','turnComplete','paused','blocked','levelWon','won','exited',
  'quizGenerating','quizAnswering','quizJudging','quizUncertain','quizUnavailable','levelFailed']

// Local rule state only; reuses the accepted pose counter and ready gate unchanged.
export class PartySession {
  private readonly solo: boolean
  private players: {id:string; name:string; hat:HatId; counts:number[]; exerciseType:ExerciseType}[]
  private levelIndex = 0
  private completedLevels = 0
  private resumeTo: PartyPhase = 'ready'
  private knowledge: KnowledgeTurns | null
  private partyId: string = crypto.randomUUID()
  private levelAttemptId = 1
  private failedAttempts: { levelIndex: number; levelAttemptId: number; counts: number[] }[] = []
  get exercise(): ExerciseType { return this.players.find(player => player.id === this.currentId)?.exerciseType ?? 'squat' }
  private target(player: {exerciseType: ExerciseType}, level = this.levelIndex) {
    return EXERCISES[player.exerciseType].targets[level]
  }
  private get currentPlayer() { return this.players.find(player => player.id === this.currentId)! }
  private get level() {
    const level = PARTY_LEVELS[this.levelIndex]
    const config = EXERCISES[this.exercise]
    return this.exercise === 'squat' ? level : {...level,target:config.targets[this.levelIndex],damage:config.damage}
  }
  private queue: string[]
  private currentId: string
  private phase: PartyPhase = 'ready'
  private skipped = new Set<string>()
  private attempt = 0
  private repIndex = 0
  private cutoff = -Infinity
  private counter: ExerciseRecognizer | null = null
  private awaitVacancy = false
  private gate = new ReadyGate()
  private message = '下一位冒险者，请主动准备。'
  constructor(names: string[], hats: HatId[] = names.map((_,index) => defaultHat(index)), options: { knowledgeChallenge?: boolean; partyId?: string; solo?: boolean; exercise?: ExerciseType; exercises?: readonly ExerciseType[] } = {}) {
    this.solo = options.solo === true
    const error = validateNames(names,this.solo)
    if (error) throw new Error(error)
    if (hats.length !== names.length || hats.some(hat => !isHatId(hat))) throw new Error('请选择有效的帽子。')
    this.knowledge = options.knowledgeChallenge ? new KnowledgeTurns() : null
    if (options.partyId) this.partyId = options.partyId
    const exercises = this.solo ? [options.exercise ?? 'squat'] : options.exercises ?? names.map(() => 'squat' as const)
    if (exercises.length !== names.length || !exercises.every(isExercise)) throw new Error('请选择每位玩家的运动。')
    this.players = names.map((name, index) => ({ id: `player-${index + 1}`, name: name.trim(), counts: PARTY_LEVELS.map(() => 0), hat: hats[index], exerciseType: exercises[index] }))
    this.queue = this.players.map(player => player.id)
    this.currentId = this.queue[0]
  }
  checkpoint() {
    return structuredClone({ version: 1, ...(this.solo ? {solo:true,exercise:this.exercise} : {}), partyId: this.partyId, players: this.players, levelIndex: this.levelIndex,
      completedLevels: this.completedLevels, levelAttemptId: this.levelAttemptId, failedAttempts: this.failedAttempts,
      queue: this.queue, currentId: this.currentId, phase: this.phase, resumeTo: this.resumeTo,
      skipped: [...this.skipped], knowledge: this.knowledge?.export() })
  }
  static restore(raw: string, solo = false): PartySession {
    if (raw.length > 100000) throw Error('invalid_checkpoint')
    const v = JSON.parse(raw) as ReturnType<PartySession['checkpoint']>
    const exercise = solo ? v?.exercise ?? 'squat' : 'squat'
    if (!isExercise(exercise) || (!solo && v?.exercise !== undefined && v.exercise !== 'squat')) throw Error('invalid_checkpoint')
    const choice = (player: (typeof v.players)[number]) => player.exerciseType ?? exercise
    const validCounts = (player: (typeof v.players)[number]) => {
      if (!isExercise(choice(player)) || (solo && choice(player) !== exercise)) return false
      const targets = EXERCISES[choice(player)].targets
      return Array.isArray(player.counts) && player.counts.length === 3 && player.counts.every((c,i) => Number.isInteger(c) && c >= 0 && c <= targets[i])
    }
    if (!v || v.version !== 1 || typeof v.partyId !== 'string' || !/^[-a-zA-Z0-9]{12,80}$/.test(v.partyId) ||
      !Array.isArray(v.players) || (v.solo === true) !== solo || validateNames(v.players.map(p => p.name),solo) || !v.players.every((p,i) => p.id === `player-${i+1}` && isHatId(p.hat) && validCounts(p)) ||
      !Number.isInteger(v.levelIndex) || v.levelIndex < 0 || v.levelIndex > 2 ||
      !Number.isInteger(v.completedLevels) || v.completedLevels < 0 || v.completedLevels > v.levelIndex + 1 ||
      !Number.isInteger(v.levelAttemptId) || v.levelAttemptId < 1 || v.levelAttemptId > 10 ||
      !PHASES.includes(v.phase) || !['ready','levelWon','quizGenerating','quizAnswering','quizJudging','quizUncertain','quizUnavailable'].includes(v.resumeTo) || !v.knowledge ||
      !Array.isArray(v.failedAttempts) || v.failedAttempts.length > 30 || v.failedAttempts.some(a => !Number.isInteger(a.levelIndex) || a.levelIndex < 0 || a.levelIndex > 2 ||
        !Number.isInteger(a.levelAttemptId) || a.levelAttemptId < 1 || !Array.isArray(a.counts) || a.counts.length !== v.players.length || a.counts.some((c,i) => !Number.isInteger(c) || c < 0 || c > EXERCISES[choice(v.players[i])].targets[a.levelIndex]))) throw Error('invalid_checkpoint')
    const ids = v.players.map(p => p.id)
    if (!ids.includes(v.currentId) || !Array.isArray(v.queue) || new Set(v.queue).size !== v.queue.length ||
      v.queue.some(id => !ids.includes(id)) || !Array.isArray(v.skipped) || v.skipped.some(id => !ids.includes(id)) ||
      (!v.queue.length && !['levelWon','won','exited'].includes(v.phase))) throw Error('invalid_checkpoint')
    const game = new PartySession(v.players.map(p => p.name),v.players.map(p => p.hat),{knowledgeChallenge:true,partyId:v.partyId,solo,exercise,exercises:v.players.map(choice)})
    game.players = structuredClone(v.players.map(p=>({...p,exerciseType:choice(p)}))); game.levelIndex = v.levelIndex; game.completedLevels = v.completedLevels
    game.levelAttemptId = v.levelAttemptId; game.failedAttempts = structuredClone(v.failedAttempts)
    game.queue = [...v.queue]; game.currentId = v.currentId; game.skipped = new Set(v.skipped)
    game.knowledge!.restore(v.knowledge,c => c.partyId === v.partyId && PARTY_LEVELS.some(l => l.id === c.levelId) &&
      Number.isInteger(c.levelAttemptId) && c.levelAttemptId >= 1 && c.levelAttemptId <= 10 && ids.includes(c.playerId))
    if (game.players.some(p => p.counts.some((count,i) => i < v.levelIndex ? count !== game.target(p,i) : i > v.levelIndex && count !== 0)) ||
      (['levelWon','won'].includes(v.phase) && (v.completedLevels !== v.levelIndex+1 || game.players.some(p => p.counts[v.levelIndex] !== game.target(p) || !game.knowledge!.passed(game.quizContext(p.id))))) ||
      (v.phase === 'won' && v.levelIndex !== 2)) throw Error('invalid_checkpoint')
    game.phase = v.phase; game.resumeTo = v.resumeTo
    if (['active','preparing','ready','blocked'].includes(v.phase) || v.phase.startsWith('quiz')) {
      game.resumeTo = v.phase.startsWith('quiz') ? v.phase : 'ready'; game.phase = 'paused'
    }
    game.invalidate(-Infinity); game.message = '已恢复保存进度，摄像头未自动开启；继续前请确认当前玩家。'
    return game
  }
  pendingQuizOperation() {
    return this.phase.startsWith('quiz') ? this.knowledge?.pending(this.quizContext()) ?? null : null
  }
  snapshot(): PartySnapshot {
    const total = this.players.reduce((sum, player) => sum + player.counts[this.levelIndex], 0)
    const ready = this.gate.snapshot()
    const mixed = !this.solo && this.players.some(player => player.exerciseType !== 'squat')
    const levelTarget = this.players.reduce((sum,p)=>sum+this.target(p),0)
    const teamEnergy = this.players.reduce((sum,p)=>sum+p.counts[this.levelIndex]/this.target(p),0)/this.players.length
    // Reserve the last HP for the team strike, after the last required answer.
    const maxHp = mixed ? 100*this.players.length : levelTarget*this.level.damage
    const hp = mixed ? this.completedLevels > this.levelIndex ? 0 : Math.max(1,Math.ceil(maxHp*(1-.90*teamEnergy)-1e-9)) :
      Math.max(0,maxHp-total*this.level.damage)

    return { knowledgeChallenge: !!this.knowledge, levelAttemptId: this.levelAttemptId, quiz: this.knowledge?.snapshot(this.quizContext()) ?? null,
      failedAttempts: this.failedAttempts.map(a => ({ ...a, counts: [...a.counts] })), exercise:this.exercise, levelIndex:this.levelIndex, level:this.level, completedLevels:this.completedLevels,
      rewards:PARTY_LEVELS.slice(0,this.completedLevels).map(level => level.reward),
      teamTotal:this.players.reduce((sum,player) => sum+player.counts.reduce((a,b) => a+b,0),0),
      phase: this.phase, currentId: this.currentId, teamEnergy, teamCombos:this.solo?0:this.completedLevels, mixed, levelTarget,
      players: this.players.map(player => {
        const count = player.counts[this.levelIndex]
        const targetCount = this.target(player)
        const combo = EXERCISES[player.exerciseType].combo
        const passed = this.knowledge?.passed(this.quizContext(player.id))
        return {...player, counts:[...player.counts], count, targetCount, completionRate:count/targetCount,
          comboProgress:count%combo, comboCount:player.counts.reduce((sum,n)=>sum+Math.floor(n/combo),0),
          totalCount:player.counts.reduce((sum,n)=>sum+n,0),
          teamContribution:player.counts.reduce((sum,n,i)=>sum+n/this.target(player,i),0),
          quizStatus:!this.knowledge?'未开启':passed?'已通过':count===targetCount?'等待答题':'未触发',
          turnStatus:!this.queue.includes(player.id)?'已完成':player.id===this.currentId?'当前玩家':this.skipped.has(player.id)?'已延后':'等待上场'}
      }),
      queue: [...this.queue], total, hp, maxHp, attempt: this.attempt,
      digit: this.gate.digit, stableMs: Math.floor(ready.stableMs / 100) * 100,
      message: this.message, readyPhase: this.gate.phase }
  }
  private invalidate(now: number) {
    this.attempt++; this.repIndex = 0; this.cutoff = now
    this.awaitVacancy = false
    this.counter?.destroy(); this.counter = null; this.gate.stop()
  }
  prepare(now: number, automaticHandoff = false) {
    if (this.phase !== 'ready') return
    this.invalidate(now)
    const remaining = this.target(this.currentPlayer) - this.currentPlayer.counts[this.levelIndex]
    if (this.knowledge && remaining === 0) { this.enterQuiz(); return }
    this.counter = EXERCISES[this.exercise].create(this.currentId, remaining)
    this.awaitVacancy = automaticHandoff
    this.gate.prepare(); this.phase = 'preparing'
    this.message = automaticHandoff ? '换人时请先清空画面，或由下一位点击「我准备好了」。' : '等待当前玩家全身入镜，识别约 2 秒后自动倒计时。'
  }
  confirmHandoff() { this.awaitVacancy = false }
  cancel(now: number) {
    if (this.phase !== 'preparing') return
    this.invalidate(now); this.phase = 'ready'; this.message = '准备已取消，次数保留。'
  }
  next(now: number) {
    if (this.phase !== 'turnComplete') return
    this.invalidate(now); this.currentId = this.queue[0]; this.phase = 'ready'
    this.message = '下一位冒险者，请主动准备。'
    this.restoreDeferredQuiz()
  }
  skip(now: number) {
    if (this.solo) return
    if (!['ready', 'preparing', 'active', 'quizAnswering', 'quizUncertain', 'quizUnavailable'].includes(this.phase)) return
    this.invalidate(now)
    this.skipped.add(this.currentId)
    this.queue = [...this.queue.filter(id => id !== this.currentId), this.currentId]
    this.currentId = this.queue[0]
    const allSkipped = this.queue.every(id => this.skipped.has(id))
    this.phase = allSkipped ? 'blocked' : 'ready'
    this.message = allSkipped ? '本轮所有未完成玩家均已跳过，本关已暂停。' : '上一位进度保留，已排到本关队尾；下一位请准备。'
    if (!allSkipped) this.restoreDeferredQuiz()
  }
  pause(now: number) {
    if (!['ready', 'preparing', 'active', 'blocked', 'turnComplete', 'levelWon', 'quizGenerating', 'quizAnswering', 'quizJudging', 'quizUncertain', 'quizUnavailable'].includes(this.phase)) return
    this.resumeTo = this.phase === 'levelWon' || this.phase.startsWith('quiz') ? this.phase : 'ready'
    if (this.phase === 'turnComplete') this.currentId = this.queue[0]
    this.invalidate(now); this.phase = 'paused'
    this.message = '休息中，所有进度保留。摄像头可随时关闭。'
  }
  resume(now: number) {
    if (this.phase !== 'paused' && this.phase !== 'blocked') return
    const resumeTo = this.phase === 'blocked' ? 'ready' : this.resumeTo
    this.invalidate(now); this.skipped.clear(); this.phase = resumeTo
    this.message = resumeTo === 'levelWon' ? '本关已通关，可主动进入下一关。' : '进度已恢复，请当前玩家重新准备、入镜。'
    return this.restoreDeferredQuiz()
  }
  exit(now: number) {
    if (this.phase === 'won' || this.phase === 'exited') return
    this.invalidate(now); this.phase = 'exited'; this.message = '派对提前结束，未完成三关；已获奖励和实际贡献保留。'
  }
  nextLevel(now: number) {
    // This is a guarded transition, never a manual victory/HP button.
    if (this.phase !== 'levelWon' || this.levelIndex >= PARTY_LEVELS.length-1 ||
      this.completedLevels !== this.levelIndex+1 || this.players.some(player => player.counts[this.levelIndex] !== this.target(player) ||
        (this.knowledge && !this.knowledge.passed(this.quizContext(player.id))))) return
    this.invalidate(now); this.levelIndex++; this.levelAttemptId = 1; this.skipped.clear(); this.resumeTo='ready'
    this.queue=this.players.map(player => player.id); this.currentId=this.queue[0]; this.phase='ready'
    this.message=`${this.level.name}已开启，请当前玩家主动准备。`
  }
  // The token + monotonic local sequence prevent a delayed/duplicate event crossing players or attempts.
  acceptRep(attempt: number, index: number): boolean {
    if (this.phase !== 'active' || attempt !== this.attempt || index !== this.repIndex + 1) return false
    const player = this.players.find(value => value.id === this.currentId)!
    if (player.counts[this.levelIndex] >= this.target(player)) return false
    this.repIndex = index; player.counts[this.levelIndex]++; this.message = '成功！+1'
    if (player.counts[this.levelIndex] === this.target(player)) {
      this.invalidate(this.cutoff)
      if (this.knowledge) this.enterQuiz()
      else this.completePlayer()
    }
    return true
  }
  private completePlayer() {
    this.queue = this.queue.filter(id => id !== this.currentId)
    this.skipped.delete(this.currentId)
    if (!this.queue.length) this.completedLevels = this.levelIndex + 1
    this.phase = this.queue.length ? 'turnComplete' : this.levelIndex === PARTY_LEVELS.length - 1 ? 'won' : 'levelWon'
    this.message = this.queue.length ? '本回合完成，请下一位冒险者接棒。' : `${this.level.name}合作完成！获得${this.level.reward}。`
  }
  private quizContext(playerId = this.currentId): QuizContext {
    return { partyId: this.partyId, levelId: this.level.id, levelAttemptId: this.levelAttemptId, playerId }
  }
  private enterQuiz() {
    this.knowledge!.ensure(this.quizContext())
    this.phase = this.knowledge!.snapshot(this.quizContext())!.phase
    this.message = '动作目标已完成，计数暂停。进入知识挑战，无答题倒计时。'
  }
  private restoreDeferredQuiz() {
    if (!this.knowledge || ['blocked', 'levelWon', 'won', 'exited', 'levelFailed'].includes(this.phase)) return { ...NO_EFFECT }
    const player = this.players.find(p => p.id === this.currentId)!
    if (player.counts[this.levelIndex] !== this.target(player)) return { ...NO_EFFECT }
    this.enterQuiz()
    return this.applyQuizResult()
  }
  beginQuestion(): QuizOperation | null {
    if (!this.knowledge || !['quizGenerating', 'quizUnavailable'].includes(this.phase)) return null
    const op = this.knowledge.begin(this.quizContext())
    if (op) this.phase = 'quizGenerating'
    return op
  }
  submitAnswer(answer: string): QuizOperation | null {
    if (!this.knowledge || !['quizAnswering', 'quizUncertain', 'quizUnavailable'].includes(this.phase)) return null
    const op = this.knowledge.begin(this.quizContext(), answer)
    if (op) { this.phase = 'quizJudging'; this.message = 'AI正在判题，动作计数保持暂停。' }
    return op
  }
  receiveQuiz(op: QuizOperation, value: unknown) {
    if (!this.knowledge || ['exited', 'levelFailed', 'won', 'levelWon'].includes(this.phase) ||
      op.partyId !== this.partyId || op.levelId !== this.level.id || op.levelAttemptId !== this.levelAttemptId ||
      !this.knowledge.receive(op, value)) return { ...NO_EFFECT }
    // A paused request may finish, but no gameplay transition/effect happens until explicit resume.
    if (this.phase === 'paused' || op.playerId !== this.currentId) return { ...NO_EFFECT }
    this.phase = this.knowledge.snapshot(this.quizContext())!.phase
    this.message = this.phase === 'quizUnavailable' ? 'AI暂不可用，可有限重试或安全退出，不判失败。' :
      this.phase === 'quizUncertain' ? '无法可靠判断，请补充答案后重试；不会直接判负。' : '知识挑战中，动作计数暂停。'
    return this.applyQuizResult()
  }
  private applyQuizResult() {
    const result = this.knowledge?.consume(this.quizContext())
    if (!result) return { ...NO_EFFECT }
    if (result.verdict === 'incorrect') {
      this.phase = 'levelFailed'; this.message = '挑战失败：' + result.explanation
      this.invalidate(this.cutoff)
      return { ...NO_EFFECT }
    }
    this.completePlayer()
    return { ...NO_EFFECT, levelWon: !this.queue.length, won: this.phase === 'won' }
  }
  retryLevel(now: number) {
    if (!this.knowledge || this.phase !== 'levelFailed') return
    this.failedAttempts.push({ levelIndex: this.levelIndex, levelAttemptId: this.levelAttemptId,
      counts: this.players.map(p => p.counts[this.levelIndex]) })
    this.invalidate(now); this.levelAttemptId++; this.skipped.clear(); this.resumeTo = 'ready'
    for (const player of this.players) player.counts[this.levelIndex] = 0
    this.queue = this.players.map(p => p.id); this.currentId = this.queue[0]; this.phase = 'ready'
    this.message = '重新挑战本关，前关徽章保留；请主动准备。'
  }
  frame(frame: PoseFrame | null) {
    if (!['preparing', 'active'].includes(this.phase)) return NO_EFFECT
    if (frame && (!Number.isFinite(frame.timestamp) || frame.timestamp < this.cutoff)) return NO_EFFECT
    if (this.awaitVacancy) {
      if (frame?.personCount === 0) this.awaitVacancy = false
      this.message = '换人时请先清空画面，或由下一位点击「我准备好了」。'
      return NO_EFFECT
    }
    if (!this.solo && (frame?.personCount ?? 0) > 1) {
      this.counter?.process(null)
      if (this.phase === 'preparing') this.gate.interrupt('请只让当前玩家一人入镜')
      this.message = '请只让当前玩家一人入镜'
      return NO_EFFECT
    }
    if (this.phase === 'preparing') {
      const previousDigit = this.gate.digit
      const recognizer = this.counter!
      const sample = recognizer instanceof SquatRecognizer ? null : recognizer.process(frame)
      // Rope-free takeoff calibration must not reset the full-body countdown.
      const available = this.exercise !== 'jumping-jack' || recognizer.ready
      const result = this.gate.update(available ? frame : null)
      this.message = available ? this.gate.snapshot().reason : sample?.message ?? '请保持预备姿态。'
      if (result.start && frame) {
        if (recognizer instanceof SquatRecognizer) { recognizer.reset(); recognizer.seed(frame) }
        else if (recognizer instanceof RopeFreeJumpRecognizer) recognizer.beginCounting()
        this.cutoff = frame.timestamp; this.phase = 'active'; this.message = '挑战开始，'+EXERCISES[this.exercise].hint+'。'
      }
      return { attack: false, countdown: (this.gate.digit > 0 && this.gate.digit !== previousDigit) || result.start, won: false, levelWon: false }
    }
    const result = this.counter!.process(frame)
    this.message = result.message
    const attack = result.event?.playerId === this.currentId && result.event.exerciseType === this.exercise && this.acceptRep(this.attempt, this.repIndex + 1)
    return { attack, countdown: false, won: attack && this.phase === 'won', levelWon: attack && (this.phase === 'levelWon' || this.phase === 'won') }
  }
  check(now: number, hidden = false) {
    if (this.phase === 'preparing') {
      if (hidden) this.gate.interrupt('页面在后台，重新等待就位')
      else this.gate.stale(now)
      this.message = this.gate.snapshot().reason
    } else if (this.phase === 'active' && hidden) {
      if (this.counter instanceof SquatRecognizer) this.counter.interrupt('页面在后台，动作暂停；回到页面后重新站立。')
      else this.counter?.reset()
    }
  }
}
