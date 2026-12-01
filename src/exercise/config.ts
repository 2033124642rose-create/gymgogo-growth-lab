import { JumpingJackRecognizer } from './JumpingJackRecognizer'
import { RopeFreeJumpRecognizer } from './RopeFreeJumpRecognizer'
import { SquatRecognizer } from './SquatRecognizer'
import type { ExerciseRecognizer, ExerciseType } from './types'

interface ExerciseConfig {
  name: string
  targets: readonly [number, number, number]
  combo: number
  damage: number
  hint: string
  steps: readonly [string, string, string]
  create(playerId: string, target: number): ExerciseRecognizer
}

// The two jumping modes use initial targets and combo values pending device trials.
// Knowledge mode asks its one question when the same level target is reached.
export const EXERCISES: Record<ExerciseType, ExerciseConfig> = {
  squat: {name:'深蹲', targets:[2,3,4], combo:3, damage:10, hint:'明显下蹲后起立', steps:['自然站立','明显下蹲','重新起立'], create:(id,target)=>new SquatRecognizer(id,target)},
  'jumping-jack': {name:'开合跳', targets:[4,6,8], combo:4, damage:10, hint:'双脚打开并举起双手，再恢复闭合', steps:['双脚并拢、手放下','双脚打开、双手上举','恢复闭合'], create:id=>new JumpingJackRecognizer(id)},
  'rope-free-jump': {name:'无绳跳跃', targets:[8,12,16], combo:6, damage:10, hint:'双脚原地轻跳，落地后计数', steps:['双脚站稳','双脚原地轻跳','双脚落地'], create:id=>new RopeFreeJumpRecognizer(id)},
}
export function isExercise(value: unknown): value is ExerciseType {
  return typeof value === 'string' && Object.hasOwn(EXERCISES, value)
}
