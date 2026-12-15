window.__ModuleLoader__.load({
  id: '@local/dsh-rewriter',
  factory(require) {
    const React = require('react')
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
        if (!states.has(messageId)) {
          states.set(messageId, false)
          notify()
        }
        if (!states.get(messageId)) return node
        const blocks = node.data.blocks.map(block => block.kind === 'text' ? { ...block, text: original } : block)
        return { ...node, data: { ...node.data, blocks } }
      }
    }

    function ToggleAction({ messageId }) {
      useVersion()
      if (!states.has(messageId)) return null
      const original = states.get(messageId)
      const label = original ? 'Show rewritten response' : 'Show original response'
      return React.createElement('button', {
        type: 'button',
        title: label,
        'aria-label': label,
        'aria-pressed': original,
        onClick: () => {
          states.set(messageId, !original)
          notify()
          refresh()
        },
        style: {
          background: 'none',
          border: 0,
          padding: '0 4px',
          color: 'inherit',
          font: 'inherit',
          fontSize: '12px',
          height: '28px',
          cursor: 'pointer',
        },
      }, original ? 'Rewritten' : 'Original')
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
      },
    }
  },
})
