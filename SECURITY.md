# Security policy

## Supported versions

The latest published version receives fixes. Older versions are not patched —
upgrade first, then report.

| Version | Supported |
|---|---|
| 0.2.x | Yes |
| < 0.2.0 | No |

## Reporting a vulnerability

**Do not open a public issue for a security problem.**

Report it privately through GitHub:
[open a security advisory](https://github.com/afnath-ahamed/dsh-session-delete-trash/security/advisories/new).

Please include:

- What the issue is and what an attacker could do with it.
- The plugin version and your DSH version.
- Steps to reproduce, or a proof of concept if you have one.
- Whether the issue also affects DSH itself rather than this plugin.

You can expect an acknowledgement, an assessment of severity, and a fix in the
next release. Credit is given in the release notes unless you ask otherwise.

## What this plugin touches

Understanding the surface helps you judge whether something is a real issue.

**Filesystem.** The plugin only ever operates on:

- `$DSH_HOME/sessions/<encoded-id>/` — session directories it moves to trash.
- `$DSH_HOME/plugin-data/dsh-session-delete-trash/` — its own trash, journal
  and audit storage.

It does not read or write anywhere else. A bug that lets a crafted session id
escape these roots is a security issue.

**Network.** The plugin opens no outbound connections. It registers routes on
the **authenticated Connection fetch channel**
(`ctx.connection.fetch.register`) under `/api/dsh-session-delete-trash/*`. These
are not anonymous web routes: they are only reachable with the app's own
authenticated channel. It has no telemetry and sends nothing anywhere.

**Credentials.** The plugin never reads credentials, tokens, API keys or
provider configuration. It does not inspect session message contents; it moves
directories and measures their size.

**Dependencies.** The package has **no runtime dependencies**. Everything it
uses comes from Node's standard library or from DSH itself, which removes the
usual supply-chain risk of a transitive package being compromised.

## Guarantees a report may be judged against

These are intended invariants. Breaking one is a bug worth reporting:

- Permanent delete is never the default action and is always behind a second
  confirmation.
- An operation refuses, writing nothing, when a session, subagent, job or
  schedule in the family is still active.
- Session ids are validated and encoded with DSH's own path-segment encoding
  before any filesystem use, and the resolved directory is re-checked
  immediately before a rename.
- A move is journaled before it starts, so a crash cannot leave a half-moved
  family; the journal is replayed on startup.
- Uninstalling the plugin never deletes your data. Trash, journal and audit
  directories are left in place.

## Out of scope

- Issues that require an attacker to already control your `$DSH_HOME` or your
  user account.
- Data loss caused by deleting the trash directory yourself, or by running
  purge and then expecting the session back.
- Vulnerabilities in DeepSeek Harness itself. Report those to the Harness
  project; they are not fixable here.
