import type { BriefResult, BriefView } from './ai-briefs'
import type {
  AiComment,
  AiCommentDeleteResult,
  AiCommentResult,
  AiCommentWriteResult,
  AiReplyResult,
  AskAiInput,
  CommentReplyInput,
  CommentProjectInput,
  CommentRequest,
  KeptRangesInput,
  RemovedComments,
} from './ai-comments'
import { isAiComment, isAiCommentList } from './ai-comments'
import type { AiSettings } from './ai-settings'
import type { LmHostInfo, LmInstanceRead, LmLoadEstimate, LmLoadResult, LmLoadRequest } from './lm-host'
import type { DayNote } from './day-note'
import type { TaskStatus } from './task-status'
import { isCheckedStatus, isTaskStatus } from './task-status'
import type { ThemeDocument } from './theme'

export type TaskSide = 'main' | 'right'

export interface Task {
  id: string
  text: string
  status: TaskStatus
  // Derived from `status`, never stored beside it: 'checked' is the only status that is work done.
  done: boolean
  dateCreated: string
  dateCompleted: string | null
  parentId: string | null
  x: number
  y: number
  width: number
  height: number
  side: TaskSide
  orderIndex: number
  carriedFromId: string | null
  chainId: string
  droppedAt: string | null
  projectId: string | null
  projectHoldDismissed: boolean
}

export interface CreateTaskInput {
  id: string
  dateCreated: string
  text: string
  afterId: string | null
  projectId?: string | null
}

export interface CreateBranchInput {
  id: string
  parentId: string
  text: string
  x: number
  y: number
  projectId?: string | null
}

export interface CreateContinuationInput {
  id: string
  parentId: string
  text: string
}

export interface Continuation {
  taskId: string
  parentId: string
  parentText: string
  parentDate: string
}

export interface EarlierTask {
  id: string
  text: string
  dateCreated: string
  done: boolean
}

// One parked idea in the backlog. It is an ordinary task row in the 'idea' state, so the backlog
// needs no table of its own; the note is that day's context, not a copy of it.
export interface IdeaEntry {
  id: string
  text: string
  dateCreated: string
  projectId: string | null
  contextNote: string
}

export interface CopyIdeaInput {
  id: string
  parentId: string
  text: string
  afterId: string | null
}

export interface UpdateTaskInput {
  id: string
  text?: string
  status?: TaskStatus
  x?: number
  y?: number
  width?: number
  height?: number
  projectId?: string | null
  projectHoldDismissed?: boolean
}

export interface TaskDropInput {
  id: string
  dropped: boolean
}

export interface ActivityCount {
  date: string
  count: number
}

export type TaskChainStateKind = 'open' | 'done' | 'dropped' | 'finished-later'

export interface TaskChainState {
  id: string
  state: TaskChainStateKind
  date: string | null
  copyId: string | null
  copyDate: string | null
  carriedFromDay: string | null
  carriedDays: number
}

export type MenuAction =
  | 'new-task'
  | 'today'
  | 'prev-day'
  | 'next-day'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'select-all'
  | 'branch-task'
  | 'earlier-task'
  | 'theme-lab'
  | 'ai-settings'
  | 'show-calendar'
  | 'show-map'

export interface MapPosition {
  taskId: string
  x: number
  y: number
}

export type TopicColor = 'accent-dot' | 'carried' | 'edge-ai' | 'finished-later' | 'dropped'

export interface Topic {
  id: string
  name: string
  color: TopicColor
  createdAt: string
}

export interface TopicLink {
  chainId: string
  topicId: string
}

export interface TopicPosition {
  topicId: string
  x: number
  y: number
}

export interface TopicState {
  topics: Topic[]
  links: TopicLink[]
  positions: TopicPosition[]
}

export interface TopicCreateInput {
  id: string
  name: string
  color: TopicColor
}

export interface TopicRenameInput {
  id: string
  name: string
  color: TopicColor
}

