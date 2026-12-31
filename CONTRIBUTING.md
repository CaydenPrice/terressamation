# Contributing to Terressamation

Thanks for helping make Terressamation better. This guide covers the basics: set up the app, make a focused change, run the checks, and open a pull request.

## Ground rules

- Be kind and specific. Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Report security problems privately. Follow [SECURITY.md](SECURITY.md); do not open a public issue for a vulnerability.
- One pull request should solve one problem. Small, clear changes are easier to review and ship.
- Keep the project free of paywalls, telemetry, tracking, and account requirements.
- By contributing, you agree that your contribution is licensed under the MIT License.

## Set up

Requires Node.js 20.19 or newer.

```bash
npm ci
npm run dev     # Studio on :3000, API on :3001
```

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the editor, API, engine, and store fit together.

## Make a change

- **Node or catalog change:** update `shared/types.ts` and `shared/catalog.ts`. Add the icon to both `src/builder/FlowNode.tsx` and `src/components/home/icons.tsx`; the contract tests check this. Add engine behavior in `server/engine.ts` with tests in `tests/engine.test.ts`.
- **API change:** update `server/app.ts`, the typed client in `src/lib/api.ts`, and `docs/API.md` when the public `/api/v1` surface changes. Add or update `tests/api.test.ts`.
- **Builder or page change:** keep keyboard access, visible focus, labels, and the existing warm paper design language. Check desktop and narrow widths.
- **Import/export change:** add a round-trip test and verify that secrets never appear in exported files (`tests/n8n.test.ts`).
- **Template change:** templates must run with Demo AI and pass `tests/template-quality.test.ts` and `tests/contracts.test.ts`.

## Run the checks

```bash
npm run typecheck
npm test
npm run build
npm run check      # all of the above plus a production smoke test
```

`npm run check` is the required gate for pull requests. It writes a summary to `.logs/self-check.json`.

## Pull requests

A good pull request:

1. Explains the problem and the change in a few plain sentences.
2. Notes which checks you ran and anything you could not verify.
3. Includes tests for new engine, API, store, or import/export behavior.
4. Updates docs or screenshots when behavior or UI changes.
5. Avoids unrelated refactors and dependency upgrades.

Use the pull request template and keep commits focused. Maintainers may ask for changes or close stale pull requests.

## Reporting bugs and requesting features

Use the issue forms:

- **Bug report:** steps to reproduce, expected result, actual result, and environment (OS, Node version, browser, how you run Terressamation).
- **Feature request:** the job you want to get done, what you tried, and which n8n or automation behavior it relates to.

Check [docs/FEATURES.md](docs/FEATURES.md) and [docs/ROADMAP.md](docs/ROADMAP.md) first. If an item is already listed as planned, add your use case to the discussion instead of opening a duplicate.

## Good first contributions

- Add a new template that runs well with Demo AI.
- Improve a node's help text, error message, or empty state.
- Add a test for an uncovered edge case in the engine or expression evaluator.
- Improve an n8n import mapping and add a fixture.
- Fix a docs typo or add a deployment example.

## License

Terressamation is released under the [MIT License](LICENSE).
