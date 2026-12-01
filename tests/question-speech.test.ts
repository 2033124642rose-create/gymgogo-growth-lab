// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useQuestionSpeech } from '../src/party/useQuestionSpeech'

it('reads the exact question once, restarts on replay and stops when judging', () => {
  vi.useFakeTimers()
  const cancel = vi.fn()
  const speak = vi.fn()
  vi.stubGlobal('speechSynthesis', { cancel, speak, getVoices: () => [{ lang: 'zh-CN' }] })
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} })
  try {
    const question = { questionId: 'first', question: '为什么运动前要热身？' }
    const view = renderHook(({ active }) => useQuestionSpeech(question, active), { initialProps: { active: true } })
    act(() => vi.runAllTimers())
    expect(speak).toHaveBeenCalledTimes(1)
    expect(speak.mock.calls[0][0].text).toBe(question.question)
    act(() => view.result.current.replay())
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(speak).toHaveBeenCalledTimes(2)
    view.rerender({ active: false })
    expect(cancel).toHaveBeenCalledTimes(2)
    view.rerender({ active: true })
    act(() => vi.runAllTimers())
    expect(speak).toHaveBeenCalledTimes(2)
    view.unmount()
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