export interface TopicAssignInput {
  chainId: string
  topicId: string | null
}

export interface TopicWriteResult {
  ok: boolean
  state: TopicState | null
  message: string | null
}

export type MapLayoutMode = 'mind' | 'timeline'

// One row of an "Organize with AI" answer: a chain, and the topic it is offered. A null topicId is
// the model asking for a topic that does not exist yet. Nothing is written until the user accepts.
export interface TopicSuggestion {
  chainId: string
  topicId: string | null
  topicName: string
}

export interface TopicDismissal {
  chainId: string
  topicName: string
}

export interface TopicDismissInput {
  chainId: string
  topicName: string
}

export interface OrganizeInput {
  requestId: string
}

export type OrganizeResult =
  | { kind: 'suggestions'; suggestions: TopicSuggestion[] }
  // The host could not be reached. The wording belongs to the page, as it does for an Ask AI answer.
  | { kind: 'offline' }
  // The AI is switched off in the settings, so the button had nothing to ask.
  | { kind: 'disabled' }
  | { kind: 'none' }

export interface MapTask {
  id: string
  text: string
  dateCreated: string
  dateCompleted: string | null
  droppedAt: string | null
  parentId: string | null
  carriedFromId: string | null
  chainId: string
  orderIndex: number
  mapX: number | null
  mapY: number | null
}

export interface MapData {
  tasks: MapTask[]
  states: TaskChainState[]
  topics: Topic[]
  chainTopics: TopicLink[]
  topicPositions: TopicPosition[]
}

export interface CarryLink {
  id: string
  carriedFromId: string | null
}

export interface ParentLink {
  id: string
  parentId: string
}

export interface CarryRun {
  id: string
  date: string
  tasks: Task[]
}

export interface RemovedTasks {
  tasks: Task[]
  mapPositions: MapPosition[]
  carryLinks: CarryLink[]
  parentLinks: ParentLink[]
  comments: AiComment[]
}

/** A delete plus the answer the undo message needs: does this chain come back tomorrow? */
export interface TaskRemoval {
  removed: RemovedTasks
  willCarry: boolean
}

export interface DayLoad {
  tasks: Task[]
  comments: AiComment[]
}

export interface LayoutPoint {
  id: string
  x: number
  y: number
}

export interface LayoutCommit {
  tasks: LayoutPoint[]
  images: LayoutPoint[]
  comments: LayoutPoint[]
}

export interface ImageCrop {
  cropLeft: number
  cropTop: number
  cropRight: number
  cropBottom: number
}

export interface CanvasImage extends ImageCrop {
  id: string
  dateKey: string
  fileName: string
  x: number
  y: number
  width: number
  height: number
  src: string
}

export interface ImagePasteInput {
  id: string
  dateKey: string
  x: number
  y: number
}

export interface ImageDropInput {
  id: string
  dateKey: string
  x: number
  y: number
  bytes: Uint8Array
}

export interface ImageSizeInput extends ImageCrop {
  id: string
  x: number
  y: number
  width: number
  height: number
}

export interface ImageDeleteInput {
  ids: string[]
}

export interface ImageRecord extends ImageCrop {
  id: string
  dateKey: string
  fileName: string
  x: number
  y: number
  width: number
  height: number
}

export type Ack = { ok: true } | { ok: false }

export type ThemeWriteResult = { ok: true } | { ok: false; message: string }

export type WriteResult =
  | { ok: true; task: Task }
  | { ok: false }

export type ContinuationWriteResult =
  | { ok: true; task: Task; continuation: Continuation }
  | { ok: false }

export type DeleteResult =
  | { ok: true; removed: RemovedTasks; willCarry: boolean }
  | { ok: false }

export type ImageResult = { ok: true; image: CanvasImage } | { ok: false }

export type AiConnectionResult = { ok: true; models: string[] } | { ok: false; message: string }

