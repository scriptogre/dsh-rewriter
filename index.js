import { readFileSync } from 'node:fs'
import { BlockAssembler, isAgentLoopRequest } from '@deepseek-ai/dsh-llm'
import z from '@deepseek-ai/schemastery'

const defaultPrompt = readFileSync(new URL('./prompt.md', import.meta.url), 'utf8')

export const Config = z.object({
  prompt: z.string().default(defaultPrompt).volatile(),
})

export const inject = ['llm', 'agents']

export function apply(ctx, config) {
  ctx.inject(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
  })
  const prompt = config.prompt
  ctx.on('llm/stream', (options, next) => {
    if (!isAgentLoopRequest(options)) return next()
    if (ctx.agents.get(options.sessionId)?.session.header.origin === 'subagent') return next()
    return rewrite(ctx, options, next, prompt)
  })
}

async function* rewrite(ctx, options, next, prompt) {
  const chunks = []
  for await (const chunk of next()) chunks.push(chunk)
  const assembler = new BlockAssembler()
  for (const chunk of chunks) assembler.push(chunk)
  const blocks = assembler.blocks()
  const original = blocks.filter(block => block.type === 'text').map(block => block.text).join('')
  const done = assembler.finish
  if (done.kind !== 'stop' || blocks.some(block => block.type === 'tool-call') || !original.trim()) return yield* chunks
  let rewritten
  try {
    rewritten = await rewriteText(ctx, options, original, prompt)
  } catch (error) {
    console.error('dsh-rewriter: rewrite failed', error)
  }
  if (!rewritten?.trim()) return yield* chunks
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

async function rewriteText(ctx, options, original, prompt) {
  let text = ''
  for await (const chunk of ctx.llm.stream({
    provider: options.provider,
    model: options.model,
    system: prompt.get(),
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
      const parts = message.role === 'user'
        ? message.content.filter(block => block.type === 'text').map(block => block.text)
        : message.content.flatMap(block => block.type === 'text' ? [block.text] : block.type === 'tool-call' ? [`[tool ${block.name}: ${block.arguments.slice(0, 80)}]`] : [])
      const text = parts.join('\n').trim()
      return text === '' ? '' : `${message.role === 'user' ? 'User' : 'Assistant'}: ${text}`
    })
    .filter(Boolean)
    .slice(-3)
  lines.push(`Current assistant message to rewrite:\n${original}`)
  return lines.join('\n\n')
}
