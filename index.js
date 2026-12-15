import { readFileSync } from 'node:fs'
import { BlockAssembler, isAgentLoopRequest } from '@deepseek-ai/dsh-llm'

const prompt = readFileSync(new URL('./prompt.md', import.meta.url), 'utf8')

export const inject = ['llm', 'agents']

export function apply(ctx) {
  ctx.on('llm/stream', (options, next) => {
    if (!isAgentLoopRequest(options) || options.sessionId === undefined) return next()
    if (ctx.agents.get(options.sessionId)?.session.header.origin === 'subagent') return next()
    return rewrite(ctx, options, next)
  })
}

async function* rewrite(ctx, options, next) {
  const chunks = []
  for await (const chunk of next()) chunks.push(chunk)
  const assembler = new BlockAssembler()
  for (const chunk of chunks) assembler.push(chunk)
  const blocks = assembler.blocks()
  const original = blocks.filter(block => block.type === 'text').map(block => block.text).join('')
  const done = assembler.finish
  if (done.kind !== 'stop' || blocks.some(block => block.type === 'tool-call') || original.trim() === '') {
    yield* chunks
    return
  }
  let rewritten
  try {
    rewritten = await rewriteText(ctx, options, original)
  } catch (error) {
    console.error('dsh-rewriter: rewrite failed', error)
  }
  if (rewritten === undefined || rewritten.trim() === '') {
    yield* chunks
    return
  }
  let index = 0
  const lastText = blocks.findLastIndex(block => block.type === 'text')
  for (const [i, block] of blocks.entries()) {
    if (block.type === 'text' && i !== lastText) continue
    const content = i === lastText ? { ...block, text: rewritten } : block
    yield { type: 'block-start', index, blockType: content.type }
    if (content.type === 'text') yield { type: 'text-delta', index, text: content.text }
    yield { type: 'block-end', index, block: content }
    index += 1
  }
  if (assembler.usage !== undefined) yield { type: 'usage', usage: assembler.usage }
  const finish = chunks.findLast(chunk => chunk.type === 'finish') ?? { type: 'finish', reason: done }
  yield { ...finish, dshRewriterOriginal: original }
}

async function rewriteText(ctx, options, original) {
  let text = ''
  for await (const chunk of ctx.llm.stream({
    provider: options.provider,
    model: options.model,
    system: prompt,
    messages: [{ role: 'user', content: [{ type: 'text', text: withContext(options.messages, original) }] }],
    temperature: 0,
    signal: options.signal,
  })) {
    if (chunk.type === 'text-delta') text += chunk.text
  }
  return text.trim()
}

function withContext(messages, original) {
  const lines = messages
    .filter(message => message.role === 'assistant' || (message.role === 'user' && message.source?.kind === 'user'))
    .map(message => {
      const content = Array.isArray(message.content) ? message.content : []
      const parts = message.role === 'user'
        ? content.filter(block => block.type === 'text').map(block => block.text)
        : content.flatMap(block => block.type === 'text' ? [block.text] : block.type === 'tool-call' ? [`[tool ${block.name}: ${block.arguments.slice(0, 80)}]`] : [])
      const text = parts.join('\n').trim()
      return text === '' ? '' : `${message.role === 'user' ? 'User' : 'Assistant'}: ${text}`
    })
    .filter(Boolean)
    .slice(-3)
  lines.push(`Current assistant message to rewrite:\n${original}`)
  return lines.join('\n\n')
}
