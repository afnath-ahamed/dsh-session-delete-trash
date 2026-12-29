/**
 * dsh-session-delete-trash — browser half.
 *
 * Registers a session context-menu entry (move to trash), a sidebar row plus
 * its main-panel page (the trash screen), and renders plain-DOM dialogs. All
 * state lives on the Host; this file only calls the plugin's authenticated
 * fetch routes.
 *
 * Loaded by the DSH Web client as a `dsh.client` web bundle through
 * `window.__ModuleLoader__.load`; the id must equal the package name.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-delete-trash',
  factory(require) {
    const API = '/api/dsh-session-delete-trash'

    const STYLE = [
      '.sesdel-trash-overlay{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;}',
      '.sesdel-trash-modal{min-width:360px;max-width:560px;max-height:80vh;overflow:auto;background:var(--dsw-alias-button-elevated-fill,#fff);color:var(--dsw-alias-label-primary,#1a1a1a);border:1px solid var(--dsw-alias-border-l,rgba(0,0,0,.08));border-radius:12px;padding:20px;box-shadow:0 12px 40px rgba(0,0,0,.28);}',
      '.sesdel-trash-mount{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;height:100%;}',
      '.sesdel-trash-page{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;height:100%;overflow-y:auto;box-sizing:border-box;padding:20px 24px 72px;color:var(--dsw-alias-label-primary,#1a1a1a);container-type:inline-size;container-name:sesdel-trash;}',
      '.sesdel-trash-pagehead{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 14px;}',
      '.sesdel-trash-pagehead .sesdel-trash-title{flex:1 1 auto;min-width:0;margin:0;font-size:17px;line-height:24px;}',
      '.sesdel-trash-pageactions{display:flex;align-items:center;gap:8px;flex:0 0 auto;margin-left:auto;}',
      '.sesdel-trash-pagebody{display:flex;flex-direction:column;flex:1 0 auto;}',
      '.sesdel-trash-title{font-size:16px;font-weight:600;margin:0 0 8px;}',
      '.sesdel-trash-body{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#555);margin:0;white-space:pre-wrap;word-break:break-word;}',
      '.sesdel-trash-error{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary,#d92d20);margin:8px 0 0;white-space:pre-wrap;}',
      '.sesdel-trash-footer{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-top:18px;padding-top:14px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.25));}',
      '.sesdel-trash-btn{min-width:76px;height:30px;padding:0 12px;border-radius:8px;font-size:13px;cursor:pointer;border:1px solid var(--dsw-alias-border-l,rgba(9,9,11,.2));background:transparent;color:inherit;}',
      '.sesdel-trash-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));}',
      '.sesdel-trash-btn:disabled{opacity:.55;cursor:default;}',
      '.sesdel-trash-btn-primary{background:var(--dsw-alias-state-business-primary,#2f6fed);border-color:transparent;color:var(--dsw-alias-label-primary-inverted,#fff);}',
      '.sesdel-trash-btn-primary:hover{background:var(--dsw-alias-state-business-primary,#2f6fed);filter:brightness(1.08);}',
      '.sesdel-trash-btn-danger,.sesdel-trash-btn-danger:hover{background:#d92d20;border-color:#d92d20;color:#fff;}',
      '.sesdel-trash-btn-danger:hover{background:#b91c1c;border-color:#b91c1c;}',
      '.sesdel-trash-list{display:flex;flex-direction:column;gap:8px;margin-top:12px;}',
      '.sesdel-trash-project{display:flex;flex-direction:column;gap:8px;min-width:0;}',
      '.sesdel-trash-project + .sesdel-trash-project{margin-top:8px;}',
      '.sesdel-trash-project-header{display:flex;align-items:center;gap:8px;min-width:0;padding:2px 2px 0;}',
      '.sesdel-trash-project-icon{flex:0 0 16px;width:16px;height:16px;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary,#6b7280);}',
      '.sesdel-trash-project-identity{flex:1 1 auto;min-width:0;}',
      '.sesdel-trash-project-name{margin:0;font-size:13px;font-weight:600;line-height:18px;color:var(--dsw-alias-label-primary,#1a1a1a);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.sesdel-trash-project-path{font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10px;line-height:15px;color:var(--dsw-alias-label-secondary,#777);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.sesdel-trash-project-count{flex:0 0 auto;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary,#777);font-variant-numeric:tabular-nums;white-space:nowrap;}',
      '.sesdel-trash-family{border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:10px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));overflow:hidden;--sesdel-tag-w:78px;}',
      '.sesdel-trash-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 12px;}',
      '.sesdel-trash-row-icon{flex:0 0 32px;width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06));color:var(--dsw-alias-label-secondary,#888);}',
      '.sesdel-trash-row-info{flex:1 1 180px;min-width:0;font-size:12px;line-height:17px;}',
      '.sesdel-trash-row-title{flex:1 1 auto;min-width:0;font-weight:600;font-size:13px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.sesdel-trash-row-meta{line-height:16px;color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.sesdel-trash-unreadable{font-size:11px;line-height:16px;margin-top:2px;color:var(--dsw-alias-label-secondary,#888);}',
      '.sesdel-trash-idline,.sesdel-trash-child-id{display:flex;align-items:baseline;gap:6px;min-width:0;font-size:9px;line-height:14px;}',
      '.sesdel-trash-idline{padding:9px 12px 10px 56px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));line-height:16px;}',
      '.sesdel-trash-child-id{margin-left:17px;}',
      '.sesdel-trash-idline-label,.sesdel-trash-child-id-label{flex:0 0 auto;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#777);}',
      '.sesdel-trash-idline-value,.sesdel-trash-child-id-value{flex:1 1 auto;min-width:0;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10px;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#aaa);white-space:normal;overflow-wrap:anywhere;}',
      '.sesdel-trash-row-actions{display:grid;grid-template-columns:max-content max-content;justify-content:end;gap:6px;flex:0 0 auto;margin-left:auto;}',
      '.sesdel-trash-row-actions .sesdel-trash-btn{box-sizing:border-box;min-width:88px;width:auto;padding:0 14px;white-space:nowrap;}',
      /* Narrow panels: actions stay in the text column instead of wrapping right. */
      '@container sesdel-trash (max-width:520px){',
      '.sesdel-trash-row{display:grid;grid-template-columns:32px minmax(0,1fr);align-items:start;gap:8px 12px;}',
      '.sesdel-trash-row-icon{grid-column:1;grid-row:1;}',
      '.sesdel-trash-row-info{grid-column:2;grid-row:1;}',
      '.sesdel-trash-row-actions{grid-column:2;grid-row:2;display:flex;flex-wrap:wrap;justify-content:flex-start;gap:6px 8px;margin-left:0;min-width:0;}',
      '}',
      '.sesdel-trash-titleline{display:flex;align-items:baseline;gap:8px;min-width:0;}',
      '.sesdel-trash-family-count{flex:0 0 var(--sesdel-tag-w);width:var(--sesdel-tag-w);box-sizing:border-box;min-width:0;height:16px;padding:0 7px;border-radius:999px;font-size:9px;line-height:16px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:var(--dsw-alias-state-warn-tertiary,rgba(245,158,11,.14));color:var(--dsw-alias-state-warn-primary,#f59e0b);}',
      '.sesdel-trash-children{display:flex;flex-direction:column;gap:8px;padding:7px 12px 9px 56px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));}',
      '.sesdel-trash-child-item{display:flex;flex-direction:column;gap:1px;min-width:0;}',
      '.sesdel-trash-child{display:flex;align-items:baseline;gap:7px;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#999);}',
      '.sesdel-trash-child-branch{flex:0 0 10px;width:10px;text-align:center;opacity:.65;}',
      '.sesdel-trash-child-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.sesdel-trash-child-tag{flex:0 0 var(--sesdel-tag-w);width:var(--sesdel-tag-w);box-sizing:border-box;min-width:0;height:16px;padding:0;border-radius:999px;font-size:9px;line-height:16px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:var(--dsw-alias-state-warn-tertiary,rgba(245,158,11,.12));color:var(--dsw-alias-state-warn-primary,#f59e0b);}',
      '.sesdel-trash-child-size{flex:0 0 62px;width:62px;margin-left:0;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#888);}',
      '.sesdel-trash-summary{display:flex;justify-content:space-between;gap:12px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#666);margin:2px 0 2px;}',
      '.sesdel-trash-hint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#666);margin:0 0 12px;}',
      '.sesdel-trash-btn-quiet-danger{background:transparent;border-color:transparent;color:#f87171;}',
      '.sesdel-trash-btn-quiet-danger:hover{background:rgba(217,45,32,.12);border-color:rgba(217,45,32,.35);color:#fca5a5;}',
      '.sesdel-trash-empty{display:flex;flex-direction:column;align-items:center;text-align:center;gap:4px;padding:24px 12px 8px;}',
      '.sesdel-trash-empty-icon{width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.05);color:var(--dsw-alias-label-secondary,#888);margin-bottom:6px;}',
      '.sesdel-trash-empty-title{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary,#1a1a1a);}',
      '.sesdel-trash-empty-body{font-size:12px;line-height:18px;max-width:320px;color:var(--dsw-alias-label-secondary,#666);}',
      '.sesdel-trash-toolbar{display:flex;gap:8px;align-items:center;margin:0 0 8px;}',
      '.sesdel-trash-search{flex:1 1 auto;min-width:0;height:32px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.45));background:transparent;color:var(--dsw-alias-label-primary,inherit);font-size:13px;padding:0 10px;outline:none;}',
      '.sesdel-trash-search:focus{border-color:var(--dsw-alias-brand-primary,#2f6fed);}',
      '.sesdel-trash-search::placeholder{color:var(--dsw-alias-label-secondary,#777);}',
      '.sesdel-trash-sortwrap{position:relative;flex:0 0 auto;display:flex;align-items:center;}',
      '.sesdel-trash-select{appearance:none;-webkit-appearance:none;-moz-appearance:none;height:32px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.45));background-color:transparent;color:var(--dsw-alias-label-primary,inherit);font-size:12px;line-height:30px;padding:0 28px 0 10px;cursor:pointer;outline:none;}',
      '.sesdel-trash-select:hover{background-color:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.14));}',
      '.sesdel-trash-select:focus-visible{border-color:var(--dsw-alias-brand-primary,#2f6fed);box-shadow:0 0 0 2px rgba(47,111,237,.25);}',
      '.sesdel-trash-select option{background-color:var(--dsw-alias-bg-overlay,#2a2a2a);color:var(--dsw-alias-label-primary,#eee);}',
      '.sesdel-trash-chevron{position:absolute;right:11px;top:50%;width:6px;height:6px;margin-top:-4px;border-right:1.5px solid var(--dsw-alias-label-secondary,#94a3b8);border-bottom:1.5px solid var(--dsw-alias-label-secondary,#94a3b8);transform:rotate(45deg);pointer-events:none;}',
      '.sesdel-trash-filters{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 8px;}',
      '.sesdel-trash-chip{height:26px;padding:0 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.45));background:transparent;color:var(--dsw-alias-label-secondary,#777);font-size:12px;cursor:pointer;white-space:nowrap;}',
      '.sesdel-trash-chip:hover{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.14));}',
      '.sesdel-trash-chip-active{background:rgba(47,111,237,.18);border-color:var(--dsw-alias-brand-primary,#2f6fed);color:var(--dsw-alias-label-primary,#eee);font-weight:600;}',
      '.sesdel-trash-results{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary,#777);margin:0 0 6px;}',
      '.sesdel-trash-linkbtn{background:none;border:none;padding:0 2px;font-size:12px;color:#60a5fa;cursor:pointer;}',
      '.sesdel-trash-linkbtn:hover{text-decoration:underline;}',
      '.sesdel-trash-noresults{padding:14px 8px 6px;text-align:center;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#777);}',
      '.sesdel-trash-noresults-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary,#ddd);margin-bottom:2px;}',
      '.sesdel-trash-card{border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:10px;padding:14px 16px;margin:4px 0 14px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));}',
      '.sesdel-trash-eyebrow{font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#666);margin:0 0 4px;}',
      '.sesdel-trash-session{font-size:16px;font-weight:600;line-height:23px;color:var(--dsw-alias-label-primary,#1a1a1a);word-break:break-word;margin:0 0 2px;}',
      '.sesdel-trash-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.25));}',
      '.sesdel-trash-stat{min-width:0;}',
      '.sesdel-trash-stat-label{font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#777);margin-bottom:2px;}',
      '.sesdel-trash-stat-value{font-size:13px;font-weight:600;line-height:18px;color:var(--dsw-alias-label-primary,#eee);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.sesdel-trash-note{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#555);margin:0 0 12px;}',
      '.sesdel-trash-callout{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:10px;border:1px solid rgba(245,158,11,.35);background:rgba(245,158,11,.10);margin:0 0 4px;}',
      '.sesdel-trash-callout-icon{flex:0 0 18px;width:18px;height:18px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;line-height:1;color:#f59e0b;background:rgba(245,158,11,.18);margin-top:1px;}',
      '.sesdel-trash-callout-text{min-width:0;}',
      '.sesdel-trash-callout-title{font-size:12px;font-weight:600;line-height:18px;color:var(--dsw-alias-label-primary,#eee);margin:0 0 2px;}',
      '.sesdel-trash-callout-body{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#aaa);}',
      '.sesdel-trash-progress{display:flex;align-items:center;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#666);margin:0;}',
      '.sesdel-trash-spinner{display:inline-block;flex:0 0 auto;width:12px;height:12px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:sesdel-trash-spin .7s linear infinite;margin-right:8px;}',
      '@keyframes sesdel-trash-spin{to{transform:rotate(360deg);}}',
      '.sesdel-trash-skeleton{display:flex;flex-direction:column;gap:8px;margin-top:12px;}',
      '.sesdel-trash-skel-row{height:44px;border-radius:8px;border:1px solid var(--dsw-alias-border-l,rgba(0,0,0,.1));background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06));animation:sesdel-trash-pulse 1.2s ease-in-out infinite;}',
      '@keyframes sesdel-trash-pulse{0%,100%{opacity:.5}50%{opacity:1}}',
    ].join('\n')

    const LOCALE_NS = 'dshSessionDeleteTrash'

    // The trash page is a read-only view of durable host state, and sessions can
    // leave the list from anywhere — this plugin's own menu, another plugin, a
    // second window, or the CLI. The host announces `api-session/removed` inside
    // its own process, which never reaches a browser listener, so the page stays
    // correct by re-reading on a timer instead of trusting one mount-time read.
    const TRASH_POLL_MS = 3000
    /** Tries for a user action when a background read briefly holds the host lock. */
    const BUSY_RETRY_ATTEMPTS = 3
    /** First busy wait; each later attempt waits this many times longer. */
    const BUSY_RETRY_BACKOFF_MS = 200

    const DICT = {
      en: {
        menuDelete: 'Move session to trash…',
        delTitle: 'Move session to trash',
        measuring: 'Measuring the session…',
        sessionLabel: 'Session',
        statSize: 'Total size', statSessions: 'Sessions', statFiles: 'Files',
        delNote: count => count === 1
          ? 'This session moves to Trash and disappears from the sidebar. You can restore it from Trash, or with Undo right after.'
          : `These ${count} sessions move to Trash together. You can restore them from Trash, or with Undo right after.`,
        familyTitle: n => `Includes ${n} subagent ${n === 1 ? 'session' : 'sessions'}`,
        familyBody: 'Part of this session’s subagent family. Forks are not included and will stay in the sidebar.',
        cannotDelete: 'This session cannot be moved right now.',
        cancel: 'Cancel', close: 'Close', moveToTrash: 'Move to trash', tryAgain: 'Try again', undo: 'Undo', working: 'Working…',
        delDone: (title, bytes) => `“${title}” was moved to the trash (${bytes}).`,
        undoDone: title => `“${title}” was restored from the trash.`,
        restoredUngroupedTitle: 'Session restored under Ungrouped',
        restoredUngroupedBody: 'The session was restored, but its original project was removed from DSH, so it is now listed under Ungrouped. Recreate the project and attach the session to put it back in its group.',
        restoredProjectGoneBody: 'The session was restored, but its original project was removed from DSH and its folder no longer exists on disk. You’ll find the session under Ungrouped in the sidebar.',
        restoredFailedBody: 'The session was restored, but it could not be reattached to its project. You’ll find the session under Ungrouped in the sidebar.',
        restoredProjectLabel: 'Original project',
        projectPathLabel: 'Folder',
        reattachProject: 'Recreate project & attach',
        reattachDone: title => `Project “${title}” was recreated and the session was attached.`,
        trashTitle: 'Session trash',
        loading: 'Reading the trash…',
        trashSummary: (projects, groups, sessions, bytes) => groups === sessions
          ? `${projects} ${projects === 1 ? 'project' : 'projects'} · ${sessions} ${sessions === 1 ? 'session' : 'sessions'} · ${bytes}`
          : `${projects} ${projects === 1 ? 'project' : 'projects'} · ${groups} ${groups === 1 ? 'group' : 'groups'} · ${sessions} sessions · ${bytes}`,
        trashHint: 'Restore a session to bring it back to the sidebar. Deleting permanently cannot be undone.',
        trashMeta: (date, bytes) => `${date} · ${bytes}`,
        sessionIdLabel: 'ID',
        untitledSession: 'Untitled session',
        unknownProject: 'Unknown project',
        projectSessions: n => `${n} ${n === 1 ? 'session' : 'sessions'}`,
        subagentCount: n => `${n} subagent${n === 1 ? '' : 's'}`,
        subagentTag: 'Subagent',
        trashEmptyTitle: 'Trash is empty',
        trashEmptyBody: 'Sessions you move to trash will appear here, ready to restore.',
        searchPlaceholder: 'Search by title, session ID, or project…',
        sortLabel: 'Sort by',
        sortNewest: 'Newest first', sortOldest: 'Oldest first',
        sortLargest: 'Largest first', sortSmallest: 'Smallest first', sortTitle: 'Title A–Z',
        filterAll: 'All', filterToday: 'Today', filter7d: 'Last 7 days',
        filter30d: 'Older than 30 days', filterLarge: 'Large 1 MB+',
        showingCount: (shown, total) => `${shown} of ${total} shown`,
        clearFilters: 'Clear filters',
        noResultsTitle: 'No matching sessions',
        noResultsBody: 'Try a different search or filter.',
        restore: 'Restore', restoreAll: 'Restore all', cannotRestore: 'Cannot restore', deleteForever: 'Delete permanently', emptyTrash: 'Empty trash…',
        purgeTitle: 'Delete permanently',
        purgeBody: title => `Permanently delete “${title}” from the trash?\n\nThis cannot be undone.`,
        purgeFamilyBody: (title, n) => `Permanently delete “${title}” and its ${n} subagent ${n === 1 ? 'session' : 'sessions'} from the trash?\n\nThis cannot be undone.`,
        purgeAllBody: 'Permanently delete every session in the trash?\n\nThis cannot be undone.',
        purgeDone: n => `Permanently deleted ${n} session(s).`,
        errNetwork: 'Request failed (service unreachable).',
        errLive: 'This session is still running. Stop it first, then try again.',
        errFamily: 'A subagent in this session’s family is still running. Stop it first; nothing was deleted.',
        errBusy: 'Another session operation is running. Try again when it finishes.',
        errMissing: 'The session or trash entry was not found.',
        errPath: 'The session path failed validation; nothing was deleted.',
        errNotMaterialized: 'This session has no durable log yet; nothing was deleted.',
        errActivity: 'The host activity check is unavailable, so deletion is refused.',
        errUnreadable: 'This trash entry was recovered without its original path and cannot be restored automatically.',
        errProjectFolderMissing: 'The original project folder no longer exists on disk.',
        errWorkspaceUnavailable: 'The project workspace could not be created or updated. Try again.',
        errSessionOwned: 'This session already belongs to another project workspace, so nothing was changed.',
        errIo: 'A filesystem operation failed.',
        errUnknown: 'The operation failed.',
      },
      zh: {
        menuDelete: '移入回收站…',
        delTitle: '把会话移入回收站',
        measuring: '正在测量会话…',
        sessionLabel: '会话',
        statSize: '总大小', statSessions: '会话', statFiles: '文件',
        delNote: count => count === 1
          ? '该会话将移入回收站并从侧栏消失。可在回收站中恢复，或刚移动后点击「撤销」。'
          : `这 ${count} 个会话将一起移入回收站。可在回收站中恢复，或刚移动后点击「撤销」。`,
        familyTitle: n => `包含 ${n} 个子代理会话`,
        familyBody: '它们属于该会话的子代理家族，将一起移动；此对话的分支（fork）不受影响，会留在侧栏。',
        cannotDelete: '当前无法移动这个会话。',
        cancel: '取消', close: '关闭', moveToTrash: '移入回收站', tryAgain: '重试', undo: '撤销', working: '处理中…',
        delDone: (title, bytes) => `“${title}”已移入回收站（${bytes}）。`,
        undoDone: title => `“${title}”已从回收站恢复。`,
        restoredUngroupedTitle: '会话已恢复到“未分组”',
        restoredUngroupedBody: '会话已恢复，但原项目已从 DSH 中移除，因此现在列在“未分组”下。重建项目并关联会话，即可把它放回原来的分组。',
        restoredProjectGoneBody: '会话已恢复，但原项目已从 DSH 中移除，且其文件夹已不在磁盘上。可在侧栏的“未分组”下找到该会话。',
        restoredFailedBody: '会话已恢复，但无法重新关联到原项目。可在侧栏的“未分组”下找到该会话。',
        restoredProjectLabel: '原项目',
        projectPathLabel: '文件夹',
        reattachProject: '重建项目并关联',
        reattachDone: title => `已重建项目“${title}”并关联该会话。`,
        trashTitle: '会话回收站',
        loading: '正在读取回收站…',
        trashSummary: (projects, groups, sessions, bytes) => groups === sessions
          ? `${projects} 个项目 · ${sessions} 个会话 · ${bytes}`
          : `${projects} 个项目 · ${groups} 组 · ${sessions} 个会话 · ${bytes}`,
        trashHint: '恢复会把会话放回侧栏；彻底删除后无法撤销。',
        trashMeta: (date, bytes) => `${date} · ${bytes}`,
        sessionIdLabel: 'ID',
        untitledSession: '未命名会话',
        unknownProject: '未知项目',
        projectSessions: n => `${n} 个会话`,
        subagentCount: n => `${n} 个子代理`,
        subagentTag: '子代理',
        trashEmptyTitle: '回收站是空的',
        trashEmptyBody: '被移入回收站的会话会出现在这里，随时可以恢复。',
        searchPlaceholder: '按标题、会话 ID 或项目搜索…',
        sortLabel: '排序方式',
        sortNewest: '最新优先', sortOldest: '最旧优先',
        sortLargest: '最大优先', sortSmallest: '最小优先', sortTitle: '标题 A–Z',
        filterAll: '全部', filterToday: '今天', filter7d: '最近 7 天',
        filter30d: '超过 30 天', filterLarge: '大文件 1 MB+',
        showingCount: (shown, total) => `显示 ${shown} / ${total}`,
        clearFilters: '清除筛选',
        noResultsTitle: '没有匹配的会话',
        noResultsBody: '请尝试其他搜索词或筛选项。',
        restore: '恢复', restoreAll: '全部恢复', cannotRestore: '无法恢复', deleteForever: '彻底删除', emptyTrash: '清空回收站…',
        purgeTitle: '彻底删除',
        purgeBody: title => `从回收站永久删除“${title}”？\n\n此操作无法撤销。`,
        purgeFamilyBody: (title, n) => `永久删除“${title}”及其 ${n} 个子代理会话？\n\n此操作无法撤销。`,
        purgeAllBody: '永久删除回收站中的全部会话？\n\n此操作无法撤销。',
        purgeDone: n => `已永久删除 ${n} 个会话。`,
        errNetwork: '请求失败（服务不可达）。',
        errLive: '该会话仍在运行，请先停止后再试。',
        errFamily: '该会话家族中仍有子代理在运行，请先停止；没有删除任何内容。',
        errBusy: '另一个会话操作正在进行，请稍后再试。',
        errMissing: '未找到该会话或回收站条目。',
        errPath: '会话路径未通过校验；没有删除任何内容。',
        errNotMaterialized: '该会话还没有落盘日志；没有删除任何内容。',
        errActivity: '宿主的活动检查不可用，因此拒绝删除。',
        errUnreadable: '该回收站条目是在缺少原始路径的情况下恢复的，无法自动还原。',
        errProjectFolderMissing: '原始项目文件夹已不在磁盘上。',
        errWorkspaceUnavailable: '无法创建或更新项目工作区，请重试。',
        errSessionOwned: '该会话已属于另一个项目工作区，未做任何更改。',
        errIo: '文件系统操作失败。',
        errUnknown: '操作失败。',
      },
    }

    const ERROR_KEYS = {
      live: 'errLive',
      'family-protected': 'errFamily',
      busy: 'errBusy',
      'in-flight': 'errBusy',
      'not-found': 'errMissing',
      'path-refused': 'errPath',
      'not-materialized': 'errNotMaterialized',
      'activity-unavailable': 'errActivity',
      'unreadable': 'errUnreadable',
      'project-folder-missing': 'errProjectFolderMissing',
      'workspace-unavailable': 'errWorkspaceUnavailable',
      'session-owned': 'errSessionOwned',
      io: 'errIo',
    }

    function newOperationId() {
      let random = ''
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
          const bytes = new Uint8Array(8)
          crypto.getRandomValues(bytes)
          random = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
        }
      } catch { /* fall through */ }
      if (random === '') random = Math.random().toString(16).slice(2) + Date.now().toString(16)
      return `op_${Date.now().toString(36)}_${random}`
    }

    function formatBytes(bytes) {
      const value = Number(bytes) || 0
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
      if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
      return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`
    }

    // Entry fields come from a manifest on disk, so a hand-edited or older
    // file can hold a null, a number or an object where text is expected.
    // Only a string is text; anything else falls back to ''.
    function entryText(value) {
      return typeof value === 'string' ? value : ''
    }

    function formatDate(milliseconds) {
      try {
        return new Date(milliseconds).toLocaleString()
      } catch {
        return String(milliseconds)
      }
    }

    function sameSessionIdentifier(title, sessionId) {
      if (typeof title !== 'string' || typeof sessionId !== 'string') return false
      const normalize = value => value.trim().toLowerCase().replace(/^session-/, '')
      return title.trim() !== '' && normalize(title) === normalize(sessionId)
    }

    function domGlyph(paths) {
      const NS = 'http://www.w3.org/2000/svg'
      const svg = document.createElementNS(NS, 'svg')
      svg.setAttribute('viewBox', '0 0 16 16')
      svg.setAttribute('width', '16')
      svg.setAttribute('height', '16')
      svg.setAttribute('aria-hidden', 'true')
      for (const d of paths) {
        const path = document.createElementNS(NS, 'path')
        path.setAttribute('d', d)
        path.setAttribute('fill', 'none')
        path.setAttribute('stroke', 'currentColor')
        path.setAttribute('stroke-width', '1.3')
        path.setAttribute('stroke-linecap', 'round')
        path.setAttribute('stroke-linejoin', 'round')
        svg.appendChild(path)
      }
      return svg
    }

    // A cordis ctx exposes services as plain properties; `get` is the older
    // accessor. Either may be missing or throw, so every lookup is guarded and
    // an unavailable optional service must never take the whole plugin down.
    function readService(ctx, name) {
      try {
        if (ctx[name] !== undefined) return ctx[name]
      } catch { /* fall through to the accessor */ }
      try {
        return typeof ctx.get === 'function' ? ctx.get(name) : undefined
      } catch {
        return undefined
      }
    }

    function apply(ctx) {
      if (typeof document === 'undefined' || document.body === null) return
      const menus = readService(ctx, 'contextMenus')
      if (menus === undefined || menus === null) {
        console.error('[dsh-session-delete-trash] contextMenus service is unavailable; menu entries not registered')
        return
      }

      // The slot framework hands every registered entry a `t` bound to the
      // namespace the registration names, so that namespace has to exist for
      // the trash page's own texts. The dictionaries stay here in the bundle;
      // only the framework seat reads them through the locale service.
      const localeService = readService(ctx, 'locale')
      const hasLocaleService = localeService !== undefined && localeService !== null
        && typeof localeService.register === 'function'

      /**
       * Read the active language from the live locale service. DSH's snapshot
       * carries it in `active`; an older/simple host may hand back a string or
       * an object with `id`. Nothing is cached: the user can switch language
       * while the plugin is mounted.
       * @param {unknown} value - snapshot, id string, or nothing.
       * @returns {string} the active locale id, or '' when unavailable.
       */
      function localeIdFrom(value) {
        if (typeof value === 'string') return value
        if (value !== null && value !== undefined && typeof value === 'object') {
          if (typeof value.active === 'string') return value.active
          if (typeof value.id === 'string') return value.id
        }
        return ''
      }

      /** @returns {string} the host's active locale id, or '' when unreadable. */
      function activeLocaleId() {
        if (localeService === undefined || localeService === null) return ''
        try {
          if (typeof localeService.getLocale === 'function') {
            const id = localeIdFrom(localeService.getLocale())
            if (id !== '') return id
          }
        } catch { /* fall through to the snapshot accessor */ }
        try {
          return typeof localeService.getSnapshot === 'function' ? localeIdFrom(localeService.getSnapshot()) : ''
        } catch {
          return ''
        }
      }

      /**
       * The bundled dictionary for one locale id. Only the two baseline locales
       * ship; every other active language follows the same English fallback the
       * registered flat dictionaries use.
       * @param {string} localeId - active locale id.
       * @returns {object} the matching dictionary.
       */
      function dictionaryFor(localeId) {
        return String(localeId).toLowerCase().indexOf('zh') === 0 ? DICT.zh : DICT.en
      }
      // The registry stores dictionary values verbatim and `translate` hands
      // them straight back, so a non-string entry escapes as a non-string and
      // breaks every caller that treats a translation as text. Count-aware
      // copy is a function here, so only the plain strings are published.
      const stringDicts = {}
      for (const localeId of Object.keys(DICT)) {
        const strings = {}
        for (const key of Object.keys(DICT[localeId])) {
          const value = DICT[localeId][key]
          if (typeof value === 'string') strings[key] = value
        }
        stringDicts[localeId] = strings
      }
      if (hasLocaleService) {
        try {
          ctx.effect(() => localeService.register(LOCALE_NS, stringDicts), 'dsh-session-delete-trash: dictionaries')
        } catch (error) {
          console.error('[dsh-session-delete-trash] locale registration failed', error)
        }
      }
      const boundT = hasLocaleService && typeof localeService.bind === 'function'
        ? (() => { try { return localeService.bind(LOCALE_NS) } catch { return null } })()
        : null
      function t(key, ...args) {
        const params = args.length === 0
          ? undefined
          : Object.fromEntries(args.map((value, index) => [String(index), String(value)]))
        // Resolve the active dictionary at call time. The bound translator
        // follows a live language switch for plain strings; count-aware copy
        // carries its own wording function and must use the same language, not
        // the one that happened to be active when the plugin loaded.
        const L = dictionaryFor(activeLocaleId())
        const value = L[key] !== undefined ? L[key] : DICT.en[key]
        // Count-aware copy carries its own per-locale wording, which a flat
        // registry string cannot express; it resolves locally.
        if (typeof value === 'function') return value(...args)
        if (boundT !== null) {
          let text
          // A namespace registered by an earlier apply can still be holding
          // the old entries, and a hostile translator can return anything, so
          // the result is treated as untrusted rather than assumed to be text.
          try {
            text = boundT(key, params)
          } catch {
            text = undefined
          }
          if (typeof text === 'string' && text !== key) return text
        }
        if (typeof value !== 'string') return value !== undefined ? value : key
        return params === undefined ? value : value.replace(/\{(\w+)\}/g, (match, name) => (name in params ? params[name] : match))
      }

      const styleTag = document.createElement('style')
      styleTag.setAttribute('data-plugin', 'dsh-session-delete-trash')
      styleTag.textContent = STYLE
      document.head.appendChild(styleTag)

      /* ---- menu icons: keyed `contextMenu.icon` slots, host glyph style ---- */
      const ICON_KEYS = {
        moveToTrash: 'dsh-session-delete-trash.delete',
      }
      const ICONS = {
        moveToTrash: [
          'M2 4h12',
          'M12.67 4v9.33a1.33 1.33 0 0 1-1.33 1.33H4.67A1.33 1.33 0 0 1 3.33 13.33V4',
          'M5.33 4V2.67A1.33 1.33 0 0 1 6.67 1.33h2.67a1.33 1.33 0 0 1 1.33 1.33V4',
          'M8 6.2v3.9',
          'M6.4 8.7 8 10.3l1.6-1.6',
        ],
        /* Sidebar panel row: a plain bin names the destination page. */
        trashPanel: [
          'M2.4 4.4h11.2',
          'M5.9 4.4V3.2A1.2 1.2 0 0 1 7.1 2h1.8a1.2 1.2 0 0 1 1.2 1.2v1.2',
          'M3.55 4.4l.62 8.3a1.33 1.33 0 0 0 1.33 1.23h5a1.33 1.33 0 0 0 1.33-1.23l.62-8.3',
          'M6.55 7.1v3.9',
          'M9.45 7.1v3.9',
        ],
        /* One trashed session row: a chat bubble for the session itself. */
        trashRow: [
          'M3.2 2.4h9.6a1.65 1.65 0 0 1 1.65 1.65v5.7a1.65 1.65 0 0 1-1.65 1.65H7.65L4.75 13.9v-2.5H3.2a1.65 1.65 0 0 1-1.65-1.65v-5.7A1.65 1.65 0 0 1 3.2 2.4z',
          'M4.7 6h6.6',
          'M4.7 8.5h4.3',
        ],
        /* Empty trash: an open bin with its lid lifted off. */
        trashEmpty: [
          'M2.6 2.7h10.8',
          'M6 2.7V1.85a.85.85 0 0 1 .85-.85h2.3a.85.85 0 0 1 .85.85V2.7',
          'M3.1 6.1c0 1.05 2.2 1.75 4.9 1.75s4.9-.7 4.9-1.75',
          'M3.1 6.1l.7 6.35A1.3 1.3 0 0 0 5.1 13.6h5.8a1.3 1.3 0 0 0 1.3-1.15l.7-6.35',
        ],
        project: [
          'M1.75 4.83c0-.6.48-1.08 1.08-1.08h3.08l1.28 1.5h6.98c.6 0 1.08.48 1.08 1.08v5.84c0 .6-.48 1.08-1.08 1.08H2.83c-.6 0-1.08-.48-1.08-1.08z',
        ],
      }

      const slots = readService(ctx, 'slots')
      const slotHost = slots !== undefined && slots !== null
        && typeof slots.inject === 'function' && typeof slots.register === 'function'
        ? slots
        : null
      let react = null
      try {
        react = require('react')
      } catch {
        react = null
      }
      const h = react !== null && typeof react.createElement === 'function' ? react.createElement : null
      const useEffect = react !== null && typeof react.useEffect === 'function' ? react.useEffect : null
      const useRef = react !== null && typeof react.useRef === 'function' ? react.useRef : null
      const canRender = h !== null && useEffect !== null && useRef !== null

      // Icons are purely decorative: a failure here must never prevent the menu
      // entries below from registering.
      try {
        if (slotHost !== null && h !== null) {
          const glyph = (paths) => function Glyph() {
            return h('svg', {
              viewBox: '0 0 16 16', width: 16, height: 16,
              'aria-hidden': 'true', style: { display: 'block' },
            }, paths.map((d, index) => h('path', {
              key: String(index), d, fill: 'none', stroke: 'currentColor',
              strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
            })))
          }
          slotHost.inject('contextMenu.icon', function* () {
            yield slotHost.register({ name: 'contextMenu.icon', key: ICON_KEYS.moveToTrash }, glyph(ICONS.moveToTrash))
          })
        }
      } catch (error) {
        console.error('[dsh-session-delete-trash] icon slot registration failed', error)
      }

      // The trash screen is a main panel, not a modal: one seat opens it from the
      // sidebar and one decorative glyph titles that sidebar row. Both are optional
      // extras — a Host without the sidebar slot keeps the session menu working.
      // One id for both entries: the sidebar row's id is what a click selects in
      // `main`, exactly the way the built-in panels pair their row and their page.
      const TRASH_PANEL = 'sessions-trash'
      try {
        if (slotHost !== null && canRender) {
          slotHost.inject('main', function* () {
            yield slotHost.register({
              name: 'main',
              key: TRASH_PANEL,
              locale: LOCALE_NS,
              inject: () => ({}),
            }, TrashPage)
          })
          slotHost.inject('sidebar.panellist', function* () {
            yield slotHost.register({
              name: 'sidebar.panellist',
              id: TRASH_PANEL,
              order: 20,
              label: () => t('trashTitle'),
            }, TrashPanelIcon)
          })
        }
      } catch (error) {
        console.error('[dsh-session-delete-trash] trash page registration failed', error)
      }

      async function callApi(name, body) {
        let response
        try {
          response = await fetch(`${API}/${name}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body || {}),
          })
        } catch {
          return { ok: false, code: 'network', message: t('errNetwork') }
        }
        try {
          const data = await response.json()
          if (data !== null && typeof data === 'object') return data
        } catch { /* fall through */ }
        return { ok: false, code: 'network', message: t('errNetwork') }
      }

      async function callApiWithRetry(name, body, attempts = BUSY_RETRY_ATTEMPTS) {
        let res = await callApi(name, body)
        // A background poll (this tab or another window) can briefly hold the
        // host lock. A user action retries shortly instead of surfacing a busy
        // error the user did not cause; a real long operation still reports busy.
        for (let attempt = 1; attempt < attempts && res && res.code === 'busy'; attempt += 1) {
          await new Promise(resolve => setTimeout(resolve, BUSY_RETRY_BACKOFF_MS * attempt))
          res = await callApi(name, body)
        }
        return res
      }

      function messageFor(res) {
        if (res === null || res === undefined) return t('errNetwork')
        const key = ERROR_KEYS[res.code]
        if (key !== undefined) return t(key)
        if (res.code === 'bad-request') return t('errUnknown') + ' (bad-request)'
        if (typeof res.message === 'string' && res.message !== '') return res.message
        return t('errUnknown') + (res.code ? ` (${res.code})` : '')
      }

      let currentClose = null
      let trashCache = null

      // Whether two listings would paint identically: every field the rows and
      // section headers display, in order. A poll that matches the last paint is
      // skipped entirely; a renamed project or changed title still repaints.
      // Comparing fields allocates nothing, unlike hashing the whole payload.
      function sameTrashListing(previous, next) {
        if (!Array.isArray(previous) || !Array.isArray(next) || previous.length !== next.length) return false
        for (let index = 0; index < previous.length; index += 1) {
          const left = previous[index]
          const right = next[index]
          if (left === right) continue
          if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false
          if (left.entryId !== right.entryId || left.sessionId !== right.sessionId || left.title !== right.title
            || left.deletedAt !== right.deletedAt || left.sizeBytes !== right.sizeBytes
            || (left.parentSessionId ?? null) !== (right.parentSessionId ?? null)
            || (left.unreadable === true) !== (right.unreadable === true)
            || left.projectKey !== right.projectKey || left.projectName !== right.projectName
            || left.projectPath !== right.projectPath) return false
        }
        return true
      }

      function openModal(cfg) {
        if (currentClose !== null) {
          const previous = currentClose
          currentClose = null
          previous()
        }
        const overlay = document.createElement('div')
        overlay.className = 'sesdel-trash-overlay'
        const modal = document.createElement('div')
        modal.className = 'sesdel-trash-modal'
        modal.setAttribute('role', 'dialog')
        modal.setAttribute('aria-modal', 'true')
        const title = document.createElement('div')
        title.className = 'sesdel-trash-title'
        title.textContent = cfg.title
        const body = document.createElement('div')
        body.className = 'sesdel-trash-body'
        if (typeof cfg.body === 'string') body.textContent = cfg.body
        const error = document.createElement('div')
        error.className = 'sesdel-trash-error'
        error.setAttribute('role', 'alert')
        const footer = document.createElement('div')
        footer.className = 'sesdel-trash-footer'
        modal.appendChild(title)
        modal.appendChild(body)
        modal.appendChild(error)
        modal.appendChild(footer)
        overlay.appendChild(modal)

        function close() {
          document.removeEventListener('keydown', onKey)
          if (overlay.parentNode !== null) overlay.parentNode.removeChild(overlay)
          if (currentClose === close) currentClose = null
        }
        function onKey(event) {
          if (event.key === 'Escape') close()
        }
        overlay.addEventListener('click', event => { if (event.target === overlay) close() })
        document.addEventListener('keydown', onKey)
        document.body.appendChild(overlay)
        currentClose = close

        const api = {
          overlay, modal, title, body, error, footer, close,
          setTitle(text) { title.textContent = text },
          setBody(text) { body.textContent = text },
          setError(text) { error.textContent = text || '' },
          setButtons(buttons) {
            while (footer.firstChild !== null) footer.removeChild(footer.firstChild)
            for (const spec of buttons) {
              const button = document.createElement('button')
              button.type = 'button'
              button.className = 'sesdel-trash-btn'
                + (spec.primary ? ' sesdel-trash-btn-primary' : '')
                + (spec.danger ? ' sesdel-trash-btn-danger' : '')
                + (spec.subtleDanger ? ' sesdel-trash-btn-quiet-danger' : '')
              button.textContent = spec.label
              if (spec.disabled === true) button.disabled = true
              if (typeof spec.onClick === 'function') button.addEventListener('click', spec.onClick)
              footer.appendChild(button)
              if (spec.focus === true) button.focus()
            }
          },
        }
        return api
      }

      function openConfirm(cfg) {
        const modal = openModal({ title: cfg.title, body: cfg.body })
        let busy = false
        const run = async () => {
          if (busy) return
          busy = true
          modal.setButtons([{ label: t('working'), disabled: true }])
          modal.setError('')
          const res = await cfg.run()
          busy = false
          if (!res || !res.ok) {
            modal.setError(messageFor(res))
            modal.setButtons([
              { label: t('cancel'), onClick: () => modal.close() },
              { label: t('tryAgain'), primary: true, onClick: run },
            ])
            return
          }
          if (typeof cfg.onSuccess === 'function') cfg.onSuccess(res, modal)
        }
        modal.setButtons([
          { label: t('cancel'), onClick: () => modal.close(), focus: true },
          { label: cfg.confirmLabel, primary: true, danger: cfg.danger !== false, onClick: run },
        ])
        return modal
      }

      /**
       * After a successful restore, tell the user when the restored session's
       * project could not be reattached. The session itself is back; DSH lists
       * it under Ungrouped. When the original project folder still exists, offer
       * to recreate the workspace and attach the session to it.
       * @param {object} outcome - successful restore response.
       * @param {Function} refresh - reload the trash list after an attach.
       */
      function openRestoredNotice(outcome, refresh) {
        const items = outcome !== null && outcome !== undefined && Array.isArray(outcome.restored)
          ? outcome.restored
          : []
        const affected = items.filter(item => {
          const workspace = item !== null && item !== undefined ? item.workspace : undefined
          return workspace !== null && typeof workspace === 'object'
            && (workspace.status === 'missing' || workspace.status === 'failed')
        })
        if (affected.length === 0) return
        const first = affected[0]
        const info = first.workspace
        const canRecreate = info.status === 'missing' && info.canRecreate === true
        const projectTitle = entryText(info.title) || t('unknownProject')
        const projectPath = entryText(info.path)
        const modal = openModal({ title: t('restoredUngroupedTitle') })
        const body = modal.body

        const note = document.createElement('div')
        note.className = 'sesdel-trash-note'
        note.setAttribute('role', 'status')
        note.textContent = info.status === 'failed'
          ? t('restoredFailedBody')
          : canRecreate ? t('restoredUngroupedBody') : t('restoredProjectGoneBody')
        body.appendChild(note)

        const card = document.createElement('div')
        card.className = 'sesdel-trash-card'
        const eyebrow = document.createElement('div')
        eyebrow.className = 'sesdel-trash-eyebrow'
        eyebrow.textContent = t('restoredProjectLabel')
        const name = document.createElement('div')
        name.className = 'sesdel-trash-session'
        name.textContent = projectTitle
        name.title = projectTitle
        card.appendChild(eyebrow)
        card.appendChild(name)
        if (projectPath !== '') {
          const pathLine = document.createElement('div')
          pathLine.className = 'sesdel-trash-row-meta'
          pathLine.textContent = `${t('projectPathLabel')}: ${projectPath}`
          pathLine.title = projectPath
          card.appendChild(pathLine)
        }
        body.appendChild(card)

        if (!canRecreate) {
          modal.setButtons([{ label: t('close'), primary: true, focus: true, onClick: () => modal.close() }])
          return
        }
        let busy = false
        const reattach = async () => {
          if (busy) return
          busy = true
          modal.setButtons([{ label: t('working'), disabled: true }])
          modal.setError('')
          const res = await callApiWithRetry('reattach', {
            sessionId: first.sessionId,
            workspaceId: entryText(info.workspaceId),
            path: projectPath,
            title: entryText(info.title),
          })
          if (!res || !res.ok) {
            busy = false
            modal.setError(messageFor(res))
            modal.setButtons([
              { label: t('cancel'), onClick: () => modal.close() },
              { label: t('tryAgain'), primary: true, onClick: reattach },
            ])
            return
          }
          const attached = res.workspace !== null && typeof res.workspace === 'object' ? res.workspace : {}
          modal.setBody(t('reattachDone', entryText(attached.title) || projectTitle))
          modal.setError('')
          modal.setButtons([{ label: t('close'), primary: true, focus: true, onClick: () => modal.close() }])
          await refresh()
        }
        modal.setButtons([
          { label: t('close'), onClick: () => modal.close(), focus: true },
          { label: t('reattachProject'), primary: true, onClick: reattach },
        ])
      }

      function renderDeletePending(modal, title) {
        const body = modal.body
        while (body.firstChild !== null) body.removeChild(body.firstChild)

        const card = document.createElement('div')
        card.className = 'sesdel-trash-card'
        const eyebrow = document.createElement('div')
        eyebrow.className = 'sesdel-trash-eyebrow'
        eyebrow.textContent = t('sessionLabel')
        const name = document.createElement('div')
        name.className = 'sesdel-trash-session'
        name.textContent = title
        name.title = title
        card.appendChild(eyebrow)
        card.appendChild(name)
        body.appendChild(card)

        const progress = document.createElement('div')
        progress.className = 'sesdel-trash-progress'
        progress.setAttribute('role', 'status')
        const spinner = document.createElement('span')
        spinner.className = 'sesdel-trash-spinner'
        const label = document.createElement('span')
        label.textContent = t('measuring')
        progress.appendChild(spinner)
        progress.appendChild(label)
        body.appendChild(progress)
      }

      function renderDeleteOverview(modal, title, est) {
        const body = modal.body
        while (body.firstChild !== null) body.removeChild(body.firstChild)

        const card = document.createElement('div')
        card.className = 'sesdel-trash-card'

        const eyebrow = document.createElement('div')
        eyebrow.className = 'sesdel-trash-eyebrow'
        eyebrow.textContent = t('sessionLabel')

        const name = document.createElement('div')
        name.className = 'sesdel-trash-session'
        name.textContent = title
        name.title = title

        const stats = document.createElement('div')
        stats.className = 'sesdel-trash-stats'
        for (const [labelKey, value] of [
          ['statSize', formatBytes(est.bytes)],
          ['statSessions', String(est.targetCount)],
          ['statFiles', String(est.files)],
        ]) {
          const stat = document.createElement('div')
          stat.className = 'sesdel-trash-stat'
          const label = document.createElement('div')
          label.className = 'sesdel-trash-stat-label'
          label.textContent = t(labelKey)
          const display = document.createElement('div')
          display.className = 'sesdel-trash-stat-value'
          display.textContent = value
          stat.appendChild(label)
          stat.appendChild(display)
          stats.appendChild(stat)
        }
        card.appendChild(eyebrow)
        card.appendChild(name)
        card.appendChild(stats)
        body.appendChild(card)

        const note = document.createElement('div')
        note.className = 'sesdel-trash-note'
        note.textContent = t('delNote', est.targetCount)
        body.appendChild(note)

        const descendants = Array.isArray(est.descendants) ? est.descendants : []
        if (descendants.length > 0) {
          const callout = document.createElement('div')
          callout.className = 'sesdel-trash-callout'
          callout.setAttribute('role', 'note')
          const icon = document.createElement('span')
          icon.className = 'sesdel-trash-callout-icon'
          icon.setAttribute('aria-hidden', 'true')
          icon.textContent = '!'
          const text = document.createElement('div')
          text.className = 'sesdel-trash-callout-text'
          const titleEl = document.createElement('div')
          titleEl.className = 'sesdel-trash-callout-title'
          titleEl.textContent = t('familyTitle', descendants.length)
          const bodyEl = document.createElement('div')
          bodyEl.className = 'sesdel-trash-callout-body'
          bodyEl.textContent = t('familyBody')
          text.appendChild(titleEl)
          text.appendChild(bodyEl)
          callout.appendChild(icon)
          callout.appendChild(text)
          body.appendChild(callout)
        }
      }

      function openDeleteFlow(target) {
        const title = typeof target.displayTitle === 'string' && target.displayTitle !== '' ? target.displayTitle : target.sessionId
        const modal = openModal({ title: t('delTitle') })
        renderDeletePending(modal, title)
        modal.setButtons([
          { label: t('cancel'), onClick: () => modal.close(), focus: true },
          { label: t('moveToTrash'), primary: true, danger: true, disabled: true },
        ])

        callApi('estimate', { sessionId: target.sessionId }).then(est => {
          if (!est.ok) {
            modal.setBody(t('cannotDelete'))
            modal.setError(messageFor(est))
            modal.setButtons([{ label: t('close'), onClick: () => modal.close(), focus: true }])
            return
          }
          renderDeleteOverview(modal, title, est)
          modal.setError('')

          let busy = false
          const confirm = async () => {
            if (busy) return
            busy = true
            modal.setButtons([{ label: t('working'), disabled: true }])
            modal.setError('')
            const operationId = newOperationId()
            const res = await callApiWithRetry('delete', { sessionId: target.sessionId, operationId, title })
            busy = false
            if (!res.ok) {
              modal.setError(messageFor(res))
              modal.setButtons([
                { label: t('cancel'), onClick: () => modal.close() },
                { label: t('tryAgain'), primary: true, danger: true, onClick: confirm },
              ])
              return
            }
            modal.setTitle(t('delTitle'))
            trashCache = null
            modal.setBody(t('delDone', title, formatBytes(res.totalBytes)))
            modal.setError('')
            modal.setButtons([
              { label: t('close'), onClick: () => modal.close() },
              {
                label: t('undo'), primary: true,
                onClick: async () => {
                  modal.setButtons([{ label: t('working'), disabled: true }])
                  modal.setError('')
                  const undone = await callApiWithRetry('undo', { operationId: res.operationId })
                  if (!undone.ok) {
                    modal.setError(messageFor(undone))
                    modal.setButtons([{ label: t('close'), onClick: () => modal.close(), focus: true }])
                    return
                  }
                  trashCache = null
                  modal.setBody(t('undoDone', title))
                  modal.setButtons([{ label: t('close'), primary: true, onClick: () => modal.close(), focus: true }])
                },
              },
            ])
          }

          modal.setButtons([
            { label: t('cancel'), onClick: () => modal.close(), focus: true },
            { label: t('moveToTrash'), primary: true, danger: true, onClick: confirm },
          ])
        })
      }

      const TRASH_FILTERS = [
        ['all', 'filterAll'], ['today', 'filterToday'], ['7d', 'filter7d'],
        ['30d', 'filter30d'], ['large', 'filterLarge'],
      ]
      const TRASH_SORTS = [
        ['newest', 'sortNewest'], ['oldest', 'sortOldest'], ['largest', 'sortLargest'],
        ['smallest', 'sortSmallest'], ['title', 'sortTitle'],
      ]
      /** Pause before a search keystroke triggers a full re-render. */
      const SEARCH_DEBOUNCE_MS = 120

      function buildTrashGroups(entries) {
        const bySession = new Map()
        for (const entry of entries) {
          if (!bySession.has(entry.sessionId)) bySession.set(entry.sessionId, entry)
        }
        const childrenByParent = new Map()
        const roots = []
        for (const entry of entries) {
          const parent = entry.parentSessionId ? bySession.get(entry.parentSessionId) : undefined
          if (parent !== undefined && parent.entryId !== entry.entryId) {
            const list = childrenByParent.get(parent.sessionId)
            if (list) list.push(entry)
            else childrenByParent.set(parent.sessionId, [entry])
          } else {
            roots.push(entry)
          }
        }
        const collect = (entry, depth, seen) => {
          const out = [{ entry, depth }]
          seen.add(entry.entryId)
          const kids = (childrenByParent.get(entry.sessionId) ?? []).slice()
            .sort((a, b) => (a.deletedAt || 0) - (b.deletedAt || 0) || String(a.title || '').localeCompare(String(b.title || '')))
          for (const kid of kids) {
            if (!seen.has(kid.entryId)) out.push(...collect(kid, depth + 1, seen))
          }
          return out
        }
        const covered = new Set()
        const makeGroup = root => {
          const members = collect(root, 0, new Set())
          for (const item of members) covered.add(item.entry.entryId)
          return {
            root,
            children: members.slice(1),
            totalBytes: members.reduce((sum, item) => sum + (Number(item.entry.sizeBytes) || 0), 0),
            totalSessions: members.length,
            // Resolved once per listing; matching and section building reuse it.
            project: projectOf(root),
          }
        }
        const groups = roots.map(makeGroup)
        // A parent cycle has no root, which would otherwise hide every entry in
        // it from the list. Adopt the first uncovered entry as the cycle's root.
        for (const entry of entries) {
          if (!covered.has(entry.entryId)) groups.push(makeGroup(entry))
        }
        return groups.sort((a, b) => (b.root.deletedAt || 0) - (a.root.deletedAt || 0))
      }

      // Lower-cased, query-ready text for one group. Built only while a search
      // is active, once per listing instead of once per keystroke.
      function trashSearchFields(group) {
        const fields = [group.project.name.toLowerCase(), group.project.path.toLowerCase()]
        fields.push(String(group.root.title || '').toLowerCase(), String(group.root.sessionId || '').toLowerCase())
        for (const item of group.children) {
          fields.push(String(item.entry.title || '').toLowerCase(), String(item.entry.sessionId || '').toLowerCase())
        }
        return fields
      }

      function trashMatches(group, filter, query, fields, now, todayStart) {
        if (query !== '' && !fields.some(field => field.includes(query))) return false
        const deletedAt = Number(group.root.deletedAt) || 0
        const size = Number(group.totalBytes) || 0
        switch (filter) {
          case 'today': return deletedAt >= todayStart
          case '7d': return deletedAt >= now - 7 * 86400000
          case '30d': return deletedAt < now - 30 * 86400000
          case 'large': return size >= 1024 * 1024
          default: return true
        }
      }

      function trashSort(groups, mode) {
        const sorted = groups.slice()
        switch (mode) {
          case 'oldest': sorted.sort((a, b) => (a.root.deletedAt || 0) - (b.root.deletedAt || 0)); break
          case 'largest': sorted.sort((a, b) => (b.totalBytes || 0) - (a.totalBytes || 0)); break
          case 'smallest': sorted.sort((a, b) => (a.totalBytes || 0) - (b.totalBytes || 0)); break
          case 'title': sorted.sort((a, b) => String(a.root.title || '').localeCompare(String(b.root.title || '')) || (b.root.deletedAt || 0) - (a.root.deletedAt || 0)); break
          default: sorted.sort((a, b) => (b.root.deletedAt || 0) - (a.root.deletedAt || 0))
        }
        return sorted
      }

      const UNKNOWN_PROJECT = '\u0000unknown'

      function projectOf(root) {
        const key = typeof root.projectKey === 'string' && root.projectKey !== '' ? root.projectKey : UNKNOWN_PROJECT
        const name = typeof root.projectName === 'string' && root.projectName.trim() !== '' ? root.projectName : t('unknownProject')
        const path = typeof root.projectPath === 'string' ? root.projectPath : ''
        return { key, name, path }
      }

      function buildProjectSections(groups, mode) {
        const byProject = new Map()
        for (const group of groups) {
          const project = group.project
          let section = byProject.get(project.key)
          if (section === undefined) {
            section = { ...project, groups: [], totalSessions: 0, totalBytes: 0, latest: 0, earliest: Infinity }
            byProject.set(project.key, section)
          }
          const deletedAt = Number(group.root.deletedAt) || 0
          section.groups.push(group)
          section.totalSessions += group.totalSessions
          section.totalBytes += Number(group.totalBytes) || 0
          section.latest = Math.max(section.latest, deletedAt)
          section.earliest = Math.min(section.earliest, deletedAt)
        }
        return [...byProject.values()].sort((a, b) => {
          const aUnknown = a.key === UNKNOWN_PROJECT
          const bUnknown = b.key === UNKNOWN_PROJECT
          if (aUnknown !== bUnknown) return aUnknown ? 1 : -1
          let order = 0
          if (mode === 'oldest') order = a.earliest - b.earliest
          else if (mode === 'largest') order = b.totalBytes - a.totalBytes
          else if (mode === 'smallest') order = a.totalBytes - b.totalBytes
          else if (mode !== 'title') order = b.latest - a.latest
          return order || a.name.localeCompare(b.name) || a.path.localeCompare(b.path) || b.latest - a.latest
        })
      }

      function renderTrashEmpty(host, clearBody) {
        clearBody()
        const empty = document.createElement('div')
        empty.className = 'sesdel-trash-empty'
        const emptyIcon = document.createElement('div')
        emptyIcon.className = 'sesdel-trash-empty-icon'
        emptyIcon.appendChild(domGlyph(ICONS.trashEmpty))
        const emptyTitle = document.createElement('div')
        emptyTitle.className = 'sesdel-trash-empty-title'
        emptyTitle.textContent = t('trashEmptyTitle')
        const emptyBody = document.createElement('div')
        emptyBody.className = 'sesdel-trash-empty-body'
        emptyBody.textContent = t('trashEmptyBody')
        empty.appendChild(emptyIcon)
        empty.appendChild(emptyTitle)
        empty.appendChild(emptyBody)
        host.body.appendChild(empty)
        // A page has no Close button: the sidebar row is the way back.
        if (host.actions !== undefined) {
          while (host.actions.firstChild !== null) host.actions.removeChild(host.actions.firstChild)
        }
      }

      function mountTrashView(host, refresh, clearBody) {
        clearBody()
        const state = { query: '', filter: 'all', sort: 'newest' }
        let entries = []
        // Grouping is the expensive part of a render and depends only on the
        // listing, not on search/filter/sort. Built once per refresh and reused
        // until the next listing arrives.
        let groupsCache = null
        let searchIndex = null
        function grouped() {
          if (groupsCache === null) {
            groupsCache = buildTrashGroups(entries)
            searchIndex = null
          }
          return groupsCache
        }

        const summary = document.createElement('div')
        summary.className = 'sesdel-trash-summary'
        const hint = document.createElement('div')
        hint.className = 'sesdel-trash-hint'
        hint.textContent = t('trashHint')

        const toolbar = document.createElement('div')
        toolbar.className = 'sesdel-trash-toolbar'
        const search = document.createElement('input')
        search.type = 'search'
        search.className = 'sesdel-trash-search'
        search.placeholder = t('searchPlaceholder')
        search.setAttribute('aria-label', t('searchPlaceholder'))
        toolbar.appendChild(search)

        const sortWrap = document.createElement('div')
        sortWrap.className = 'sesdel-trash-sortwrap'
        const sortSelect = document.createElement('select')
        sortSelect.className = 'sesdel-trash-select'
        sortSelect.setAttribute('aria-label', t('sortLabel'))
        for (const [value, key] of TRASH_SORTS) {
          const option = document.createElement('option')
          option.value = value
          option.textContent = t(key)
          sortSelect.appendChild(option)
        }
        sortSelect.value = state.sort
        sortWrap.appendChild(sortSelect)
        const chevron = document.createElement('span')
        chevron.className = 'sesdel-trash-chevron'
        chevron.setAttribute('aria-hidden', 'true')
        sortWrap.appendChild(chevron)
        toolbar.appendChild(sortWrap)

        const filters = document.createElement('div')
        filters.className = 'sesdel-trash-filters'
        const chips = []
        for (const [key, labelKey] of TRASH_FILTERS) {
          const chip = document.createElement('button')
          chip.type = 'button'
          chip.className = 'sesdel-trash-chip'
          chip.textContent = t(labelKey)
          chip.setAttribute('aria-pressed', key === state.filter ? 'true' : 'false')
          chip.addEventListener('click', () => { state.filter = key; apply() })
          chips.push({ key, chip })
          filters.appendChild(chip)
        }

        const results = document.createElement('div')
        results.className = 'sesdel-trash-results'
        const resultsText = document.createElement('span')
        resultsText.setAttribute('aria-live', 'polite')
        const clearButton = document.createElement('button')
        clearButton.type = 'button'
        clearButton.className = 'sesdel-trash-linkbtn'
        clearButton.textContent = t('clearFilters')
        results.appendChild(resultsText)
        results.appendChild(clearButton)

        const listHost = document.createElement('div')
        listHost.className = 'sesdel-trash-list'

        host.body.appendChild(summary)
        host.body.appendChild(hint)
        host.body.appendChild(toolbar)
        host.body.appendChild(filters)
        host.body.appendChild(results)
        host.body.appendChild(listHost)

        // A purge is irreversible, so its confirmation is also where the result is reported.
        // Replace the busy state with the outcome and a single Close action; the list refreshes
        // behind the dialog. Purging a family counts every removed member in `result.purged`.
        function finishPurge(result, modal) {
          trashCache = null
          refresh()
          modal.setBody(t('purgeDone', result.purged))
          modal.setError('')
          modal.setButtons([{ label: t('close'), primary: true, onClick: () => modal.close(), focus: true }])
        }

        // A page has no footer: its only action sits in the page head, next to the title.
        while (host.actions.firstChild !== null) host.actions.removeChild(host.actions.firstChild)
        const emptyButton = document.createElement('button')
        emptyButton.type = 'button'
        emptyButton.className = 'sesdel-trash-btn sesdel-trash-btn-primary sesdel-trash-btn-danger'
        emptyButton.textContent = t('emptyTrash')
        emptyButton.addEventListener('click', () => {
          openConfirm({
            title: t('purgeTitle'),
            body: t('purgeAllBody'),
            confirmLabel: t('emptyTrash'),
            run: () => callApiWithRetry('purge', { all: true }),
            onSuccess: finishPurge,
          })
        })
        host.actions.appendChild(emptyButton)

        function buildFamilyCard(group) {
          const entry = group.root
          const hasChildren = group.children.length > 0
          const unreadable = entry.unreadable === true
          const rootTitle = entryText(entry.title) !== '' ? entryText(entry.title) : entryText(entry.sessionId)
          const rootDisplayTitle = sameSessionIdentifier(rootTitle, entry.sessionId) ? t('untitledSession') : rootTitle
          const family = document.createElement('div')
          family.className = 'sesdel-trash-family'
          const row = document.createElement('div')
          row.className = 'sesdel-trash-row'
          const iconTile = document.createElement('div')
          iconTile.className = 'sesdel-trash-row-icon'
          iconTile.appendChild(domGlyph(ICONS.trashRow))
          const info = document.createElement('div')
          info.className = 'sesdel-trash-row-info'
          const titleLine = document.createElement('div')
          titleLine.className = 'sesdel-trash-titleline'
          const name = document.createElement('div')
          name.className = 'sesdel-trash-row-title'
          name.textContent = rootDisplayTitle
          name.title = entry.sessionId || ''
          titleLine.appendChild(name)
          if (hasChildren) {
            const count = document.createElement('span')
            count.className = 'sesdel-trash-family-count'
            count.textContent = t('subagentCount', group.children.length)
            titleLine.appendChild(count)
          }
          const meta = document.createElement('div')
          meta.className = 'sesdel-trash-row-meta'
          meta.textContent = t('trashMeta', formatDate(entry.deletedAt), formatBytes(group.totalBytes))
          info.appendChild(titleLine)
          info.appendChild(meta)
          if (unreadable) {
            const note = document.createElement('div')
            note.className = 'sesdel-trash-unreadable'
            note.setAttribute('role', 'note')
            note.textContent = t('errUnreadable')
            info.appendChild(note)
          }
          const actions = document.createElement('div')
          actions.className = 'sesdel-trash-row-actions'

          const restoreButton = document.createElement('button')
          restoreButton.type = 'button'
          restoreButton.className = 'sesdel-trash-btn sesdel-trash-btn-primary'
          restoreButton.textContent = unreadable
            ? t('cannotRestore')
            : hasChildren ? t('restoreAll') : t('restore')
          if (unreadable) {
            // The host cannot rebuild the original directory without its
            // recorded path; say so on the row instead of failing after a
            // click. Permanent delete stays available.
            restoreButton.disabled = true
            restoreButton.title = t('errUnreadable')
          } else {
            restoreButton.addEventListener('click', async () => {
              restoreButton.disabled = true
              const restored = await callApiWithRetry('restore', { entryIds: [entry.entryId] })
              if (!restored.ok) {
                restoreButton.disabled = false
                host.setError(messageFor(restored))
                return
              }
              host.setError('')
              await refresh()
              openRestoredNotice(restored, refresh)
            })
          }
          actions.appendChild(restoreButton)

          const purgeButton = document.createElement('button')
          purgeButton.type = 'button'
          purgeButton.className = 'sesdel-trash-btn sesdel-trash-btn-quiet-danger'
          purgeButton.textContent = t('deleteForever')
          purgeButton.addEventListener('click', () => {
            openConfirm({
              title: t('purgeTitle'),
              body: hasChildren ? t('purgeFamilyBody', rootTitle, group.children.length) : t('purgeBody', rootTitle),
              confirmLabel: t('deleteForever'),
              run: () => callApiWithRetry('purge', { entryIds: [entry.entryId] }),
              onSuccess: finishPurge,
            })
          })
          actions.appendChild(purgeButton)

          row.appendChild(iconTile)
          row.appendChild(info)
          row.appendChild(actions)
          family.appendChild(row)
          if (typeof entry.sessionId === 'string' && entry.sessionId !== '') {
            const idLine = document.createElement('div')
            idLine.className = 'sesdel-trash-idline'
            const idLabel = document.createElement('span')
            idLabel.className = 'sesdel-trash-idline-label'
            idLabel.textContent = t('sessionIdLabel')
            const idValue = document.createElement('span')
            idValue.className = 'sesdel-trash-idline-value'
            idValue.textContent = entry.sessionId
            idLine.appendChild(idLabel)
            idLine.appendChild(idValue)
            family.appendChild(idLine)
          }
          if (hasChildren) {
            const children = document.createElement('div')
            children.className = 'sesdel-trash-children'
            for (const item of group.children) {
              const child = item.entry
              const childRow = document.createElement('div')
              childRow.className = 'sesdel-trash-child'
              const branch = document.createElement('span')
              branch.className = 'sesdel-trash-child-branch'
              branch.setAttribute('aria-hidden', 'true')
              branch.textContent = '↳'
              if (item.depth > 1) branch.style.marginLeft = `${(item.depth - 1) * 14}px`
              const childTitle = document.createElement('span')
              childTitle.className = 'sesdel-trash-child-title'
              const rawChildTitle = entryText(child.title)
              const childDisplayTitle = rawChildTitle !== '' && !sameSessionIdentifier(rawChildTitle, child.sessionId)
                ? rawChildTitle
                : t('untitledSession')
              childTitle.textContent = childDisplayTitle
              childTitle.title = child.sessionId || ''
              const tag = document.createElement('span')
              tag.className = 'sesdel-trash-child-tag'
              tag.textContent = t('subagentTag')
              const childSize = document.createElement('span')
              childSize.className = 'sesdel-trash-child-size'
              childSize.textContent = formatBytes(child.sizeBytes)
              childRow.appendChild(branch)
              childRow.appendChild(childTitle)
              childRow.appendChild(tag)
              childRow.appendChild(childSize)
              const childItem = document.createElement('div')
              childItem.className = 'sesdel-trash-child-item'
              childItem.appendChild(childRow)
              if (typeof child.sessionId === 'string' && child.sessionId !== '') {
                const childIdLine = document.createElement('div')
                childIdLine.className = 'sesdel-trash-child-id'
                childIdLine.style.marginLeft = `${17 + (item.depth - 1) * 14}px`
                const childIdLabel = document.createElement('span')
                childIdLabel.className = 'sesdel-trash-child-id-label'
                childIdLabel.textContent = t('sessionIdLabel')
                const childIdValue = document.createElement('span')
                childIdValue.className = 'sesdel-trash-child-id-value'
                childIdValue.textContent = child.sessionId
                childIdLine.appendChild(childIdLabel)
                childIdLine.appendChild(childIdValue)
                childItem.appendChild(childIdLine)
              }
              children.appendChild(childItem)
            }
            family.appendChild(children)
          }
          return family
        }

        function buildProjectSection(section) {
          const element = document.createElement('section')
          element.className = 'sesdel-trash-project'
          element.setAttribute('aria-label', section.name)
          const header = document.createElement('div')
          header.className = 'sesdel-trash-project-header'
          const icon = document.createElement('span')
          icon.className = 'sesdel-trash-project-icon'
          icon.setAttribute('aria-hidden', 'true')
          icon.appendChild(domGlyph(ICONS.project))
          const identity = document.createElement('div')
          identity.className = 'sesdel-trash-project-identity'
          const name = document.createElement('h3')
          name.className = 'sesdel-trash-project-name'
          name.textContent = section.name
          name.title = section.name
          identity.appendChild(name)
          if (section.path !== '') {
            const path = document.createElement('div')
            path.className = 'sesdel-trash-project-path'
            path.textContent = section.path
            path.title = section.path
            identity.appendChild(path)
          }
          const count = document.createElement('span')
          count.className = 'sesdel-trash-project-count'
          count.textContent = t('projectSessions', section.totalSessions)
          header.appendChild(icon)
          header.appendChild(identity)
          header.appendChild(count)
          element.appendChild(header)
          for (const group of section.groups) element.appendChild(buildFamilyCard(group))
          return element
        }

        function apply() {
          const active = state.query.trim() !== '' || state.filter !== 'all' || state.sort !== 'newest'
          results.hidden = !active
          const groups = grouped()
          const query = state.query.trim().toLowerCase()
          // One clock read for the whole pass instead of one Date per group.
          const now = Date.now()
          const today = new Date(now)
          today.setHours(0, 0, 0, 0)
          if (query !== '' && searchIndex === null) {
            searchIndex = new Map(groups.map(group => [group, trashSearchFields(group)]))
          }
          const matched = groups.filter(group => trashMatches(
            group, state.filter, query, query === '' ? null : searchIndex.get(group), now, today.getTime()))
          resultsText.textContent = t('showingCount', matched.length, groups.length)
          for (const { key, chip } of chips) {
            const selected = key === state.filter
            chip.className = 'sesdel-trash-chip' + (selected ? ' sesdel-trash-chip-active' : '')
            chip.setAttribute('aria-pressed', selected ? 'true' : 'false')
          }

          while (listHost.firstChild !== null) listHost.removeChild(listHost.firstChild)
          const visible = trashSort(matched, state.sort)
          if (visible.length === 0) {
            const box = document.createElement('div')
            box.className = 'sesdel-trash-noresults'
            const title = document.createElement('div')
            title.className = 'sesdel-trash-noresults-title'
            title.textContent = t('noResultsTitle')
            const body = document.createElement('div')
            body.textContent = t('noResultsBody')
            box.appendChild(title)
            box.appendChild(body)
            listHost.appendChild(box)
            return
          }
          // Build into a fragment so the browser lays the new list out once,
          // after every section is attached, instead of after each section.
          const target = typeof document.createDocumentFragment === 'function'
            ? document.createDocumentFragment()
            : listHost
          for (const section of buildProjectSections(visible, state.sort)) target.appendChild(buildProjectSection(section))
          if (target !== listHost) listHost.appendChild(target)
        }

        function clearFilters() {
          state.query = ''
          state.filter = 'all'
          state.sort = 'newest'
          search.value = ''
          sortSelect.value = 'newest'
          clearTimeout(searchTimer)
          apply()
        }

        // Typing re-renders every section; wait for a pause instead of one full
        // rebuild per keystroke. Filter chips and sort stay synchronous.
        let searchTimer
        search.addEventListener('input', () => {
          state.query = search.value
          clearTimeout(searchTimer)
          searchTimer = setTimeout(apply, SEARCH_DEBOUNCE_MS)
        })
        sortSelect.addEventListener('change', () => { state.sort = sortSelect.value; apply() })
        clearButton.addEventListener('click', clearFilters)

        return {
          setEntries(nextEntries) {
            entries = Array.isArray(nextEntries) ? nextEntries : []
            groupsCache = null
            const totalBytes = entries.reduce((sum, entry) => sum + (Number(entry.sizeBytes) || 0), 0)
            const groups = grouped()
            const projectCount = new Set(groups.map(group => group.project.key)).size
            summary.textContent = t('trashSummary', projectCount, groups.length, entries.length, formatBytes(totalBytes))
            apply()
          },
          destroy() {
            clearTimeout(searchTimer)
          },
        }
      }

      function renderTrashPending(host, clearBody) {
        const body = host.body
        clearBody()
        const progress = document.createElement('div')
        progress.className = 'sesdel-trash-progress'
        progress.setAttribute('role', 'status')
        const spinner = document.createElement('span')
        spinner.className = 'sesdel-trash-spinner'
        const label = document.createElement('span')
        label.textContent = t('loading')
        progress.appendChild(spinner)
        progress.appendChild(label)
        body.appendChild(progress)
        const skeleton = document.createElement('div')
        skeleton.className = 'sesdel-trash-skeleton'
        skeleton.setAttribute('aria-hidden', 'true')
        for (let index = 0; index < 3; index += 1) {
          const row = document.createElement('div')
          row.className = 'sesdel-trash-skel-row'
          skeleton.appendChild(row)
        }
        body.appendChild(skeleton)
      }

      function createTrashPageHost() {
        const root = document.createElement('div')
        root.className = 'sesdel-trash-page'
        const head = document.createElement('div')
        head.className = 'sesdel-trash-pagehead'
        const heading = document.createElement('h2')
        heading.className = 'sesdel-trash-title'
        heading.textContent = t('trashTitle')
        head.appendChild(heading)
        const actions = document.createElement('div')
        actions.className = 'sesdel-trash-pageactions'
        head.appendChild(actions)
        const error = document.createElement('p')
        error.className = 'sesdel-trash-error'
        error.hidden = true
        const body = document.createElement('div')
        body.className = 'sesdel-trash-pagebody'
        root.appendChild(head)
        root.appendChild(error)
        root.appendChild(body)
        return { root, actions, body, error, host: { body, actions, setError: (message) => {
          // A poll restates the same (usually empty) error every tick; only an
          // actual change is worth touching the DOM.
          if (error.textContent === message && error.hidden === (message === '')) return
          error.textContent = message
          error.hidden = message === ''
        } } }
      }

      async function mountTrashPage(page) {
        let view = null
        // A poll can land while the previous read is still in flight. Only the
        // newest read is allowed to paint, so a slow earlier response can never
        // overwrite fresher rows.
        let readSeq = 0
        let disposed = false

        function clearBody() {
          while (page.body.firstChild !== null) page.body.removeChild(page.body.firstChild)
        }

        // Rebuilding the list discards every row, so the scroll offset has to be
        // carried across a poll by hand or the page would jump to the top every
        // few seconds. The scroller is the page root, not the list host, and a
        // list that shrank simply lets the browser clamp the restored offset.
        function keepScroll(run) {
          const top = page.root.scrollTop
          run()
          if (top > 0) page.root.scrollTop = top
        }

        // `quiet` marks a background read: a busy host (a user operation owns
        // the lock) is not an error worth showing and the next tick retries.
        const refresh = async ({ quiet = false } = {}) => {
          if (disposed) return
          const seq = ++readSeq
          const res = await callApi('list', {})
          // Unmounted, or a newer read already answered: neither may paint.
          if (disposed || seq !== readSeq) return
          if (!res.ok) {
            if (quiet && (res.code === 'busy' || res.code === 'in-flight')) return
            page.host.setError(messageFor(res))
            if (trashCache === null) clearBody()
            return
          }
          page.host.setError('')
          // A malformed response must not throw inside the render path.
          const entries = Array.isArray(res.entries)
            ? res.entries.filter(entry => entry !== null && typeof entry === 'object')
            : []
          // An unchanged payload needs no repaint at all, which keeps a poll over
          // a quiet trash list free of layout work and scroll churn.
          if (trashCache !== null && sameTrashListing(trashCache, entries)) return
          trashCache = entries
          keepScroll(() => {
            if (entries.length === 0) {
              if (view !== null) {
                view.destroy()
                view = null
              }
              renderTrashEmpty(page.host, clearBody)
              return
            }
            if (view === null) view = mountTrashView(page.host, refresh, clearBody)
            view.setEntries(entries)
          })
        }

        // A background refresh must never pull rows out from under an open
        // confirmation, and a hidden tab has nobody looking at the list, so both
        // stand the read down. Returning to the tab or the window is treated as
        // "probably stale" and does read, because that is exactly when the user
        // has come back to look.
        const canRead = () => currentClose === null
          && !(typeof document !== 'undefined' && document.visibilityState === 'hidden')
        const poll = () => {
          if (canRead()) refresh({ quiet: true }).catch(() => { /* the next tick retries */ })
        }

        const timer = setInterval(poll, TRASH_POLL_MS)
        // Both wake-ups are cheap to answer immediately rather than waiting out
        // the rest of a tick. The panel runs against whatever host mounted it, so
        // a missing or partial listener API must not break the page.
        const onWake = () => {
          if (canRead()) refresh({ quiet: true }).catch(() => { /* the timer still retries */ })
        }
        const onDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function'
        const onWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        if (onDocument) document.addEventListener('visibilitychange', onWake)
        if (onWindow) window.addEventListener('focus', onWake)

        function dispose() {
          disposed = true
          clearInterval(timer)
          if (view !== null) {
            view.destroy()
            view = null
          }
          if (onDocument) document.removeEventListener('visibilitychange', onWake)
          if (onWindow) window.removeEventListener('focus', onWake)
        }

        // Exposed on both the host object and the DOM root so the panel host (and
        // tests) can force a re-read without remounting; `refresh` is defined above.
        page.refresh = refresh
        page.root.refresh = refresh
        page.dispose = dispose
        page.root.dispose = dispose
        if (trashCache !== null) {
          if (trashCache.length === 0) {
            renderTrashEmpty(page.host, clearBody)
          } else {
            view = mountTrashView(page.host, refresh, clearBody)
            view.setEntries(trashCache)
          }
        } else {
          renderTrashPending(page.host, clearBody)
        }
        await refresh()
      }

      // The trash page is a main-panel seat: the sidebar row and the panel body are two slot entries
      // sharing one id, so a row click selects the page the same way every other panel works.
      function TrashPage() {
        const holder = useRef(null)
        // The slot renderer re-renders this component with a fresh `t` whenever
        // the locale revision moves. Depending on the live active locale makes
        // a language switch rebuild the plain-DOM page in the new language; a
        // dictionary registration alone leaves the id unchanged and keeps the
        // page (and the user's search, filter and scroll) untouched.
        const activeLocale = activeLocaleId()
        useEffect(() => {
          const node = holder.current
          if (node === null) return undefined
          const page = createTrashPageHost()
          node.appendChild(page.root)
          mountTrashPage(page).catch((error) => { page.host.setError(String(error)) })
          return () => {
            // The page owns a poll timer and two window listeners; leaving the
            // seat has to tear all three down or a closed panel keeps fetching.
            if (typeof page.dispose === 'function') page.dispose()
            if (page.root.parentNode === node) node.removeChild(page.root)
          }
        }, [activeLocale])
        return h('div', {
          className: 'sesdel-trash-mount',
          ref: holder,
        })
      }

      // Decorative glyph for the sidebar row: the sidebar owns the button and its label.
      function TrashPanelIcon(props) {
        const size = props !== null && props !== undefined && typeof props.size === 'number' ? props.size : 16
        return h('svg', {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          'aria-hidden': 'true',
          style: { display: 'block' },
          strokeWidth: 1.3,
          fill: 'none',
          stroke: 'currentColor',
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }, ICONS.trashPanel.map((path, index) => h('path', { key: index, d: path })))
      }

      ctx.effect(() => menus.register({
        id: 'dsh-session-delete-trash.delete',
        target: 'session',
        order: 690,
        resolve: (target) => (target !== null && target !== undefined && typeof target.sessionId === 'string' && target.sessionId !== '')
          ? [{
            id: 'move-to-trash',
            label: t('menuDelete'),
            icon: { key: ICON_KEYS.moveToTrash },
            danger: true,
            separatorBefore: true,
            run: () => { openDeleteFlow(target) },
          }]
          : [],
      }), 'dsh-session-delete-trash: session menu')

      ctx.effect(() => () => {
        if (currentClose !== null) currentClose()
        if (styleTag.parentNode !== null) styleTag.parentNode.removeChild(styleTag)
      }, 'dsh-session-delete-trash: client cleanup')

      console.log('[dsh-session-delete-trash] client ready, lang=' + (dictionaryFor(activeLocaleId()) === DICT.zh ? 'zh' : 'en'))
    }

    return { inject: ['contextMenus', 'slots'], apply }
  },
})
