import { useEffect, useRef, useState } from 'react'

type Result = { isFinal: boolean; length?: number; [index: number]: { transcript: string } }
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number
  onstart: (() => void) | null; onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: { resultIndex: number; results: ArrayLike<Result> }) => void) | null
  start(): void; abort(): void
}
type Constructor = new () => Recognition
export type VoiceMode = 'next' | 'final' | 'prepare' | 'resume' | 'handoff'
type Mode = VoiceMode | 'permission'
export type VoiceAction = VoiceMode

function constructorForBrowser() {
  const browser = window as Window & { SpeechRecognition?: Constructor; webkitSpeechRecognition?: Constructor }
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition
}

export function voiceCommand(value: string, mode: Mode) {
  const cleaned = value.replace(/[\s，。！？、,.!?]/g, '').replace(/^(?:请|帮我|我想|我要)(?:进入)?/u,'').replace(/(?:吧|一下|谢谢)$/u,'')
  if (/不要|别|不想|不能|不准备|没有|还没|不知道/.test(cleaned)) return
  if (mode === 'prepare' && ['准备挑战','开始挑战','开始游戏','准备开始'].includes(cleaned)) return 'prepare'
  if (mode === 'resume' && ['继续挑战','恢复挑战','恢复游戏','继续游戏'].includes(cleaned)) return 'resume'
  if (mode === 'handoff' && ['我准备好了','准备好了','我好了'].includes(cleaned)) return 'handoff'
  if (mode === 'next' && ['下一关', '继续冒险', '开始下一关', '开启下一关', '进入下一关', '下一关卡'].includes(cleaned)) return 'next'
  if (mode === 'final' && ['查看结算', '结束挑战'].includes(cleaned)) return 'final'
}

export function listen(mode: Mode, onText: (text: string, final: boolean) => boolean, notice: (text: string) => void, ready?: () => void) {
  const BrowserRecognition = constructorForBrowser()
  if (!BrowserRecognition) {
    notice('此浏览器不支持语音识别，请使用按钮和键盘。')
    return () => {}
  }
  let stopped = false
  let current: Recognition | null = null
  let retries = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function detach() {
    const recognition = current
    current = null
    if (!recognition) return
    recognition.onstart = recognition.onend = recognition.onerror = recognition.onresult = null
    try { recognition.abort() } catch { /* recognizer already stopped */ }
  }
  function stop() {
    stopped = true
    clearTimeout(timer)
    detach()
  }
  function retry() {
    detach()
    if (stopped) return
    if (mode === 'permission' || retries >= 2) {
      stop()
      notice('语音聆听已结束，请点击「重新聆听语音指令」或使用按钮。')
      return
    }
    retries++
    notice('未收到指令，正在重新聆听…')
    timer = setTimeout(start, 400)
  }
  function start() {
    if (stopped) return
    const recognition = new BrowserRecognition!()
    current = recognition
    recognition.lang = 'zh-CN'
    recognition.interimResults = mode !== 'permission'
    recognition.maxAlternatives = 3
    recognition.continuous = mode !== 'permission'
    recognition.onstart = () => {
      if (mode === 'permission') { stop(); ready?.() }
      else notice('正在聆听，请说当前页面的操作指令。')
    }
    recognition.onerror = event => {
      if (event.error === 'no-speech' && mode !== 'permission') { retry(); return }
      stop()
      const denied = ['not-allowed', 'service-not-allowed'].includes(event.error)
      notice(denied ? '麦克风权限未授权，请在浏览器设置中授权或手动操作。' :
        event.error === 'network' ? '浏览器语音服务连接失败，请检查网络或手动操作。' :
        event.error === 'audio-capture' ? '麦克风不可用，请检查设备或其他应用是否占用。' :
        '语音识别暂不可用，请重新聆听或手动操作。')
    }
    recognition.onend = retry
    recognition.onresult = event => {
      for (let index = event.resultIndex; index < event.results.length && !stopped; index++) {
        const result = event.results[index]
        const alternatives = Array.from({length:Math.min(result.length ?? 1,3)},(_,i)=>result[i]?.transcript ?? '')
        const text = alternatives.find(value=>voiceCommand(value,mode)) ?? alternatives[0]
        if (!result.isFinal) { notice('正在识别：'+alternatives[0]); continue }
        if (onText(text, true)) { stop(); return }
        notice('听到「'+text+'」，未匹配当前操作，请按页面提示说指令。')
      }
    }
    try { recognition.start() } catch {
      stop()
      notice('无法启动语音识别，请点击重新聆听或手动操作。')
    }
  }
  start()
  return stop
}

export function useVoiceActions(mode: VoiceMode | null, action: (command: VoiceAction) => void) {
  const [enabled, setEnabled] = useState(false)
  const [notice, setNotice] = useState('')
  const stopProbe = useRef<() => void>(() => {})
  const stopCommand = useRef<() => void>(() => {})
  const actionRef = useRef(action)
  actionRef.current = action
  useEffect(() => () => stopProbe.current(), [])
  function startCommand() {
    stopCommand.current()
    if (!enabled || !mode) { setNotice('当前阶段未聆听'); return }
    setNotice('正在启动麦克风…')
    stopCommand.current = listen(mode, (value, final) => {
      const command = final && voiceCommand(value, mode)
      if (!command) return false
      actionRef.current(command)
      setNotice('')
      return true
    }, setNotice)
  }
  useEffect(() => {
    startCommand()
    return () => stopCommand.current()
  }, [enabled, mode])
  function toggle(active: boolean) {
    stopProbe.current()
    stopCommand.current()
    setNotice('')
    setEnabled(false)
    if (active) {
      stopProbe.current = listen('permission', () => false, setNotice, () => {
        setEnabled(true)
        setNotice('语音操作已开启。')
      })
    }
  }
  return { enabled, notice, toggle, startCommand }
}
