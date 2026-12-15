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
  const assembler = new BlockAssembler()
  for await (const chunk of ctx.llm.stream({
    provider: options.provider,
    model: options.model,
    system: prompt,
    messages: [{ role: 'user', content: [{ type: 'text', text: withContext(options.messages, original) }] }],
    temperature: 0,
    signal: options.signal,
  })) assembler.push(chunk)
  return assembler.finish.kind === 'stop'
    ? assembler.blocks().filter(block => block.type === 'text').map(block => block.text).join('').trim()
    : ''
}

function withContext(messages, original) {
  const lines = messages
    .filter(message => (message.role === 'user' && message.source?.kind === 'user') || message.role === 'assistant')
    .map(renderMessage)
    .filter(Boolean)
    .slice(-3)
  lines.push(`Current assistant message to rewrite:\n${original}`)
  return lines.join('\n\n')
}

function renderMessage(message) {
  const content = Array.isArray(message.content) ? message.content : []
  if (message.role === 'user') {
    const text = content.filter(block => block.type === 'text').map(block => block.text).join('')
    return text.trim() === '' ? '' : `User: ${text}`
  }
  const parts = []
  for (const block of content) {
    if (block.type === 'text') parts.push(block.text)
    if (block.type === 'tool-call') parts.push(`[tool ${block.name}: ${block.arguments.slice(0, 80)}]`)
  }
  return parts.length === 0 ? '' : `Assistant: ${parts.join('\n')}`
}
