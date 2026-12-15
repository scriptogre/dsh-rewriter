window.__ModuleLoader__.load({
  id: '@local/dsh-rewriter',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const states = new Map()
    const patched = new WeakSet()
    const listeners = new Set()
    let version = 0
    let refresh = () => {}

    const toggleStyle = `
      .dsh-rewriter-toggle { display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 8px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; cursor: pointer; }
      .dsh-rewriter-toggle:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
      .dsh-rewriter-toggle:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
    `

    const notify = () => {
      version += 1
      for (const listener of listeners) listener()
    }
    const subscribe = listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
    const useVersion = () => React.useSyncExternalStore(subscribe, () => version)

    function findOriginal(context) {
      const stream = context.state?.final?.event?.data?.stream
      const record = stream?.findLast?.(record => record?.type === 'chunk'
        && record.chunk?.type === 'finish'
        && typeof record.chunk.dshRewriterOriginal === 'string')
      return record?.chunk.dshRewriterOriginal
    }

    function patchDefinition(events, kind, apply) {
      const definition = events.entries().find(candidate => candidate.kind === kind)
      if (definition === undefined || patched.has(definition)) return
      patched.add(definition)
      const build = definition.buildViewNode
      definition.buildViewNode = context => {
        const node = build.call(definition, context)
        return node === undefined || node === null ? node : apply(node, context)
      }
    }

    function patch(events) {
      patchDefinition(events, 'assistant-step', (node, context) => {
        const messageId = node.data?.finalNode?.messageId
        const original = findOriginal(context)
        if (messageId === undefined || original === undefined) return node
        let state = states.get(messageId)
        if (state === undefined) {
          state = { original, showing: false }
          states.set(messageId, state)
          notify()
        }
        if (!state.showing) return node
        const blocks = node.data.blocks.map(block => block.kind === 'text' ? { ...block, text: original } : block)
        return { ...node, data: { ...node.data, blocks } }
      })
      patchDefinition(events, 'turn-tail', node => {
        const closing = node.data?.closing
        const state = states.get(closing?.finalNode?.messageId)
        if (state === undefined || closing === undefined || !state.showing) return node
        const blocks = closing.blocks.map(block => block.kind === 'text' ? { ...block, text: state.original } : block)
        return { ...node, data: { ...node.data, closing: { ...closing, blocks } } }
      })
    }

    function ToggleAction({ messageId }) {
      useVersion()
      const state = states.get(messageId)
      if (state === undefined) return null
      const label = state.showing ? 'Show rewritten' : 'Show original'
      return h(React.Fragment, null,
        h('style', null, toggleStyle),
        h('button', {
          type: 'button',
          title: label,
          'aria-label': label,
          className: 'dsh-rewriter-toggle',
          onClick: () => {
            state.showing = !state.showing
            notify()
            refresh()
          },
        },
        h('svg', { width: 14, height: 14, 'data-icon': 'dsw-icon-compare-split-outline-regular', 'aria-hidden': true },
          h('use', { href: '#dsw-icon-compare-split-outline-regular' })),
        label))
    }

    function PromptSettings({ view, form }) {
      const [draft, setDraft] = React.useState('')
      const [saving, setSaving] = React.useState(false)
      const [message, setMessage] = React.useState(null)
      React.useEffect(() => {
        if (form?.state.status === 'ready') setDraft(String(form.state.value?.prompt ?? ''))
      }, [form?.state.status, form?.state.value?.prompt])
      if (view === 'summary') return 'Edit the rewrite prompt.'
      if (view !== 'page') return null
      if (form === undefined || form.state.status !== 'ready') {
        return h('p', { role: 'status', style: { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary)' } },
          form?.state.status === 'loading' ? 'Loading the prompt...' : 'Prompt settings are unavailable.')
      }
      const current = String(form.state.value?.prompt ?? '')
      const saveDisabled = saving || draft.trim() === '' || draft === current || form.state.writable === false
      const save = async () => {
        setSaving(true)
        setMessage(null)
        try {
          const accepted = await form.mutate([{ op: 'set', path: ['prompt'], value: draft }], form.state.revision)
          setMessage(accepted ? { error: false, text: 'Saved.' } : { error: true, text: 'The change was not accepted.' })
        } catch {
          setMessage({ error: true, text: 'The prompt could not be saved.' })
        } finally {
          setSaving(false)
        }
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
        h('label', { htmlFor: 'dsh-rewriter-prompt', style: { fontSize: '13px', fontWeight: 500 } }, 'Rewrite prompt'),
        h('p', { style: { margin: 0, fontSize: '12px', color: 'var(--dsw-alias-label-tertiary)' } },
          'Used as the system prompt for each final-answer rewrite.'),
        h('textarea', {
          id: 'dsh-rewriter-prompt',
          value: draft,
          rows: 12,
          disabled: saving || form.state.writable === false,
          onChange: event => {
            setDraft(event.target.value)
            setMessage(null)
          },
          style: {
            width: '100%',
            boxSizing: 'border-box',
            resize: 'vertical',
            border: '0.5px solid var(--dsw-alias-border-l2)',
            borderRadius: 'var(--dsw-radius-md)',
            background: 'transparent',
            color: 'inherit',
            font: 'inherit',
            padding: '8px',
          },
        }),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
          h('button', {
            type: 'button',
            disabled: saveDisabled,
            onClick: save,
            style: {
              height: '32px',
              padding: '0 12px',
              border: 0,
              borderRadius: 'var(--dsw-radius-md)',
              background: 'var(--dsw-alias-button-primary-fill)',
              color: 'var(--dsw-alias-label-primary-foreground)',
              font: 'inherit',
              cursor: saveDisabled ? 'default' : 'pointer',
              opacity: saveDisabled ? 0.5 : 1,
            },
          }, saving ? 'Saving...' : 'Save prompt'),
          message === null ? null : h('span', {
            role: message.error ? 'alert' : 'status',
            style: { fontSize: '12px', color: message.error ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-tertiary)' },
          }, message.text)))
    }

    return {
      inject: ['slots', 'uiConversation'],
      apply(ctx) {
        const events = ctx.uiConversation.events
        const activate = () => patch(events)
        activate()
        ctx.effect(() => events.subscribe(activate))
        refresh = () => {
          const dispose = events.register({
            kind: 'dsh-rewriter-refresh',
            target: 'chat',
            match: () => null,
            buildViewNode: () => null,
          })
          dispose()
        }
        refresh()
        ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
          name: 'conversation.chat.assistant-actions',
          id: 'rewriter-toggle',
          order: 15,
        }, ToggleAction))
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: '@local/dsh-rewriter#rewriter',
        }, PromptSettings))
      },
    }
  },
})
