window.__ModuleLoader__.load({
  id: '@local/dsh-rewriter',
  factory(require) {
    const { createElement: h, useState } = require('react')
    const locale = 'dsh-rewriter'
    const actions = 'conversation.chat.assistant-actions'
    const en = {
      original: 'Show original', rewritten: 'Show rewritten', viewing: 'Original', rewrittenView: 'Rewritten', prompt: 'Rewrite prompt',
      loading: 'Loading prompt...', unavailable: 'Prompt settings are unavailable.',
      save: 'Save prompt', saving: 'Saving...', saved: 'Saved.', error: 'Could not save the prompt.',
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
        const replies = useChat(chat => chat.legacy.nodes)
        const finish = sources.get(replies.findLast(node => node.messageId === messageId))
        if (!finish) return null
        const showing = originals.has(finish)
        function toggle() {
          if (showing) originals.delete(finish)
          else originals.add(finish)
          uiConversation.binding(sessionId).rebuild()
        }
        const icon = showing ? 'dsw-icon-eye-outline-regular' : 'dsw-icon-eye-off-outline-regular'
        return [h('button', {
          key: 'toggle', type: 'button', className: 'rewriter-toggle', onClick: toggle, 'aria-pressed': showing,
          'data-original': showing, 'aria-label': t('original'), 'data-hint': t(showing ? 'rewritten' : 'original'),
        }, h('svg', { 'data-icon': icon, 'aria-hidden': true }, h('use', { href: `#${icon}` }))),
        h('span', { key: 'viewing', className: 'rewriter-view', 'data-original': showing, role: 'status' },
          t(showing ? 'viewing' : 'rewrittenView'))]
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
      return h('div', { className: 'rewriter-settings' },
        h('label', null, t('prompt'), h('textarea', {
          rows: 16, value, readOnly,
          onChange(event) { setDraft(event.target.value); setStatus(null) },
        })),
        h('button', {
          type: 'button', disabled: readOnly || !value.trim() || value === state.value.prompt, onClick: save,
        }, t(status === 'saving' ? 'saving' : 'save')),
        status && status !== 'saving' && h('span', { role: status === 'error' ? 'alert' : 'status' }, t(status)))
    }

    function installStyles() {
      const style = document.createElement('style')
      style.textContent = `
        .rewriter-toggle { position: relative; display: inline-flex; justify-content: center; padding: 6px;
          width: calc(28px + var(--dsh-content-font-delta, 0px)); height: 100%; box-sizing: border-box;
          border: 0; border-radius: var(--dsw-radius-sm); cursor: pointer;
          background: transparent; color: var(--dsw-alias-label-tertiary) }
        .rewriter-toggle svg { width: 100%; height: 100% }
        @media (hover: hover) { .rewriter-toggle:hover { background: var(--dsw-alias-interactive-bg-hover);
          color: var(--dsw-alias-label-secondary) } }
        .rewriter-toggle[data-original=true] { color: var(--dsw-alias-state-business-primary) }
        .rewriter-view { color: var(--dsw-alias-label-secondary); font-size: 13px; white-space: nowrap }
        .rewriter-view[data-original=true] { color: var(--dsw-alias-state-business-primary) }
        .rewriter-toggle:is(:focus-visible, :hover)::after { content: attr(data-hint); position: absolute;
          top: calc(100% + 4px); z-index: 100; width: max-content; pointer-events: none; padding: 3px 7px;
          border-radius: var(--dsw-radius-sm); font-size: 13px; line-height: 20px; background: var(--dsw-alias-tooltip-bg);
          color: var(--dsw-alias-tooltip-label) }
        .rewriter-settings { font-size: 13px }
        .rewriter-settings textarea { display: block; width: 100%; resize: vertical; box-sizing: border-box;
          margin: 10px 0; padding: 8px; border: 1px solid var(--dsw-alias-border-l2); background: transparent;
          color: inherit; font: inherit; line-height: 1.5; border-radius: var(--dsw-radius-md) }
        .rewriter-settings button { margin-right: 10px; padding: 8px 12px; border: 0; border-radius: var(--dsw-radius-md);
          background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); cursor: pointer }
        .rewriter-settings button:disabled { opacity: .5; cursor: default }
        .rewriter-settings [role=alert] { color: var(--dsw-alias-state-error-primary) }`
      document.head.append(style)
      return () => style.remove()
    }

    return {
      inject: ['slots', 'uiConversation', 'locale'],
      apply(ctx) {
        ctx.effect(installStyles)
        ctx.effect(() => ctx.locale.register(locale, { en }))
        ctx.slots.inject(actions, () => registerToggle(ctx))
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config', key: '@local/dsh-rewriter#rewriter', locale,
        }, PromptSettings))
      },
    }
  },
})
