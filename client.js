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

    function patch(events) {
      const definition = events.entries().find(candidate => candidate.kind === 'assistant-step')
      if (definition === undefined || patched.has(definition)) return
      patched.add(definition)
      const build = definition.buildViewNode
      definition.buildViewNode = context => {
        const node = build.call(definition, context)
        if (node === undefined || node === null) return node
        const messageId = node.data?.finalNode?.messageId
        const original = findOriginal(context)
        if (messageId === undefined || original === undefined) return node
        const rewrite = node.data.blocks.filter(block => block.kind === 'text').map(block => block.text).join('')
        let state = states.get(messageId)
        if (state === undefined) {
          state = { original, rewrite, showing: false }
          states.set(messageId, state)
          notify()
        }
        if (!state.showing) return node
        const blocks = node.data.blocks.map(block => block.kind === 'text' ? { ...block, text: original } : block)
        return { ...node, data: { ...node.data, blocks } }
      }
    }

    function ToggleAction({ messageId }) {
      useVersion()
      const state = states.get(messageId)
      if (state === undefined) return null
      const label = state.showing ? 'Show rewritten response' : 'Show original response'
      return h('button', {
        type: 'button',
        title: label,
        'aria-label': label,
        'aria-pressed': state.showing,
        onClick: () => {
          state.showing = !state.showing
          notify()
          refresh()
        },
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          height: '28px',
          padding: '0 8px',
          border: '0.5px solid var(--dsw-alias-border-l2)',
          borderRadius: 'var(--dsw-radius-sm)',
          background: 'transparent',
          color: 'var(--dsw-alias-label-tertiary)',
          font: 'inherit',
          cursor: 'pointer',
        },
      },
      h('svg', { width: 14, height: 14, 'data-icon': 'dsw-icon-compare-split-outline-regular', 'aria-hidden': true },
        h('use', { href: '#dsw-icon-compare-split-outline-regular' })),
      state.showing ? 'Rewritten' : 'Original')
    }

    function patchClipboard() {
      const clipboard = navigator.clipboard
      if (clipboard?.writeText === undefined) return
      const write = clipboard.writeText
      clipboard.writeText = function (text) {
        for (const state of states.values()) {
          if (state.showing && text === state.rewrite) {
            text = state.original
            break
          }
        }
        return write.call(clipboard, text)
      }
      return () => { clipboard.writeText = write }
    }

    function PromptSettings({ view, form }) {
      const [draft, setDraft] = React.useState('')
      const [saving, setSaving] = React.useState(false)
      const [message, setMessage] = React.useState('')
      React.useEffect(() => {
        if (form?.state.status === 'ready') setDraft(String(form.state.value?.prompt ?? ''))
      }, [form?.state.status, form?.state.value?.prompt])
      if (view === 'summary') return 'Edit the rewrite prompt.'
      if (view !== 'page' || form === undefined || form.state.status !== 'ready') return null
      const save = async () => {
        setSaving(true)
        setMessage('')
        try {
          const accepted = await form.mutate([{ op: 'set', path: ['prompt'], value: draft }], form.state.revision)
          setMessage(accepted ? 'Saved.' : 'The change was not accepted.')
        } catch {
          setMessage('The prompt could not be saved.')
        } finally {
          setSaving(false)
        }
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
        h('p', { style: { margin: 0, fontSize: '12px', color: 'var(--dsw-alias-label-tertiary)' } },
          'Used as the system prompt for each final-answer rewrite.'),
        h('label', { htmlFor: 'dsh-rewriter-prompt', style: { fontSize: '13px', fontWeight: 500 } }, 'Rewrite prompt'),
        h('textarea', {
          id: 'dsh-rewriter-prompt',
          value: draft,
          rows: 12,
          disabled: saving || form.state.writable === false,
          onChange: event => setDraft(event.target.value),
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
            disabled: saving || draft.trim() === '' || form.state.writable === false,
            onClick: save,
            style: {
              height: '32px',
              padding: '0 12px',
              border: 0,
              borderRadius: 'var(--dsw-radius-md)',
              background: 'var(--dsw-alias-button-primary-fill)',
              color: 'var(--dsw-alias-label-primary-foreground)',
              font: 'inherit',
              cursor: 'pointer',
            },
          }, saving ? 'Saving...' : 'Save prompt'),
          message === '' ? null : h('span', { role: 'status', style: { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary)' } }, message)))
    }

    return {
      inject: ['slots', 'uiConversation'],
      apply(ctx) {
        const events = ctx.uiConversation.events
        const activate = () => patch(events)
        activate()
        ctx.effect(() => events.subscribe(activate))
        ctx.effect(patchClipboard)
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
