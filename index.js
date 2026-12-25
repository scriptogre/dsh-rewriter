import { readFileSync } from 'node:fs'
import { BlockAssembler, createUserMessage, isAgentLoopRequest } from '@deepseek-ai/dsh-llm'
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
      yield* pending.splice(0)
    }
    if (tool || (!pending.length && type !== 'text')) yield chunk
    else pending.push(chunk)
  }
  const finish = pending.at(-1)
  if (finish?.reason?.kind !== 'stop') return yield* pending
  const original = await readText(pending)
  if (!original.trim()) return yield* pending

  const { provider, model, signal, messages } = options
  let text
  try {
    const response = llm.stream({
      provider, model, signal, system: prompt.get(), temperature: 0,
      messages: [buildRequest(messages, original)],
    })
    text = (await readText(response)).trim()
  } catch (error) {
    console.warn('dsh-rewriter:', error?.code ?? 'rewrite failed')
  }
  if (!text || text === original) return yield* pending
  yield { type: 'text-delta', index: pending[0].index, text }
  for (const chunk of pending) if (chunk !== finish && getBlockType(chunk) !== 'text') yield chunk
  yield { ...finish, dshRewriterOriginal: original }
}

async function readText(stream) {
  const answer = new BlockAssembler()
  for await (const chunk of stream) answer.push(chunk)
  if (answer.finish.kind === 'error') throw answer.finish.error
  return answer.finish.kind === 'stop' ? extractTextContent(answer.blocks()) : ''
}

function buildRequest(messages, original) {
  const user = messages.findLast(message => message.role === 'user' && message.source?.kind === 'user')
  const question = user && extractTextContent(user.content).trim()
  const context = question ? `Current user message (context only):\n${question}\n\n` : ''
  const text = `${context}Current assistant message to rewrite:\n${original}`
  return createUserMessage({ source: { kind: 'dsh-rewriter' }, content: [{ type: 'text', text }] })
}
