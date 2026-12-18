import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  isAiCommentDeleteResult,
  isAiCommentResult,
  isAiCommentWriteResult,
  isAiReplyResult,
  type AiComment,
  type AiCommentDeleteResult,
  type AiCommentResult,
  type AiCommentWriteResult,
  type AiReplyResult,
  type AskAiInput,
  type CommentProjectInput,
  type CommentReplyInput,
  type CommentRequest,
  type KeptRangesInput,
  type RemovedComments,
} from '@shared/ai-comments'
import { defaultAiSettings, parseAiSettings, type AiSettings } from '@shared/ai-settings'
import {
  isLmHostInfo,
  isLmInstanceRead,
  isLmLoadEstimate,
  isLmLoadResult,
  type LmHostInfo,
  type LmInstanceRead,
  type LmLoadEstimate,
  type LmLoadResult,
  type LmLoadRequest,
} from '@shared/lm-host'
import {
  DEFAULT_BRIEFS_MAX_CHARS,
  isBriefResult,
  isBriefViewList,
  type BriefResult,
  type BriefView,
} from '@shared/ai-briefs'
import { tempMark, tempMs } from '@shared/temp-timing'
import { isDayNoteResult, type DayNote } from '@shared/day-note'
import { defaultTheme, parseThemeDocument, type ThemeDocument } from '@shared/theme'
import {
  isAck,
  isActivityCountList,
  isAiConnectionResult,
  isCanvasImageList,
  isCarryRun,
  isCarryRunList,
  isContinuationList,
  isContinuationWriteResult,
  isDayLoad,
  isDeleteResult,
  isEarlierTaskList,
  isImageResult,
  isMapData,
  isIdeaList,
  isMenuAction,
  isOrganizeResult,
  isTask,
  isTaskChainStateList,
  isTopicWriteResult,
  isWriteResult,
  type Ack,
  type AiConnectionResult,
  type BranchlogApi,
  type CarryRun,
  type ContinuationWriteResult,
  type CopyIdeaInput,
  type CreateBranchInput,
  type CreateContinuationInput,
  type CreateTaskInput,
  type DeleteResult,
  type ImageDeleteInput,
  type ImageDropInput,
  type ImagePasteInput,
  type ImageRecord,
  type ImageResult,
  type ImageSizeInput,
  type LayoutCommit,
  type MapData,
  type MapLayoutMode,
  type MapPosition,
  type OrganizeInput,
  type OrganizeResult,
  type RemovedTasks,
  type Task,
  type TaskDropInput,
  type ThemeWriteResult,
  type TopicAssignInput,
  type TopicCreateInput,
  type TopicDismissInput,
  type TopicPosition,
  type TopicRenameInput,
  type TopicState,
  type TopicWriteResult,
  type UpdateTaskInput,
  type WriteResult,
} from '@shared/types'
import { bootTheme } from './theme-boot'

tempMark('preload-start')
bootTheme()

const failed: WriteResult = { ok: false }
const deleteFailed: DeleteResult = { ok: false }

function readWriteResult(value: unknown): WriteResult {
  return isWriteResult(value) ? value : failed
}

function readBriefResult(value: unknown): BriefResult {
  return isBriefResult(value) ? value : { ok: false, message: 'Could not complete that request' }
}

function readTopicWrite(value: unknown): TopicWriteResult {
  return isTopicWriteResult(value) ? value : { ok: false, state: null, message: 'Could not save that topic.' }
}

function readTheme(): ThemeDocument {
  try {
    return parseThemeDocument(ipcRenderer.sendSync('settings:theme'))
  } catch (error) {
    console.error(error)
    return defaultTheme()
  }
}

