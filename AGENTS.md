# Beepboop agent instructions

- Use PRs; create them without asking.
- Test changes with subagents before opening PRs.
- Address CodeRabbit and Codex reviews; check CodeRabbit's "Big if true" review 15 minutes after merge.
- Verify Cloudflare Workers Builds after merging to `master`; it deploys `beepboop.kjanat.dev` independently of GitHub Actions.
- Test meaningful behavior, including failure paths; eliminate redundant and slow tests.
- Preserve error causes and actionable context end-to-end.
- Recover only from known conditions; distinguish expected absence from failure.
- Preserve subprocess exit status/signal and relevant output; retain upstream error codes and messages.
- Redact secrets, not diagnostics.
- Use terminology from `docs/ubiquitous-language.md`.
- Use Effect; read `node_modules/effect/AGENTS.md` in full before writing Effect code, follow required links, and consult `node_modules/effect/src` as needed.
- Evolve CLI and server contracts together without old-client fallbacks.
- Retain stored-data decoders; keep warned deprecated aliases only for public configuration, CLI, action inputs/outputs and routes.
- Format from the root with `bunx @kjanat/fmt`.
- Do not maintain a changelog.
