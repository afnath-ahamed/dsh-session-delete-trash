# Session delete trash

This plugin adds a recoverable delete to DeepSeek Harness.

Move-to-trash relocates the session directory into the plugin's own trash root
with an atomic rename on the same volume, records the move in a durable journal,
and hides the session from the sidebar. Restore reverses the move and verifies
the directory is back. Permanent delete is a separate, explicitly confirmed
action.

Safety properties:

- The host's `workspace/session-activity` waterfall decides whether anything is
  still running; a refused move writes nothing.
- A live session must be evicted from the in-memory store before its log moves;
  if eviction cannot be proven, the operation refuses.
- Every completed step has an undo record. A crash mid-operation is rolled back
  from the journal on the next startup.
- Paths are derived from persistence snapshots, must equal the encoded session
  id under `$DSH_HOME/sessions`, and are re-checked before and after the move.

Limitations in this release: no policy engine, no agent-facing tool, no
selective-scope deletion, no attachment garbage collection, and the UI is a
plain DOM modal rather than a settings page.