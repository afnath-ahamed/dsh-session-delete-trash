import { readService } from './services.js'

const LOCALE_NS = 'dshSessionDeleteTrash'
const DICT = {
  en: {
    menuDelete: 'Move session to trash…',
    menuDeleteAllSessions: 'Delete all sessions',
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
    reattachRetryDone: title => `The session was attached to project “${title}”.`,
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
    emptyTrashCount: n => `Empty trash (${n})`,
    boardLabel: 'Trash analytics',
    boardSessions: 'Sessions',
    boardProjects: 'Projects',
    boardSize: 'On-disk size',
    boardAge: 'Oldest session',
    boardRootOnly: n => `${n} ${n === 1 ? 'root session' : 'root sessions'}`,
    boardMixed: (roots, subagents) => `${roots} root · ${subagents} subagent${subagents === 1 ? '' : 's'}`,
    boardLargest: (bytes, name) => `largest ${bytes} · ${name}`,
    boardAvgSize: bytes => `avg ${bytes} / session`,
    boardAgeMinutes: n => `${n} min ago`,
    boardAgeHours: n => `${n} h ago`,
    boardAgeDays: n => `${n} d ago`,
    boardAgeRange: (oldest, newest) => `oldest ${oldest} · newest ${newest}`,
    boardDonutLabel: (bytes, sessions) => `${bytes} across ${sessions} ${sessions === 1 ? 'session' : 'sessions'}`,
    boardDonutCentre: n => `${n} ${n === 1 ? 'session' : 'sessions'}`,
    boardRanking: 'Space by project',
    boardRankNote: n => `${n} ${n === 1 ? 'project' : 'projects'}`,
    boardRankLabel: (name, bytes, share, sessions) => `${name}: ${bytes}, ${share}%, ${sessions} ${sessions === 1 ? 'session' : 'sessions'}`,
    boardOther: n => `${n} more projects`,
    purgeTitle: 'Delete permanently',
    purgeBody: title => `Permanently delete “${title}” from the trash?\n\nThis cannot be undone.`,
    purgeFamilyBody: (title, n) => `Permanently delete “${title}” and its ${n} subagent ${n === 1 ? 'session' : 'sessions'} from the trash?\n\nThis cannot be undone.`,
    purgeAllBody: 'Permanently delete every session in the trash?\n\nThis cannot be undone.',
    purgeDone: n => `Permanently deleted ${n} session(s).`,
    workspaceDeleteTitle: 'Delete all sessions',
    workspaceDeleteBody: title => `Permanently delete every session in “${title}”?\n\nThis includes archived and subagent sessions. The workspace, its settings, and your project files will be kept. Any running work in these sessions will be stopped. This cannot be undone.`,
    workspaceDeleteConfirm: 'Delete all sessions',
    workspaceDeleteDone: n => n === 0
      ? 'There were no sessions to delete.'
      : n === 1 ? 'Permanently deleted 1 session.' : `Permanently deleted ${n} sessions.`,
    workspaceDeletePartial: n => `Some sessions could not be deleted. ${n} ${n === 1 ? 'session remains' : 'sessions remain'} in the workspace; try again.`,
    errNetwork: 'Request failed (service unreachable).',
    errLive: 'This session is still running. Stop it first, then try again.',
    errFamily: 'A subagent in this session’s family is still running. Stop it first; nothing was deleted.',
    errBusy: 'Another session operation is running. Try again when it finishes.',
    errMissing: 'The session or trash entry was not found.',
    errWorkspaceMissing: 'The workspace was not found.',
    errPath: 'The session path failed validation; nothing was deleted.',
    errNotMaterialized: 'This session has no durable log yet; nothing was deleted.',
    errActivity: 'The host activity check is unavailable, so deletion is refused.',
    errUnreadable: 'This trash entry was recovered without its original path and cannot be restored automatically.',
    errProjectFolderMissing: 'The original project folder no longer exists on disk.',
    errWorkspaceUnavailable: 'The project workspace could not be created or updated. Try again.',
    errDeleteUnsupported: 'This Harness host cannot permanently delete sessions.',
    errSessionOwned: 'This session already belongs to another project workspace, so nothing was changed.',
    errIo: 'A filesystem operation failed.',
    errUnknown: 'The operation failed.',
  },
  zh: {
    menuDelete: '移入回收站…',
    menuDeleteAllSessions: '删除全部会话',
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
    reattachRetryDone: title => `已将会话重新关联到项目“${title}”。`,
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
    emptyTrashCount: n => `清空回收站（${n}）`,
    boardLabel: '回收站分析',
    boardSessions: '会话',
    boardProjects: '项目',
    boardSize: '占用空间',
    boardAge: '最早移入',
    boardRootOnly: n => `${n} 个主会话`,
    boardMixed: (roots, subagents) => `${roots} 个主会话 · ${subagents} 个子代理`,
    boardLargest: (bytes, name) => `最大 ${bytes} · ${name}`,
    boardAvgSize: bytes => `平均 ${bytes} / 会话`,
    boardAgeMinutes: n => `${n} 分钟前`,
    boardAgeHours: n => `${n} 小时前`,
    boardAgeDays: n => `${n} 天前`,
    boardAgeRange: (oldest, newest) => `最早 ${oldest} · 最近 ${newest}`,
    boardDonutLabel: (bytes, sessions) => `${bytes}，共 ${sessions} 个会话`,
    boardDonutCentre: n => `${n} 个会话`,
    boardRanking: '各项目占用空间',
    boardRankNote: n => `${n} 个项目`,
    boardRankLabel: (name, bytes, share, sessions) => `${name}：${bytes}，${share}%，${sessions} 个会话`,
    boardOther: n => `另外 ${n} 个项目`,
    purgeTitle: '彻底删除',
    purgeBody: title => `从回收站永久删除“${title}”？\n\n此操作无法撤销。`,
    purgeFamilyBody: (title, n) => `永久删除“${title}”及其 ${n} 个子代理会话？\n\n此操作无法撤销。`,
    purgeAllBody: '永久删除回收站中的全部会话？\n\n此操作无法撤销。',
    purgeDone: n => `已永久删除 ${n} 个会话。`,
    workspaceDeleteTitle: '删除全部会话',
    workspaceDeleteBody: title => `永久删除“${title}”中的全部会话？\n\n包括已归档会话和子代理会话。工作区、其设置及项目文件会保留。这些会话中正在运行的工作将被停止。此操作无法撤销。`,
    workspaceDeleteConfirm: '删除全部会话',
    workspaceDeleteDone: n => n === 0
      ? '没有可删除的会话。'
      : `已永久删除 ${n} 个会话。`,
    workspaceDeletePartial: n => `部分会话未能删除。工作区中仍有 ${n} 个会话，请重试。`,
    errNetwork: '请求失败（服务不可达）。',
    errLive: '该会话仍在运行，请先停止后再试。',
    errFamily: '该会话家族中仍有子代理在运行，请先停止；没有删除任何内容。',
    errBusy: '另一个会话操作正在进行，请稍后再试。',
    errMissing: '未找到该会话或回收站条目。',
    errWorkspaceMissing: '未找到该工作区。',
    errPath: '会话路径未通过校验；没有删除任何内容。',
    errNotMaterialized: '该会话还没有落盘日志；没有删除任何内容。',
    errActivity: '宿主的活动检查不可用，因此拒绝删除。',
    errUnreadable: '该回收站条目是在缺少原始路径的情况下恢复的，无法自动还原。',
    errProjectFolderMissing: '原始项目文件夹已不在磁盘上。',
    errWorkspaceUnavailable: '无法创建或更新项目工作区，请重试。',
    errDeleteUnsupported: '当前 Harness 宿主无法永久删除会话。',
    errSessionOwned: '该会话已属于另一个项目工作区，未做任何更改。',
    errIo: '文件系统操作失败。',
    errUnknown: '操作失败。',
  },
}

export function createTranslator(ctx) {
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
  return { t, activeLocaleId }
}

export { LOCALE_NS }
