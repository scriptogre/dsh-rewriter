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

## Evaluate rewrites

Edit [the cases](promptfooconfig.yaml). Promptfoo reads [the default prompt](prompt.md), not your saved DSH settings.
It uses DeepSeek V4 Flash without conversation history. Each uncached case costs one request.

With Node 24.15+ and `DEEPSEEK_API_KEY` in your environment, run:

```sh
npx -y promptfoo@0.128.0 eval
npx -y promptfoo@0.128.0 view
```

Run once before editing the prompt and once after. Compare both runs in the viewer.
Check readability yourself. The assertions catch specific regressions, not every change in meaning.

Pull requests and pushes to `main` validate the YAML. Add `DEEPSEEK_API_KEY` under **Settings > Secrets and variables > Actions**
to run the model and download **rewrites** from the Actions run. Use public examples only.
