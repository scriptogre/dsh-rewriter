# Response rewriter

DSH rewrites final answers with the current model. The rewriter receives the latest user text and the answer. The model sees the rewrite on later turns.

1. Open **Plugins** in DSH.
2. Click **Add plugin**.
3. Enter `github:scriptogre/dsh-rewriter#main`.
4. Enable the plugin if it is not enabled.
5. Refresh the Web UI.

## Use

- Select the eye icon below an answer to switch between **Original** and **Rewritten**. The open eye marks the original.
- **Copy** uses the visible version. The TUI shows only the rewrite.
- Edit the prompt in **Plugins > Response rewriter > Configure**.

Requires DSH 0.3.0-rc.2.

## Evaluate rewrites

Edit [the cases](promptfooconfig.yaml). Promptfoo reads [the default prompt](prompt.md), not your saved DSH settings.
DeepSeek V4 Flash rewrites each answer with the current user message, as the plugin does. Only changed outputs go to Jev.

Use Node 24.15+ and set `DEEPSEEK_API_KEY` and `TYPESAFE_API_KEY` locally or in Actions secrets.

```sh
npx -y promptfoo@0.128.0 eval
npx -y promptfoo@0.128.0 view
```

Push a prompt, case, [judge](jev.mjs), or workflow change. Open **Actions > Rewrite eval**. Use public examples only.
Jev compares each candidate with the original and the saved `metadata.baseline` from the last accepted run.
It checks clarity, meaning, filler, added questions, and certainty. Exact checks still run on every reply.

One regression probability of 0.50 triggers review. At 0.80 it signals a likely regression. Both block the run.
After review, copy only accepted improvements into `metadata.baseline`. Never change the baseline just to clear a failure.