export interface BranchlogApi {
  tasks: {
    listByDate: (date: string) => Promise<DayLoad>
    createSync: (input: CreateTaskInput) => WriteResult
    createBranchSync: (input: CreateBranchInput) => WriteResult
    createContinuationSync: (input: CreateContinuationInput) => ContinuationWriteResult
    continuations: (date: string) => Promise<Continuation[]>
    searchEarlier: (query: string) => Promise<EarlierTask[]>
    ideas: () => Promise<IdeaEntry[]>
    copyIdeaSync: (input: CopyIdeaInput) => ContinuationWriteResult
    update: (input: UpdateTaskInput) => Promise<Task>
    updateSync: (input: UpdateTaskInput) => WriteResult
    setDropped: (input: TaskDropInput) => Promise<Task>
    replaceDaySync: (date: string, tasks: Task[]) => Ack
    deleteSync: (id: string) => DeleteResult
    restoreSync: (removed: RemovedTasks) => Ack
    activityCounts: () => Promise<ActivityCount[]>
    chainStates: (ids: string[]) => Promise<TaskChainState[]>
  }
  map: {
    load: () => Promise<MapData>
    savePositions: (points: MapPosition[]) => Promise<Ack>
  }
  topics: {
    create: (input: TopicCreateInput) => Promise<TopicWriteResult>
    rename: (input: TopicRenameInput) => Promise<TopicWriteResult>
    remove: (id: string) => Promise<TopicWriteResult>
    assign: (input: TopicAssignInput) => Promise<TopicWriteResult>
    dismiss: (input: TopicDismissInput) => Promise<Ack>
    replaceSync: (state: TopicState) => Ack
    savePositionsSync: (positions: TopicPosition[]) => Ack
  }
  images: {
    listByDate: (date: string) => Promise<CanvasImage[]>
    paste: (input: ImagePasteInput) => Promise<ImageResult>
    drop: (input: ImageDropInput) => Promise<ImageResult>
    resizeSync: (input: ImageSizeInput) => Ack
    replaceSync: (date: string, images: ImageRecord[]) => Ack
    deleteSync: (input: ImageDeleteInput) => Ack
  }
  settings: {
    autoSeparate: () => boolean
    setAutoSeparate: (on: boolean) => Ack
    swipeToPan: () => boolean
    setSwipeToPan: (on: boolean) => Ack
    autoCarry: () => boolean
    setAutoCarry: (on: boolean) => Ack
    highlightCarried: () => boolean
    setHighlightCarried: (on: boolean) => Ack
    mapExpandChains: () => boolean
    setMapExpandChains: (on: boolean) => Ack
    mapLayout: () => MapLayoutMode
    setMapLayout: (mode: MapLayoutMode) => Ack
    theme: () => ThemeDocument
    setTheme: (theme: ThemeDocument) => ThemeWriteResult
  }
  layout: {
    commitSync: (input: LayoutCommit) => Ack
  }
  ai: {
    settings: () => AiSettings
    setSettings: (settings: AiSettings) => ThemeWriteResult
    testConnection: (baseUrl: string) => Promise<AiConnectionResult>
    hostInfo: (input: { baseUrl: string; force?: boolean }) => Promise<LmHostInfo>
    instances: () => Promise<LmInstanceRead>
    estimateLoad: (input: LmLoadRequest) => Promise<LmLoadEstimate>
    applyLoad: (input: LmLoadRequest) => Promise<LmLoadResult>
    requestComment: (input: CommentRequest) => Promise<AiCommentResult>
    ask: (input: AskAiInput) => Promise<AiCommentResult>
    organize: (input: OrganizeInput) => Promise<OrganizeResult>
    cancel: (requestId: string) => void
    reply: (input: CommentReplyInput) => Promise<AiReplyResult>
    setCommentStatusSync: (id: string, status: 'open' | 'resolved') => AiCommentWriteResult
    setCommentProjectSync: (input: CommentProjectInput) => AiCommentWriteResult
    setKeptRangesSync: (input: KeptRangesInput) => AiCommentWriteResult
    deleteCommentSync: (id: string) => AiCommentDeleteResult
    restoreCommentsSync: (removed: RemovedComments) => Ack
    replaceCommentsSync: (date: string, comments: AiComment[]) => Ack
  }
  briefs: {
    list: () => Promise<BriefView[]>
    linkFolder: () => Promise<BriefResult>
    linkFiles: () => Promise<BriefResult>
    refresh: (id: string) => Promise<BriefResult>
    setEnabled: (id: string, on: boolean) => Promise<BriefResult>
    setAlwaysInclude: (id: string, on: boolean) => Promise<BriefResult>
    rename: (id: string, name: string) => Promise<BriefResult>
    remove: (id: string) => Promise<BriefResult>
    maxCharsSync: () => number
    setMaxCharsSync: (value: number) => Ack
  }
  dayNote: {
    get: (date: string) => Promise<DayNote | null>
    setSync: (date: string, text: string) => Ack
  }
  onMenuAction: (callback: (action: MenuAction) => void) => () => void
  onResume: (callback: () => void) => () => void
  carry: {
    ready: () => CarryRun[]
    onApplied: (callback: (run: CarryRun) => void) => () => void
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isTask(value: unknown): value is Task {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.text === 'string' &&
    isTaskStatus(value.status) &&
    typeof value.done === 'boolean' &&
    value.done === isCheckedStatus(value.status) &&
    typeof value.dateCreated === 'string' &&
    (value.dateCompleted === null || typeof value.dateCompleted === 'string') &&
    (value.parentId === null || typeof value.parentId === 'string') &&
    typeof value.x === 'number' &&
    typeof value.y === 'number' &&
    typeof value.width === 'number' &&
    typeof value.height === 'number' &&
    (value.side === 'main' || value.side === 'right') &&
    typeof value.orderIndex === 'number' &&
    (value.carriedFromId === null || typeof value.carriedFromId === 'string') &&
    typeof value.chainId === 'string' &&
    value.chainId.length > 0 &&
    (value.droppedAt === null || typeof value.droppedAt === 'string') &&
    (value.projectId === null || typeof value.projectId === 'string') &&
    typeof value.projectHoldDismissed === 'boolean'
  )
}

export function isWriteResult(value: unknown): value is WriteResult {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return false
  if (value.ok === false) return true
  return isTask(value.task)
}

export function isContinuation(value: unknown): value is Continuation {
  if (!isRecord(value)) return false
  return (
    typeof value.taskId === 'string' &&
    typeof value.parentId === 'string' &&
    typeof value.parentText === 'string' &&
    typeof value.parentDate === 'string'
  )
}

export function isContinuationList(value: unknown): value is Continuation[] {
  return Array.isArray(value) && value.every(isContinuation)
}

export function isContinuationWriteResult(value: unknown): value is ContinuationWriteResult {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return false
  if (value.ok === false) return true
  return isTask(value.task) && isContinuation(value.continuation)
}

export function isEarlierTask(value: unknown): value is EarlierTask {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.text === 'string' &&
    typeof value.dateCreated === 'string' &&
    typeof value.done === 'boolean'
  )
}

