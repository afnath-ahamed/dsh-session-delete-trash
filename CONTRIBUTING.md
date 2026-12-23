# Contributing

Thanks for helping. This plugin moves and deletes session data, so the bar for
changes is a little higher than for a purely cosmetic plugin: a regression here
can lose a conversation.

## Before you start

- **Open an issue first for anything non-trivial.** It is easier to agree on a
  direction than to rework a large pull request.
- Small fixes (typos, a broken link, an obvious bug with a one-line fix) can go
  straight to a pull request.

## Development setup

The package has **no runtime dependencies**. Node 24 or newer is all you need.

```bash
git clone https://github.com/afnath-ahamed/dsh-session-delete-trash.git
cd dsh-session-delete-trash
npm test
```

To try your checkout inside a real Harness, link it into a profile and restart:

```bash
dsh plugin --profile <profile> add link:<absolute-path-to-this-repo>
```

Restart DSH afterwards — the client bundle is served at startup.

## The test suites

```bash
npm test       # unit + integration
npm run check  # syntax-check both entry points
npm run verify # test + check + packaging dry run, run this before a PR
```

`test/unit` covers pure logic (ids, paths, journal, trash store, family
grouping) and the client rendering modules. `test/integration` drives the real
route handlers and service against a filesystem.

**Every test builds its own temporary `DSH_HOME`** via `test/helpers.mjs`. Do
not write tests that read or write a real `$DSH_HOME`, and do not add fixtures
that depend on sessions existing on the developer's machine.

### Adding a test

Put pure-logic tests in `test/unit`, and anything that touches the filesystem or
a route handler in `test/integration`. Use the helpers rather than rolling your
own temp directory, so cleanup stays consistent.

### Regression tests

A bug fix should come with a test that **fails before the fix and passes after**
it. Say so in the pull request. A test that passes both ways is not a
regression test.

## Code layout

| Path | Role |
|---|---|
| `src/index.js` | Host half: service, routes, journal, trash store. **One file by design** — see below. |
| `src/client.js` | Client half: menu entries, confirmation dialog, trash page. |
| `locale/en.json`, `locale/zh.json` | UI strings. |
| `cordis.patch.yml` | Bundle patch applied by `dsh plugin add`. |

**`src/index.js` is deliberately a single module.** The plugin ships as a
bundle, so DSH imports this file before the window appears. Splitting it back
into many ES modules adds a fixed resolution-and-link cost per module that
dominated the plugin's own startup work — the split version measured 10.252 ms
of cold import against 5.563 ms merged. If you need to add code, add it to this
file rather than introducing a new module, and keep the internal exports that
the tests import.

## Style

- Plain ES modules, no build step, no transpiler. Node 24 features are fine.
- No runtime dependencies. Adding one needs a clear justification in the issue.
- Comments explain **why**, not what. If a line is subtle, say what breaks
  without it.
- Match the surrounding formatting. There is no formatter to run.

## Safety rules for pull requests

These are not negotiable, because violating them can destroy user data:

- **Never** make permanent delete the default action. Move-to-trash stays the
  default, and purge stays behind a second confirmation.
- **Never** bypass the activity gate. If a session, subagent, job or schedule is
  active, the operation must refuse and write nothing.
- **Never** weaken path validation. Session ids are validated and encoded with
  DSH's own path-segment encoding before any filesystem use, and the resolved
  directory is re-checked immediately before a rename.
- **Never** silently swallow a failed verification. If the post-move check
  cannot prove the source is gone and the entry is present, that is an error.
- Keep new routes on the authenticated Connection channel
  (`ctx.connection.fetch.register`) under `/api/dsh-session-delete-trash/*`.
  Do not add anonymous web routes.

If your change touches any of the above, explain in the pull request why the
existing guarantee still holds.

## Pull requests

- One logical change per pull request.
- Describe **what was wrong** and **why this fixes it**, not just what changed.
- Note which platforms you tested on. Windows, Linux and macOS are not verified
  equally — say what you actually ran.
- Add an entry under `## Unreleased` in `CHANGELOG.md`. Write it for a user
  reading a release note, and say why the change was needed.
- `npm run verify` must pass.

## Reporting a bug

Include your DSH version, your OS, the plugin version, and the steps you took.
If a session failed to move or restore, say what the UI reported and whether
anything appears under `$DSH_HOME/plugin-data/dsh-session-delete-trash/`. Never
paste session contents or credentials.

For a security issue, follow [SECURITY.md](SECURITY.md) instead of opening a
public issue.
