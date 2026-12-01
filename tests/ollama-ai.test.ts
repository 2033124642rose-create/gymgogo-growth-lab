// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { createAIClient } from '../server/ai/client.mjs'
import { resolveAIConfig } from '../server/ai/config.mjs'
import { createQuizService } from '../server/quiz.mjs'

const env = {
  AI_PROVIDER: 'ollama',
  AI_BASE_URL: 'http://127.0.0.1:5174/api/ollama',
  AI_MODEL: 'qwen3.5:9b',
}
const input = {
  messages: [
    { role: 'system' as const, content: '你是裁判。只输出JSON。' },
    { role: 'user' as const, content: '{"answer":"热身"}' },
  ],
  maxTokens: 400,
  temperature: 0.6,
}
const ollamaReply = (value: unknown) => new Response(JSON.stringify({
  model: 'qwen3.5:9b',
  response: JSON.stringify(value),
  done: true,
}))
const question = {
  question: '运动前热身的主要目的是什么？',
  referenceAnswer: '让身体逐渐进入运动状态。',
  keyPoints: ['活动关节'],
  explanation: '热身可以提高身体准备程度。',
  topic: 'warmup',
  difficulty: 1,
  answerability: 'clear',
}
const judgment = {
  verdict: 'correct',
  basis: 'matches_core',
  explanation: '回答抓住了热身的核心意思。',
  monsterReaction: '怪兽认输啦',
}