export function isEarlierTaskList(value: unknown): value is EarlierTask[] {
  return Array.isArray(value) && value.every(isEarlierTask)
}

export function isTaskList(value: unknown): value is Task[] {
  return Array.isArray(value) && value.every(isTask)
}

export function isIdeaEntry(value: unknown): value is IdeaEntry {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.text === 'string' &&
    typeof value.dateCreated === 'string' &&
    (value.projectId === null || typeof value.projectId === 'string') &&
    typeof value.contextNote === 'string'
  )
}

export function isIdeaList(value: unknown): value is IdeaEntry[] {
  return Array.isArray(value) && value.every(isIdeaEntry)
}

export function isCarryLink(value: unknown): value is CarryLink {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && (value.carriedFromId === null || typeof value.carriedFromId === 'string')
}

function isParentLink(value: unknown): value is ParentLink {
  return isRecord(value) && typeof value.id === 'string' && typeof value.parentId === 'string'
}

export function isCarryRun(value: unknown): value is CarryRun {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && typeof value.date === 'string' && isTaskList(value.tasks)
}

export function isCarryRunList(value: unknown): value is CarryRun[] {
  return Array.isArray(value) && value.every(isCarryRun)
}

export function isMapPosition(value: unknown): value is MapPosition {
  if (!isRecord(value)) return false
  return typeof value.taskId === 'string' && typeof value.x === 'number' && typeof value.y === 'number'
}

