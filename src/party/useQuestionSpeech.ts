import { useCallback, useEffect, useRef, useState } from 'react'

export function useQuestionSpeech(question: {questionId: string; question: string} | null | undefined, active: boolean) {
  const [notice, setNotice] = useState('')
  const playing = useRef<SpeechSynthesisUtterance | null>(null)
  const announced = useRef<string | null>(null)
  const id = question?.questionId
  const text = question?.question
  const stop = useCallback(() => {
    if (!playing.current) return
    playing.current = null
    window.speechSynthesis.cancel()
  }, [])
  const play = useCallback(() => {
    stop()
    const synth = window.speechSynthesis
    const voices = synth?.getVoices().filter(voice => /^zh(?:$|[-_](?:CN|Hans)(?:$|[-_]))/i.test(voice.lang))
    const voice = voices?.find(item => item.localService) ?? voices?.[0]
    if (!voice || typeof SpeechSynthesisUtterance === 'undefined' || !text) {
      setNotice('没有可用的普通话语音，可以阅读题目并输入答案。')
      return false
    }
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = 'zh-CN'
    utterance.rate = 0.92
    utterance.onend = () => { if (playing.current === utterance) playing.current = null }
    utterance.onerror = () => {
      if (playing.current !== utterance) return
      playing.current = null
      setNotice('播报未能完成，可以点击「重新播报」或阅读题目。')
    }
    playing.current = utterance
    setNotice('')
    try { synth.speak(utterance) } catch { utterance.onerror?.({} as SpeechSynthesisErrorEvent) }
    return true
  }, [stop, text])

  useEffect(() => {
    if (!active || !id) return
    function announce() {
      if (announced.current !== id && play()) announced.current = id!
    }
    const timer = window.setTimeout(announce, 0)
    const synth = window.speechSynthesis
    synth?.addEventListener?.('voiceschanged', announce)
    return () => {
      window.clearTimeout(timer)
      synth?.removeEventListener?.('voiceschanged', announce)
      stop()
    }
  }, [active, id, play, stop])

  return { notice, stop, replay: () => { if (active && id && play()) announced.current = id } }
}
