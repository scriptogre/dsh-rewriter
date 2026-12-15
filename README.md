# Response rewriter

DSH rewrites final answers with the current model. The model sees the rewrite on later turns.

1. Open **Plugins** in DSH.
2. Click **Add plugin**.
3. Enter `github:scriptogre/dsh-rewriter#rewriter`.
4. Enable the plugin if it is not enabled.
5. Refresh the Web UI.

## Use

- Select the eye control below a rewritten answer to switch between **Rewritten** and **Original**.
- **Copy** uses the visible version. The TUI shows only the rewrite.
- Edit the prompt in **Plugins > Response rewriter > Configure**.

Requires DSH 0.3.0-rc.2.