export function isMapTask(value: unknown): value is MapTask {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.text === 'string' &&
    typeof value.dateCreated === 'string' &&
    (value.dateCompleted === null || typeof value.dateCompleted === 'string') &&
    (value.droppedAt === null || typeof value.droppedAt === 'string') &&
    (value.parentId === null || typeof value.parentId === 'string') &&
    (value.carriedFromId === null || typeof value.carriedFromId === 'string') &&
    typeof value.chainId === 'string' &&
    value.chainId.length > 0 &&
    typeof value.orderIndex === 'number' &&
    (value.mapX === null || typeof value.mapX === 'number') &&
    (value.mapY === null || typeof value.mapY === 'number')
  )
}

export function isMapData(value: unknown): value is MapData {
  return (
    isRecord(value) &&
    Array.isArray(value.tasks) &&
    value.tasks.every(isMapTask) &&
    isTaskChainStateList(value.states) &&
    isTopicStateList(value)
  )
}

const TOPIC_COLOR_IDS: TopicColor[] = ['accent-dot', 'carried', 'edge-ai', 'finished-later', 'dropped']

function isTopicColor(value: unknown): value is TopicColor {
  return TOPIC_COLOR_IDS.includes(value as TopicColor)
}

export function isTopic(value: unknown): value is Topic {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.name === 'string' &&
    isTopicColor(value.color) &&
    typeof value.createdAt === 'string'
  )
}

export function isTopicLink(value: unknown): value is TopicLink {
  if (!isRecord(value)) return false
  return typeof value.chainId === 'string' && typeof value.topicId === 'string'
}

export function isTopicPosition(value: unknown): value is TopicPosition {
  if (!isRecord(value)) return false
  return typeof value.topicId === 'string' && typeof value.x === 'number' && typeof value.y === 'number'
}

export function isTopicSuggestion(value: unknown): value is TopicSuggestion {
  if (!isRecord(value)) return false
  const topicId = value.topicId
  return (
    typeof value.chainId === 'string' &&
    (topicId === null || typeof topicId === 'string') &&
    typeof value.topicName === 'string'
  )
}

export function isOrganizeResult(value: unknown): value is OrganizeResult {
  if (!isRecord(value) || typeof value.kind !== 'string') return false
  if (value.kind === 'none' || value.kind === 'disabled' || value.kind === 'offline') return true
  if (value.kind === 'suggestions') return Array.isArray(value.suggestions) && value.suggestions.every(isTopicSuggestion)
  return false
}

export function isTopicState(value: unknown): value is TopicState {
  return (
    isRecord(value) &&
    Array.isArray(value.topics) &&
    value.topics.every(isTopic) &&
    Array.isArray(value.links) &&
    value.links.every(isTopicLink) &&
    Array.isArray(value.positions) &&
    value.positions.every(isTopicPosition)
  )
}

function isTopicStateList(value: Record<string, unknown>): boolean {
  const topics = value.topics
  const links = value.chainTopics
  const positions = value.topicPositions
  return (
    Array.isArray(topics) &&
    topics.every(isTopic) &&
    Array.isArray(links) &&
    links.every(isTopicLink) &&
    Array.isArray(positions) &&
    positions.every(isTopicPosition)
  )
}

