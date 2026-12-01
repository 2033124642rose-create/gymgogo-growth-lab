// Local-only Ollama adapter. Native /api/generate protocol, no cloud secrets.
// Game prompts, validation, receipts and budgets stay in quiz-core.
const MAX_RESPONSE_BYTES = 32000

function extractJSON(text) {
  const cleaned = String(text ?? '').replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, '').trim()
  const fenced = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  const json = (fenced ? fenced[1] : cleaned).trim()
  if (!json) throw Error('model_format')
  try { return JSON.parse(json) } catch { throw Error('model_format') }
}

export async function ollamaGenerateJSON(config, input, { fetchImpl, signal }) {
  const system = input.messages.find(message => message.role === 'system')?.content ?? ''
  const prompt = input.messages.filter(message => message.role !== 'system').map(message => message.content).join('\n')
  const body = {
    model: config.model,
    prompt,
    system,
    stream: false,
    think: false,
    format: 'json',
    options: { temperature: input.temperature, num_predict: input.maxTokens },
  }

  const response = await fetchImpl(config.baseUrl + '/api/generate', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(body),
  })

  const reader = response.body?.getReader()
  if (!reader && response.ok) throw Error('model_format')
  let size = 0
  const chunks = []
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); throw Error('model_format') }
    chunks.push(Buffer.from(value))
  }

  let envelope
  try { envelope = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {
    if (response.ok) throw Error('model_format')
  }
  if (!response.ok) {
    const status = response.status
    if (status === 429) throw Object.assign(Error('model_busy'), { status })
    throw Object.assign(Error('model_unavailable'), { status })
  }
  if (!envelope || typeof envelope.response !== 'string') throw Error('model_format')
  return extractJSON(envelope.response)
}