const api: BranchlogApi = {
  tasks: {
    listByDate: async (date) => {
      tempMark('ipc-send', { channel: 'tasks:listByDate' })
      const started = performance.now()
      const value: unknown = await ipcRenderer.invoke('tasks:listByDate', date)
      tempMark('ipc-recv', { channel: 'tasks:listByDate', roundTripMs: tempMs(started) })
      if (!isDayLoad(value)) throw new Error('Could not complete that request')
      return value
    },
    createSync: (input: CreateTaskInput) => {
      return readWriteResult(ipcRenderer.sendSync('tasks:createSync', input))
    },
    createBranchSync: (input: CreateBranchInput) => {
      return readWriteResult(ipcRenderer.sendSync('tasks:createBranchSync', input))
    },
    createContinuationSync: (input: CreateContinuationInput): ContinuationWriteResult => {
      const value: unknown = ipcRenderer.sendSync('tasks:createContinuationSync', input)
      return isContinuationWriteResult(value) ? value : { ok: false }
    },
    continuations: async (date) => {
      const value: unknown = await ipcRenderer.invoke('tasks:continuations', date)
      if (!isContinuationList(value)) throw new Error('Could not complete that request')
      return value
    },
    searchEarlier: async (query) => {
      const value: unknown = await ipcRenderer.invoke('tasks:searchEarlier', query)
      if (!isEarlierTaskList(value)) throw new Error('Could not complete that request')
      return value
    },
    ideas: async () => {
      const value: unknown = await ipcRenderer.invoke('tasks:ideas')
      if (!isIdeaList(value)) throw new Error('Could not complete that request')
      return value
    },
    copyIdeaSync: (input: CopyIdeaInput): ContinuationWriteResult => {
      const value: unknown = ipcRenderer.sendSync('tasks:copyIdeaSync', input)
      return isContinuationWriteResult(value) ? value : { ok: false }
    },
    update: async (input: UpdateTaskInput) => {
      const value: unknown = await ipcRenderer.invoke('tasks:update', input)
      if (!isTask(value)) throw new Error('Could not complete that request')
      return value
    },
    updateSync: (input: UpdateTaskInput) => {
      return readWriteResult(ipcRenderer.sendSync('tasks:updateSync', input))
    },
    setDropped: async (input: TaskDropInput) => {
      const value: unknown = await ipcRenderer.invoke('tasks:setDropped', input)
      if (!isTask(value)) throw new Error('Could not complete that request')
      return value
    },
    replaceDaySync: (date: string, tasks: Task[]): Ack => {
      const value: unknown = ipcRenderer.sendSync('tasks:replaceDay', { date, tasks })
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    deleteSync: (id) => {
      const value: unknown = ipcRenderer.sendSync('tasks:deleteSync', id)
      return isDeleteResult(value) ? value : deleteFailed
    },
    restoreSync: (removed: RemovedTasks): Ack => {
      const value: unknown = ipcRenderer.sendSync('tasks:restore', removed)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    activityCounts: async () => {
      const value: unknown = await ipcRenderer.invoke('tasks:activityCounts')
      if (!isActivityCountList(value)) throw new Error('Could not complete that request')
      return value
    },
    chainStates: async (ids) => {
      const value: unknown = await ipcRenderer.invoke('tasks:chainStates', ids)
      if (!isTaskChainStateList(value)) throw new Error('Could not complete that request')
      return value
    },
  },
  map: {
    load: async (): Promise<MapData> => {
      const value: unknown = await ipcRenderer.invoke('map:load')
      if (!isMapData(value)) throw new Error('Could not load the concept map')
      return value
    },
    savePositions: async (points: MapPosition[]): Promise<Ack> => {
      const value: unknown = await ipcRenderer.invoke('map:savePositions', points)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
  },
  topics: {
    create: async (input: TopicCreateInput): Promise<TopicWriteResult> =>
      readTopicWrite(await ipcRenderer.invoke('topics:create', input)),
    rename: async (input: TopicRenameInput): Promise<TopicWriteResult> =>
      readTopicWrite(await ipcRenderer.invoke('topics:rename', input)),
    remove: async (id: string): Promise<TopicWriteResult> =>
      readTopicWrite(await ipcRenderer.invoke('topics:remove', id)),
    assign: async (input: TopicAssignInput): Promise<TopicWriteResult> =>
      readTopicWrite(await ipcRenderer.invoke('topics:assign', input)),
    dismiss: async (input: TopicDismissInput): Promise<Ack> => {
      const value: unknown = await ipcRenderer.invoke('topics:dismiss', input)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    replaceSync: (state: TopicState): Ack => {
      const value: unknown = ipcRenderer.sendSync('topics:replace', state)
      if (!isTopicWriteResult(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    savePositionsSync: (positions: TopicPosition[]): Ack => {
      const value: unknown = ipcRenderer.sendSync('topics:savePositions', positions)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
  },
  images: {
    listByDate: async (date) => {
      const value: unknown = await ipcRenderer.invoke('images:listByDate', date)
      if (!isCanvasImageList(value)) throw new Error('Could not complete that request')
      return value
    },
    paste: async (input: ImagePasteInput): Promise<ImageResult> => {
      const value: unknown = await ipcRenderer.invoke('images:paste', input)
      return isImageResult(value) ? value : { ok: false }
    },
    drop: async (input: ImageDropInput): Promise<ImageResult> => {
      const value: unknown = await ipcRenderer.invoke('images:drop', input)
      return isImageResult(value) ? value : { ok: false }
    },
    resizeSync: (input: ImageSizeInput): Ack => {
      const value: unknown = ipcRenderer.sendSync('images:resize', input)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    replaceSync: (date: string, images: ImageRecord[]): Ack => {
      const value: unknown = ipcRenderer.sendSync('images:replace', { date, images })
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    deleteSync: (input: ImageDeleteInput): Ack => {
      const value: unknown = ipcRenderer.sendSync('images:delete', input)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
  },
  settings: {
    autoSeparate: () => ipcRenderer.sendSync('settings:autoSeparate') === true,
    setAutoSeparate: (on: boolean): Ack => {
      const value: unknown = ipcRenderer.sendSync('settings:setAutoSeparate', on)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    swipeToPan: () => ipcRenderer.sendSync('settings:swipeToPan') === true,
    setSwipeToPan: (on: boolean): Ack => {
      const value: unknown = ipcRenderer.sendSync('settings:setSwipeToPan', on)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    autoCarry: () => ipcRenderer.sendSync('settings:autoCarry') === true,
    setAutoCarry: (on: boolean): Ack => {
      const value: unknown = ipcRenderer.sendSync('settings:setAutoCarry', on)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    highlightCarried: () => ipcRenderer.sendSync('settings:highlightCarried') === true,
    setHighlightCarried: (on: boolean): Ack => {
      const value: unknown = ipcRenderer.sendSync('settings:setHighlightCarried', on)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    mapExpandChains: () => ipcRenderer.sendSync('settings:mapExpandChains') === true,
    setMapExpandChains: (on: boolean): Ack => {
      const value: unknown = ipcRenderer.sendSync('settings:setMapExpandChains', on)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    mapLayout: (): MapLayoutMode => ipcRenderer.sendSync('settings:mapLayout') === 'timeline' ? 'timeline' : 'mind',
    setMapLayout: (mode: MapLayoutMode): Ack => {
      const value: unknown = ipcRenderer.sendSync('settings:setMapLayout', mode)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    theme: () => readTheme(),
    setTheme: (theme: ThemeDocument): ThemeWriteResult => {
      const value: unknown = ipcRenderer.sendSync('settings:setTheme', theme)
      if (typeof value === 'object' && value !== null && 'ok' in value && (value as { ok: unknown }).ok === true) {
        return { ok: true }
      }
      const message =
        typeof value === 'object' && value !== null && 'message' in value && typeof (value as { message: unknown }).message === 'string'
          ? (value as { message: string }).message
          : 'Could not save the theme.'
      return { ok: false, message }
    },
  },
  layout: {
    commitSync: (input: LayoutCommit): Ack => {
      const value: unknown = ipcRenderer.sendSync('layout:commit', input)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
  },
  ai: {
    settings: (): AiSettings => {
      try {
        return parseAiSettings(ipcRenderer.sendSync('ai:settings'))
      } catch (error) {
        console.error(error)
        return defaultAiSettings()
      }
    },
    setSettings: (settings: AiSettings): ThemeWriteResult => {
      const value: unknown = ipcRenderer.sendSync('ai:setSettings', settings)
      if (typeof value === 'object' && value !== null && 'ok' in value && (value as { ok: unknown }).ok === true) {
        return { ok: true }
      }
      const message =
        typeof value === 'object' && value !== null && 'message' in value && typeof (value as { message: unknown }).message === 'string'
          ? (value as { message: string }).message
          : 'Could not save the AI settings.'
      return { ok: false, message }
    },
    testConnection: async (baseUrl: string): Promise<AiConnectionResult> => {
      const value: unknown = await ipcRenderer.invoke('ai:testConnection', baseUrl)
      if (!isAiConnectionResult(value)) return { ok: false, message: 'Could not complete that request' }
      return value
    },
    hostInfo: async (input: { baseUrl: string; force?: boolean }): Promise<LmHostInfo> => {
      const value: unknown = await ipcRenderer.invoke('ai:hostInfo', input)
      if (!isLmHostInfo(value)) {
        return { ok: false, message: 'Could not read LM Studio.', models: [], totalMemoryBytes: 0, freeMemoryBytes: 0 }
      }
      return value
    },
    instances: async (): Promise<LmInstanceRead> => {
      const value: unknown = await ipcRenderer.invoke('ai:instances')
      if (!isLmInstanceRead(value)) return { ok: false, message: 'Could not read the loaded models.', instances: [] }
      return value
    },
    estimateLoad: async (input: LmLoadRequest): Promise<LmLoadEstimate> => {
      const value: unknown = await ipcRenderer.invoke('ai:estimateLoad', input)
      if (!isLmLoadEstimate(value)) {
        return { ok: false, message: 'Could not estimate that load.', estimatedBytes: null, contextTokens: null, verdict: '' }
      }
      return value
    },
    applyLoad: async (input: LmLoadRequest): Promise<LmLoadResult> => {
      const value: unknown = await ipcRenderer.invoke('ai:applyLoad', input)
      if (!isLmLoadResult(value)) return { ok: false, message: 'Could not reload the model.', contextTokens: null, parallel: null }
      return value
    },
    requestComment: async (input: CommentRequest): Promise<AiCommentResult> => {
      const value: unknown = await ipcRenderer.invoke('ai:requestComment', input)
      return isAiCommentResult(value) ? value : { kind: 'none' }
    },
    ask: async (input: AskAiInput): Promise<AiCommentResult> => {
      const value: unknown = await ipcRenderer.invoke('ai:ask', input)
      return isAiCommentResult(value) ? value : { kind: 'none' }
    },
    organize: async (input: OrganizeInput): Promise<OrganizeResult> => {
      const value: unknown = await ipcRenderer.invoke('ai:organize', input)
      return isOrganizeResult(value) ? value : { kind: 'none' }
    },
    cancel: (requestId: string): void => {
      ipcRenderer.send('ai:cancel', requestId)
    },
    reply: async (input: CommentReplyInput): Promise<AiReplyResult> => {
      const value: unknown = await ipcRenderer.invoke('ai:reply', input)
      return isAiReplyResult(value) ? value : { kind: 'none' }
    },
    setCommentStatusSync: (id: string, status: 'open' | 'resolved'): AiCommentWriteResult => {
      const value: unknown = ipcRenderer.sendSync('ai:setCommentStatus', { id, status })
      return isAiCommentWriteResult(value) ? value : { ok: false }
    },
    setCommentProjectSync: (input: CommentProjectInput): AiCommentWriteResult => {
      const value: unknown = ipcRenderer.sendSync('ai:setCommentProject', input)
      return isAiCommentWriteResult(value) ? value : { ok: false }
    },
    setKeptRangesSync: (input: KeptRangesInput): AiCommentWriteResult => {
      const value: unknown = ipcRenderer.sendSync('ai:setKeptRanges', input)
      return isAiCommentWriteResult(value) ? value : { ok: false }
    },
    deleteCommentSync: (id: string): AiCommentDeleteResult => {
      const value: unknown = ipcRenderer.sendSync('ai:deleteComment', id)
      return isAiCommentDeleteResult(value) ? value : { ok: false }
    },
    restoreCommentsSync: (removed: RemovedComments): Ack => {
      const value: unknown = ipcRenderer.sendSync('ai:restoreComments', removed)
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
    replaceCommentsSync: (date: string, comments: AiComment[]): Ack => {
      const value: unknown = ipcRenderer.sendSync('ai:replaceComments', { date, comments })
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
  },
  briefs: {
    list: async (): Promise<BriefView[]> => {
      const value: unknown = await ipcRenderer.invoke('briefs:list')
      if (!isBriefViewList(value)) throw new Error('Could not load the briefs')
      return value
    },
    linkFolder: async (): Promise<BriefResult> => readBriefResult(await ipcRenderer.invoke('briefs:linkFolder')),
    linkFiles: async (): Promise<BriefResult> => readBriefResult(await ipcRenderer.invoke('briefs:linkFiles')),
    refresh: async (id: string): Promise<BriefResult> => readBriefResult(await ipcRenderer.invoke('briefs:refresh', id)),
    remove: async (id: string): Promise<BriefResult> => readBriefResult(await ipcRenderer.invoke('briefs:remove', id)),
    setEnabled: async (id: string, on: boolean): Promise<BriefResult> =>
      readBriefResult(await ipcRenderer.invoke('briefs:setEnabled', { id, on })),
    setAlwaysInclude: async (id: string, on: boolean): Promise<BriefResult> =>
      readBriefResult(await ipcRenderer.invoke('briefs:setAlwaysInclude', { id, on })),
    rename: async (id: string, name: string): Promise<BriefResult> =>
      readBriefResult(await ipcRenderer.invoke('briefs:setName', { id, name })),
    maxCharsSync: (): number => {
      const value: unknown = ipcRenderer.sendSync('briefs:maxChars')
      return typeof value === 'number' && Number.isInteger(value) ? value : DEFAULT_BRIEFS_MAX_CHARS
    },
    setMaxCharsSync: (value: number): Ack => {
      const result: unknown = ipcRenderer.sendSync('briefs:setMaxChars', value)
      if (!isAck(result) || !result.ok) return { ok: false }
      return { ok: true }
    },
  },
  dayNote: {
    get: async (date): Promise<DayNote | null> => {
      const value: unknown = await ipcRenderer.invoke('dayNote:get', date)
      if (!isDayNoteResult(value)) throw new Error('Could not load the day note')
      return value
    },
    setSync: (date, text): Ack => {
      const value: unknown = ipcRenderer.sendSync('dayNote:set', { dateKey: date, text })
      if (!isAck(value) || !value.ok) return { ok: false }
      return { ok: true }
    },
  },
  onMenuAction: (callback) => {
    const listener = (_event: IpcRendererEvent, action: unknown): void => {
      if (isMenuAction(action)) callback(action)
    }
    ipcRenderer.on('menu:action', listener)
    return () => ipcRenderer.removeListener('menu:action', listener)
  },
  onResume: (callback) => {
    const listener = (): void => {
      callback()
    }
    ipcRenderer.on('clock:resume', listener)
    return () => ipcRenderer.removeListener('clock:resume', listener)
  },
  carry: {
    ready: (): CarryRun[] => {
      const value: unknown = ipcRenderer.sendSync('carry:ready')
      if (!isCarryRunList(value)) throw new Error('Could not carry unfinished tasks.')
      return value
    },
    onApplied: (callback) => {
      const listener = (_event: IpcRendererEvent, payload: unknown): void => {
        if (isCarryRun(payload)) callback(payload)
      }
      ipcRenderer.on('carry:applied', listener)
      return () => ipcRenderer.removeListener('carry:applied', listener)
    },
  },
}

contextBridge.exposeInMainWorld('branchlog', api)
tempMark('preload-end')