export function isTopicWriteResult(value: unknown): value is TopicWriteResult {
  if (!isRecord(value)) return false
  if (typeof value.ok !== 'boolean') return false
  if (value.message !== null && typeof value.message !== 'string') return false
  if (value.state === null) return true
  return isTopicState(value.state)
}

export function isRemovedTasks(value: unknown): value is RemovedTasks {
  if (
    !isRecord(value) ||
    !Array.isArray(value.tasks) ||
    !Array.isArray(value.mapPositions) ||
    !Array.isArray(value.carryLinks) ||
    !Array.isArray(value.parentLinks) ||
    !Array.isArray(value.comments)
  ) {
    return false
  }
  return (
    value.tasks.every(isTask) &&
    value.mapPositions.every(isMapPosition) &&
    value.carryLinks.every(isCarryLink) &&
    value.parentLinks.every(isParentLink) &&
    value.comments.every(isAiComment)
  )
}

export function isDayLoad(value: unknown): value is DayLoad {
  return isRecord(value) && isTaskList(value.tasks) && isAiCommentList(value.comments)
}

export function isDeleteResult(value: unknown): value is DeleteResult {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return false
  if (value.ok === false) return true
  return typeof value.willCarry === 'boolean' && isRemovedTasks(value.removed)
}

export function isAck(value: unknown): value is Ack {
  return isRecord(value) && (value.ok === true || value.ok === false)
}

export function isCanvasImage(value: unknown): value is CanvasImage {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.dateKey === 'string' &&
    typeof value.fileName === 'string' &&
    typeof value.x === 'number' &&
    typeof value.y === 'number' &&
    typeof value.width === 'number' &&
    typeof value.height === 'number' &&
    typeof value.cropLeft === 'number' &&
    typeof value.cropTop === 'number' &&
    typeof value.cropRight === 'number' &&
    typeof value.cropBottom === 'number' &&
    typeof value.src === 'string'
  )
}

export function isCanvasImageList(value: unknown): value is CanvasImage[] {
  return Array.isArray(value) && value.every(isCanvasImage)
}

export function isImageResult(value: unknown): value is ImageResult {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return false
  if (value.ok === false) return true
  return isCanvasImage(value.image)
}

export function isActivityCount(value: unknown): value is ActivityCount {
  if (!isRecord(value)) return false
  return typeof value.date === 'string' && typeof value.count === 'number' && Number.isInteger(value.count)
}

export function isActivityCountList(value: unknown): value is ActivityCount[] {
  return Array.isArray(value) && value.every(isActivityCount)
}

export function isTaskChainState(value: unknown): value is TaskChainState {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    (value.state === 'open' || value.state === 'done' || value.state === 'dropped' || value.state === 'finished-later') &&
    (value.date === null || typeof value.date === 'string') &&
    (value.copyId === null || typeof value.copyId === 'string') &&
    (value.copyDate === null || typeof value.copyDate === 'string') &&
    (value.carriedFromDay === null || typeof value.carriedFromDay === 'string') &&
    typeof value.carriedDays === 'number' &&
    Number.isInteger(value.carriedDays) &&
    value.carriedDays >= 0
  )
}

export function isTaskChainStateList(value: unknown): value is TaskChainState[] {
  return Array.isArray(value) && value.every(isTaskChainState)
}

export function isAiConnectionResult(value: unknown): value is AiConnectionResult {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return false
  if (value.ok === true) {
    return Array.isArray(value.models) && value.models.every((model) => typeof model === 'string')
  }
  return typeof value.message === 'string'
}

export function isMenuAction(value: unknown): value is MenuAction {
  return (
    value === 'new-task' ||
    value === 'today' ||
    value === 'prev-day' ||
    value === 'next-day' ||
    value === 'undo' ||
    value === 'redo' ||
    value === 'cut' ||
    value === 'copy' ||
    value === 'select-all' ||
    value === 'branch-task' ||
    value === 'earlier-task' ||
    value === 'theme-lab' ||
    value === 'ai-settings' ||
    value === 'show-calendar' ||
    value === 'show-map'
  )
}
