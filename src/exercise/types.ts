import type { PoseFrame } from '../camera/pose'

export type ExerciseType = 'squat' | 'jumping-jack' | 'rope-free-jump'
export interface ExerciseEvent {
  playerId: string
  exerciseType: ExerciseType
  timestamp: number
  eventType: 'rep-completed'
  confidence?: number
}
export interface ExerciseSample { event: ExerciseEvent | null; message: string }
export interface ExerciseRecognizer {
  readonly playerId: string
  readonly exerciseType: ExerciseType
  readonly ready?: boolean
  process(frame: PoseFrame | null): ExerciseSample
  pause(): void
  resume(): void
  reset(): void
  destroy(): void
}
export function completed(playerId: string, exerciseType: ExerciseType, timestamp: number): ExerciseEvent {
  return { playerId, exerciseType, timestamp, eventType: 'rep-completed' }
}
