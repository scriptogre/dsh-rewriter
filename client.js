window.__ModuleLoader__.load({
  id: '@local/dsh-rewriter',
  factory(require) {
    const React = require('react')
    const originals = new Set()
    const showing = new Set()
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
      if (!Array.isArray(stream)) return undefined
      for (let index = stream.length - 1; index >= 0; index -= 1) {
        const record = stream[index]
        if (record?.type === 'chunk'
          && record.chunk?.type === 'finish'
          && typeof record.chunk.dshRewriterOriginal === 'string') {
          return record.chunk.dshRewriterOriginal
        }
      }
      return undefined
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
        if (!originals.has(messageId)) {
          originals.add(messageId)
          notify()
        }
        if (!showing.has(messageId)) return node
        const blocks = node.data.blocks.map(block => block.kind === 'text' ? { ...block, text: '' } : block)
        const lastText = blocks.findLastIndex(block => block.kind === 'text')
        if (lastText < 0) return node
        blocks[lastText] = { ...blocks[lastText], text: original }
        return { ...node, data: { ...node.data, blocks } }
      }
    }

    function ToggleAction({ messageId }) {
      useVersion()
      if (!originals.has(messageId)) return null
      const original = showing.has(messageId)
      const label = original ? 'Show rewritten response' : 'Show original response'
      return React.createElement('button', {
        type: 'button',
        title: label,
        'aria-label': label,
        'aria-pressed': original,
        onClick: () => {
          if (original) showing.delete(messageId)
          else showing.add(messageId)
          notify()
          refresh()
        },
        style: {
          background: 'none',
          border: 0,
          padding: '0 4px',
          color: 'var(--dsw-alias-text-secondary, currentColor)',
          font: 'inherit',
          fontSize: '12px',
          height: '28px',
          lineHeight: '28px',
          whiteSpace: 'nowrap',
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
            start: () => ({}),
            update: context => context.state,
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
