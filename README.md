# Response rewriter

A dead simple DSH plugin that rewrites assistant responses and adds a native original/rewrite toggle.

No more **unfiltered responses**.

1. Open **Plugins** in DSH.
2. Click **Add plugin**.
3. Enter `https://github.com/scriptogre/dsh-rewriter`.
4. Enable the plugin if it is not enabled.
5. Refresh the Web UI.

### **Notes:**
- The compare button appears in the assistant action row after a rewritten final answer.
- The native Copy button copies the version shown.
- The rewrite prompt is editable in **Plugins**, on the plugin row.
- The rewriter uses the current model.
- The TUI shows the rewritten answer without the toggle.
- The original stays in the assistant message stream. The model sees the rewrite.
- Requires DSH 0.3.0-rc.2.