describe('local Ollama adapter (no real network)', () => {
  it('closed local Ollama parties do not exhaust the daily active-party limit',()=>{
    const service=createQuizService({env,localOwnKey:true,filename:path.resolve('.npm-cache/ollama-tests',randomUUID(),'state.json')})
    try {
      for(let i=0;i<11;i++){
        const p=service.createParty(1,'solo')
        expect(p.error).toBeUndefined()
        expect(service.sessionAction('close',p.partyId,p.token)).toEqual({closed:true})
      }
      for(let i=0;i<10;i++)expect(service.createParty(1,'solo').error).toBeUndefined()
      expect(service.createParty(1,'solo').error).toBe('party_limit')
    } finally {service.close()}
  })
  it.each([
    ['我不确定答案', judgment, 'uncertain', 1],
    ['不知道', judgment, 'uncertain', 1],
    [question.referenceAnswer, judgment, 'correct', 1],
    ['让身体冷下来', {...judgment, verdict:'incorrect', basis:'contradicts_core'}, 'incorrect', 2],
    ['让身体热起来', {...judgment, verdict:'uncertain'}, 'uncertain', 2],
    ['让身体热起来', {...judgment, explanation:'信息不足，应按uncertain处理'}, 'uncertain', 2],
    ['让身体热起来', {...judgment, basis:undefined}, 'judgment_format', 2],
    ['让身体热起来', {...judgment, explanation:undefined}, 'judgment_format', 2],
  ])('guards answer %s', async (answer, reply, expected, calls) => {
    const fetchImpl=vi.fn().mockResolvedValueOnce(ollamaReply(question)).mockResolvedValueOnce(ollamaReply(reply))
    const service=createQuizService({env,localOwnKey:true,fetchImpl,filename:path.resolve('.npm-cache/ollama-tests',randomUUID(),'state.json')})
    try {
      const party=service.createParty(1,'solo')
      const base={partyId:party.partyId,levelId:'slime-forest',levelAttemptId:1,playerId:'player-1'}
      const q=await service.evaluate({...base,operationId:1,kind:'question'},party.token)
      expect(q.receipt.label).toBe('本地 AI · Qwen3.5 9B')
      const result=await service.evaluate({...base,operationId:2,kind:'judge',questionId:q.questionId,answer},party.token)
      expect(result.verdict??result.error).toBe(expected)
      const advance=service.sessionAction('advance',party.partyId,party.token,base)
      expect(advance.error).toBe(expected==='correct'?undefined:'level_locked')
      expect(fetchImpl).toHaveBeenCalledTimes(calls)
    } finally {service.close()}
  })
  it('accepts loopback HTTP proxy and keeps the requested model', () => {
    expect(resolveAIConfig(env)).toMatchObject({
      ok: true,
      config: { provider: 'ollama', apiStyle: 'ollama', model: 'qwen3.5:9b', baseUrl: 'http://127.0.0.1:5174/api/ollama' },
    })
    expect(resolveAIConfig({ ...env, AI_MODEL: '' })).toMatchObject({ ok: false, error: 'ai_model' })
  })

  it.each([
    { AI_BASE_URL: 'https://127.0.0.1:11434' },
    { AI_BASE_URL: 'http://192.168.1.10:11434' },
    { AI_BASE_URL: 'http://user@127.0.0.1:11434' },
    { AI_BASE_URL: 'http://127.0.0.1:11434/?key=fixture' },
  ])('rejects non-loopback or unsafe local targets: %j', overrides => {
    expect(resolveAIConfig({ ...env, ...overrides })).toMatchObject({ ok: false, error: 'ai_base_url' })
  })

  it('uses native /api/generate with think=false and parses JSON response', async () => {
    const fetchImpl = vi.fn(async () => ollamaReply({ fixture: true }))
    const client = createAIClient({ env, fetchImpl })
    expect(client.status().ready).toBe(true)
    expect(await client.generateJSON(input)).toEqual({ fixture: true })
    const [url, options] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://127.0.0.1:5174/api/ollama/api/generate')
    expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' })
    const body = JSON.parse(String(options.body))
    expect(body).toMatchObject({ model: 'qwen3.5:9b', stream: false, think: false, format: 'json' })
    expect(body.system).toBe('你是裁判。只输出JSON。')
    expect(body.prompt).toBe('{"answer":"热身"}')
    expect(body.options).toMatchObject({ temperature: 0.6, num_predict: 400 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('strips residual think blocks and markdown fences before parsing', async () => {
    const text = '<think>忽略</think>\n```json\n{"ok":true}\n```'
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ response: text })))
    await expect(createAIClient({ env, fetchImpl }).generateJSON(input)).resolves.toEqual({ ok: true })
  })

  it.each(['not JSON', '```json\nnot JSON\n```', ''])('rejects malformed model text: %j', async responseText => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ response: responseText })))
    await expect(createAIClient({ env, fetchImpl }).generateJSON(input)).rejects.toThrow('model_format')
  })

  it('maps 429 to busy and other failures to unavailable without leaking body', async () => {
    for (const [status, message] of [[429, 'model_busy'], [500, 'model_unavailable'], [404, 'model_unavailable']] as const) {
      const fetchImpl = vi.fn(async () => new Response('private model text', { status }))
      await expect(createAIClient({ env, fetchImpl }).generateJSON(input)).rejects.toThrow(message)
    }
  })

  it('keeps the single-attempt timeout boundary', async () => {
    vi.useFakeTimers()
    try {
      const fetchImpl = vi.fn(() => new Promise<Response>(() => {}))
      const check = expect(createAIClient({ env, fetchImpl, timeoutMs: 40 }).generateJSON(input)).rejects.toThrow('model_timeout')
      await vi.advanceTimersByTimeAsync(40)
      await check
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    } finally { vi.useRealTimers() }
  })

  it('allows local loading past 12 seconds and stops at 90 seconds without retry',async()=>{
    vi.useFakeTimers()
    try {
      const fetchImpl=vi.fn(()=>new Promise<Response>(()=>{}))
      let settled=false
      const pending=createAIClient({env,fetchImpl}).generateJSON(input)
      const check=expect(pending.finally(()=>{settled=true})).rejects.toThrow('model_timeout')
      await vi.advanceTimersByTimeAsync(12000)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(78000)
      await check
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    } finally {vi.useRealTimers()}
  })

  it('runs question and judgment through the existing quiz service', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(ollamaReply(question))
      .mockResolvedValueOnce(ollamaReply(judgment))
    const filename = path.resolve('.npm-cache/ollama-tests', randomUUID(), 'state.json')
    const service = createQuizService({
      env: { ...env, GYMGO_QUIZ_ENABLED: 'true', QUIZ_MAX_LEVEL: '3' },
      localOwnKey: true, fetchImpl, filename, timeoutMs: 1000,
    })
    try {
      const party = service.createParty(2)
      expect(party.error).toBeUndefined()
      const op = (id: number, kind: string, extra: Record<string, unknown> = {}) => ({
        partyId: party.partyId, levelId: 'slime-forest', levelAttemptId: 1,
        playerId: 'player-1', operationId: id, kind, ...extra,
      })
      const asked = await service.evaluate(op(1, 'question'), party.token)
      expect(asked).toMatchObject({ source: 'ai', receipt: { model: 'qwen3.5:9b' } })
      const judged = await service.evaluate(op(2, 'judge', { questionId: asked.questionId, answer: '让身体热起来' }), party.token)
      expect(judged).toMatchObject({ verdict: 'correct', source: 'ai', receipt: { model: 'qwen3.5:9b' } })
      expect(fetchImpl).toHaveBeenCalledTimes(2)
      expect(String(fetchImpl.mock.calls[0][1].body)).toContain('"think":false')
    } finally { service.close() }
  })
})
