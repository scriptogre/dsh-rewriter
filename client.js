window.__ModuleLoader__.load({
  id: '@local/dsh-rewriter',
  factory(require) {
    const { createElement: h, useState } = require('react')
    const { Button, Tooltip, IconQuoteOutlineRegular, IconSparkleRegular } = require('@deepseek-ai/dsh-client-ui-primitives/client')
    const locale = 'dsh-rewriter'
    const actions = 'conversation.chat.assistant-actions'
    const en = {
      version: 'Reply version', original: 'Original', rewritten: 'Rewritten', prompt: 'Rewrite prompt',
      loading: 'Loading prompt...', unavailable: 'Prompt settings are unavailable.',
      save: 'Save', saving: 'Saving...', saved: 'Saved', error: 'Could not save the prompt.',
    }

    function registerToggle({ slots, uiConversation }) {
      const { events } = uiConversation
      const step = events.entries().find(entry => entry.kind === 'assistant-step')
      if (!step?.buildLocationData) return
      const build = step.buildLocationData
      const sources = new WeakMap()
      const originals = new WeakSet()

      // DSH reads the same step for the reply and the native Copy action.
      function projectReply(context, ...args) {
        const data = build.call(step, context, ...args)
        const reply = data?.value.finalNode
        if (!reply?.messageId) return data
        const stream = context.state?.final?.event.data.stream
          ?? context.matches.findLast(match => match.event.type === 'assistant/message')?.event.data.stream
        const finish = stream?.findLast(record => record.chunk?.type === 'finish')?.chunk
        if (typeof finish?.dshRewriterOriginal !== 'string') return data
        sources.set(reply, finish)
        if (!originals.has(finish)) return data
        const blocks = data.value.blocks.map(block => block.kind === 'text'
          ? { ...block, text: finish.dshRewriterOriginal } : block)
        return { ...data, value: { ...data.value, blocks } }
      }

      function Toggle({ messageId, sessionId, useChat, t }) {
        const reply = useChat(chat => chat.legacy.nodes.findLast(node => node.messageId === messageId))
        const finish = sources.get(reply)
        if (!finish) return null
        function renderVersion(name, Icon) {
          const selected = originals.has(finish) === (name === 'original')
          function selectVersion() {
            if (selected) return
            if (name === 'original') originals.add(finish)
            else originals.delete(finish)
            uiConversation.binding(sessionId).rebuild()
          }
          return h(Tooltip, { label: t(name), side: 'bottom', openOnClick: true },
            h(Button, {
              size: 'sm', variant: selected ? 'primary' : 'toolbar',
              'aria-label': t(name), 'aria-pressed': selected, onClick: selectVersion,
              style: { width: 28, padding: 0 },
            }, h(Icon, { size: 16 })))
        }
        return h('div', { role: 'group', 'aria-label': t('version'), style: { display: 'flex' } },
          renderVersion('original', IconQuoteOutlineRegular),
          renderVersion('rewritten', IconSparkleRegular))
      }

      const remove = slots.register({ name: actions, id: 'rewriter-toggle', order: 15, locale }, Toggle)
      step.buildLocationData = projectReply
      events.refresh()
      return () => {
        remove()
        if (step.buildLocationData === projectReply) step.buildLocationData = build
        events.refresh()
      }
    }

    function PromptSettings({ view, form, t }) {
      const [draft, setDraft] = useState(null)
      const [status, setStatus] = useState(null)
      if (view === 'summary') return t('prompt')
      const state = form?.state
      if (state?.status !== 'ready') return h('p', { role: 'status' }, t(state?.status ?? 'unavailable'))
      const value = draft ?? state.value.prompt
      const readOnly = !state.writable || status === 'saving'
      async function save() {
        setStatus('saving')
        const op = { op: 'set', path: ['prompt'], value }
        const saved = await form.mutate([op], state.revision).catch(() => false)
        if (saved) setDraft(null)
        setStatus(saved ? 'saved' : 'error')
      }
      return h('div', null, t('prompt'),
        h('textarea', {
          rows: 14, value, readOnly, 'aria-label': t('prompt'),
          style: { display: 'block', width: '100%', boxSizing: 'border-box', marginBlock: 8,
            resize: 'vertical', color: 'inherit', background: 'transparent', font: 'inherit', lineHeight: 1.5 },
          onChange(event) { setDraft(event.target.value); setStatus(null) },
        }),
        h(Button, {
          variant: 'primary', size: 'sm', onClick: save,
          disabled: readOnly || !value.trim() || value === state.value.prompt,
        }, t(status === 'saving' || status === 'saved' ? status : 'save')),
        status === 'error' && h('span', { role: 'alert' }, t('error')))
    }

    return {
      inject: ['slots', 'uiConversation', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(locale, { en }))
        ctx.slots.inject(actions, () => registerToggle(ctx))
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config', key: '@local/dsh-rewriter#rewriter', locale,
        }, PromptSettings))
      },
    }
  },
})
