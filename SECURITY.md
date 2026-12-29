# Security Policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately through the repository’s
[Security Advisories](https://github.com/afnath-ahamed/dsh-session-delete-trash/security/advisories)
page. Select **Report a vulnerability**. Keep vulnerability details out of
public issues and discussions.

Include the plugin version, DeepSeek Harness version, operating system,
steps to reproduce, and observed impact. Remove session content, personal
information, and secrets from any examples or attachments.

The maintainer will review the report and follow up in the private thread.
Only the latest published version receives security fixes.

## Scope

DSH Session Delete Trash moves, restores, and permanently deletes DeepSeek
Harness sessions. Examples of issues in scope include the following.

- Unauthorized access to sessions, trash entries, or operation records.
- File operations outside the intended session or trash directories.
- Bypasses of activity checks that allow active sessions to be moved.
- Unintended permanent deletion or loss of related sessions during recovery.

Report issues affecting DeepSeek Harness alone to the Harness project.

## Design notes

- The plugin checks session paths and activity before moving sessions to trash.
- It reads session log headers to identify related sessions.
- Trash entries, operation journals, and audit logs are stored under
  `$DSH_HOME/plugin-data/dsh-session-delete-trash/`.
- On startup, the plugin uses the journal to attempt recovery of interrupted
  operations.
- The trash interface asks for confirmation before permanent deletion.
  Permanently deleted sessions cannot be restored through the plugin.
