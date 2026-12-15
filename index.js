import { readFileSync } from 'node:fs'
import { BlockAssembler, isAgentLoopRequest } from '@deepseek-ai/dsh-llm'
import { extractTextContent } from '@deepseek-ai/dsh-llm/message'
import z from '@deepseek-ai/schemastery'

const defaultPrompt = readFileSync(new URL('./prompt.md', import.meta.url), 'utf8')
export const Config = z.object({ prompt: z.string().default(defaultPrompt).volatile() })
export const inject = ['llm', 'agents']

export function apply(ctx, { prompt }) {
  ctx.inject(['settings'], child => child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)))
  ctx.on('llm/stream', (options, next) => {
    if (!isAgentLoopRequest(options)) return next()
    if (ctx.agents.get(options.sessionId)?.session.header.origin === 'subagent') return next()
    return rewrite(next(), ctx.llm, options, prompt)
  })
}

function getBlockType(chunk) {
  return chunk.blockType ?? chunk.block?.type ?? chunk.type.replace(/-delta$/, '')
}

async function* rewrite(stream, llm, options, prompt) {
  // Stream reasoning and tool calls. Only hold a possible final answer.
  const pending = []
  let tool = false
  for await (const chunk of stream) {
    const type = getBlockType(chunk)
    if (!tool && type === 'tool-call') {
      tool = true
      yield* pending
      pending.length = 0
    }
    if (tool || (!pending.length && type !== 'text')) yield chunk
    else pending.push(chunk)
  }
  const finish = pending.at(-1)
  if (finish?.reason?.kind !== 'stop') return yield* pending
  const answer = new BlockAssembler()
  for (const chunk of pending) answer.push(chunk)
  const original = extractTextContent(answer.blocks())
  if (!original.trim()) return yield* pending

  const { provider, model, signal, messages } = options
  let text
  try {
    const result = new BlockAssembler()
    const request = { role: 'user', content: [{ type: 'text', text: buildRequest(messages, original) }] }
    const response = llm.stream({
      provider, model, signal, system: prompt.get(), messages: [request], temperature: 0, reasoningEffort: 'off',
    })
    for await (const chunk of response) result.push(chunk)
    if (result.finish.kind === 'stop') text = extractTextContent(result.blocks()).trim()
  } catch (error) {
    console.error('dsh-rewriter: rewrite failed', error)
  }
  if (!text || text === original) return yield* pending
  const { index } = pending[0]
  yield { type: 'block-start', index, blockType: 'text' }
  yield { type: 'text-delta', index, text }
  yield { type: 'block-end', index, block: { type: 'text', text } }
  for (const chunk of pending) if (chunk !== finish && getBlockType(chunk) !== 'text') yield chunk
  yield { ...finish, dshRewriterOriginal: original }
}

function buildRequest(messages, original) {
  const lines = [`Current assistant message to rewrite:\n${original}`]
  for (let i = messages.length - 1; i >= 0 && lines.length < 4; i--) {
    const { role, source, content } = messages[i]
    if (role !== 'assistant' && !(role === 'user' && source?.kind === 'user')) continue
    const parts = []
    for (const block of content) {
      if (block.type === 'text') parts.push(block.text)
      if (block.type === 'tool-call' && role === 'assistant') parts.push(`[tool ${block.name}: ${block.arguments.slice(0, 80)}]`)
    }
    const text = parts.join('\n').trim()
    if (text) lines.unshift(`${role === 'user' ? 'User' : 'Assistant'}: ${text}`)
  }
  return lines.join('\n\n')
}
