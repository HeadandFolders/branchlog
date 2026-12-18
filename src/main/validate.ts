import { BRIEFS_MAX_CHARS_RANGE } from '@shared/ai-briefs'
import { parseAiSettings, parseBaseUrl, type AiSettings } from '@shared/ai-settings'
import { BRANCH_MIN_WIDTH } from '@shared/branch-size'
import { DAY_NOTE_MAX_CHARS } from '@shared/day-note'
import { TOPIC_COLOR_LABELS, TOPIC_NAME_MAX_CHARS } from '@shared/map-topics'
import { isCheckedStatus, isTaskStatus } from '@shared/task-status'
import { parseThemeDocument, type ThemeDocument } from '@shared/theme'
import { parseCreatedAt, parseRemovedComments } from './ai-validate'
import type {
  CarryLink,
  CopyIdeaInput,
  CreateBranchInput,
  CreateContinuationInput,
  CreateTaskInput,
  ImageCrop,
  ImageDropInput,
  ImagePasteInput,
  ImageRecord,
  ImageSizeInput,
  LayoutCommit,
  LayoutPoint,
  MapLayoutMode,
  MapPosition,
  ParentLink,
  RemovedTasks,
  Task,
  Topic,
  TopicAssignInput,
  TopicColor,
  TopicCreateInput,
  TopicDismissInput,
  TopicLink,
  TopicPosition,
  TopicRenameInput,
  TopicState,
  UpdateTaskInput,
} from '@shared/types'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_TEXT = 20_000
const MAX_DROP_BYTES = 64 * 1024 * 1024
const MAX_CROP = 0.95

export function requireRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid request')
  }
  return value as Record<string, unknown>
}

export function requireDateKey(value: unknown): string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new Error('Invalid date')
  }
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error('Invalid date')
  }
  return value
}

export function requireId(value: unknown): string {
  if (typeof value !== 'string' || !ID_RE.test(value)) {
    throw new Error('Invalid task')
  }
  return value
}

export function parseTaskIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 5_000) throw new Error('Invalid request')
  const ids = value.map((id: unknown) => requireId(id))
  if (new Set(ids).size !== ids.length) throw new Error('Invalid request')
  return ids
}

export function parseMapPositions(value: unknown): MapPosition[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 5_000) {
    throw new Error('Invalid position')
  }
  const points = value.map((item: unknown): MapPosition => {
    const input = requireRecord(item)
    return { taskId: requireId(input.taskId), x: requireCoordinate(input.x), y: requireCoordinate(input.y) }
  })
  if (new Set(points.map((point) => point.taskId)).size !== points.length) throw new Error('Invalid task')
  return points
}

export function requireText(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_TEXT || value.includes('\0')) {
    throw new Error('Invalid text')
  }
  return value
}

export function parseCreateTask(value: unknown): CreateTaskInput {
  const input = requireRecord(value)
  const id = requireId(input.id)
  const dateCreated = requireDateKey(input.dateCreated)
  const text = input.text === undefined ? '' : requireText(input.text)
  let afterId: string | null = null
  if (input.afterId !== undefined && input.afterId !== null) {
    afterId = requireId(input.afterId)
  }
  return { id, dateCreated, text, afterId, projectId: parseProjectRef(input).projectId }
}

export function requireCoordinate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -100_000 || value > 100_000) {
    throw new Error('Invalid position')
  }
  return value
}

function requireSize(value: unknown, min: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > 8_000) {
    throw new Error('Invalid size')
  }
  return value
}

export function parseCreateBranch(value: unknown): CreateBranchInput {
  const input = requireRecord(value)
  return {
    id: requireId(input.id),
    parentId: requireId(input.parentId),
    text: input.text === undefined ? '' : requireText(input.text),
    x: requireCoordinate(input.x),
    y: requireCoordinate(input.y),
    projectId: parseProjectRef(input).projectId,
  }
}

export function parseCreateContinuation(value: unknown): CreateContinuationInput {
  const input = requireRecord(value)
  const id = requireId(input.id)
  const parentId = requireId(input.parentId)
  if (id === parentId) throw new Error('Invalid task')
  return {
    id,
    parentId,
    text: input.text === undefined ? '' : requireText(input.text),
  }
}

export function parseCopyIdea(value: unknown): CopyIdeaInput {
  const input = requireRecord(value)
  const id = requireId(input.id)
  const parentId = requireId(input.parentId)
  if (id === parentId) throw new Error('Invalid task')
  const afterId =
    input.afterId === null || input.afterId === undefined ? null : requireId(input.afterId)
  if (afterId !== null && afterId === id) throw new Error('Invalid task')
  return {
    id,
    parentId,
    text: input.text === undefined ? '' : requireText(input.text),
    afterId,
  }
}

export function parseEarlierQuery(value: unknown): string {
  if (value === undefined || value === null || value === '') return ''
  return requireText(value)
}

export function parseUpdateTask(value: unknown): UpdateTaskInput {
  const input = requireRecord(value)
  const id = requireId(input.id)
  const result: UpdateTaskInput = { id }
  if ('text' in input && input.text !== undefined) {
    result.text = requireText(input.text)
  }
  if ('status' in input && input.status !== undefined) {
    if (!isTaskStatus(input.status)) throw new Error('Invalid request')
    result.status = input.status
  }
  if ('x' in input && input.x !== undefined) result.x = requireCoordinate(input.x)
  if ('y' in input && input.y !== undefined) result.y = requireCoordinate(input.y)
  if ('width' in input && input.width !== undefined) result.width = requireSize(input.width, BRANCH_MIN_WIDTH)
  if ('height' in input && input.height !== undefined) result.height = requireSize(input.height, 0)
  if ('projectId' in input && input.projectId !== undefined) {
    result.projectId = parseProjectRef(input).projectId
  }
  if ('projectHoldDismissed' in input && input.projectHoldDismissed !== undefined) {
    result.projectHoldDismissed = parseFlag(input.projectHoldDismissed)
  }
  if (
    result.text === undefined &&
    result.status === undefined &&
    result.x === undefined &&
    result.y === undefined &&
    result.width === undefined &&
    result.height === undefined &&
    result.projectId === undefined &&
    result.projectHoldDismissed === undefined
  ) {
    throw new Error('Invalid request')
  }
  return result
}

export function parseDayNoteWrite(value: unknown): { dateKey: string; text: string } {
  const input = requireRecord(value)
  const dateKey = requireDateKey(input.dateKey)
  const text = requireText(input.text)
  if (text.trim().length > DAY_NOTE_MAX_CHARS) throw new Error('Invalid request')
  return { dateKey, text }
}

export function parseTaskDrop(value: unknown): { id: string; dropped: boolean } {
  const input = requireRecord(value)
  return { id: requireId(input.id), dropped: parseFlag(input.dropped) }
}

function requireInteger(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < -1_000_000 || value > 1_000_000) {
    throw new Error('Invalid task')
  }
  return value
}

function parseCarryColumns(
  input: Record<string, unknown>,
  id: string,
): { carriedFromId: string | null; chainId: string; droppedAt: string | null } {
  const chainId = requireId(input.chainId)
  let carriedFromId: string | null = null
  if (input.carriedFromId !== null && input.carriedFromId !== undefined) {
    carriedFromId = requireId(input.carriedFromId)
    if (carriedFromId === id) throw new Error('Invalid task')
  }
  let droppedAt: string | null = null
  if (input.droppedAt !== null && input.droppedAt !== undefined) droppedAt = requireDateKey(input.droppedAt)
  return { carriedFromId, chainId, droppedAt }
}

// The brief may have been unlinked between the page reading it and writing the row back, and an
// unknown id binds nothing rather than refusing the write.
function parseProjectRef(input: Record<string, unknown>): { projectId: string | null } {
  if (input.projectId === null || input.projectId === undefined) return { projectId: null }
  return { projectId: requireId(input.projectId) }
}

function parseSnapshot(value: unknown, date: string): Task {
  const input = requireRecord(value)
  const id = requireId(input.id)
  const dateCreated = requireDateKey(input.dateCreated)
  if (dateCreated !== date) throw new Error('Invalid date')
  let dateCompleted: string | null = null
  if (input.dateCompleted !== null && input.dateCompleted !== undefined) {
    dateCompleted = requireDateKey(input.dateCompleted)
  }
  let parentId: string | null = null
  if (input.parentId !== null && input.parentId !== undefined) parentId = requireId(input.parentId)
  if (parentId === id) throw new Error('Invalid task')
  if (input.side !== 'main' && input.side !== 'right') throw new Error('Invalid task')
  if (!isTaskStatus(input.status)) throw new Error('Invalid request')
  return {
    id,
    text: input.text === undefined ? '' : requireText(input.text),
    status: input.status,
    done: isCheckedStatus(input.status),
    dateCreated,
    dateCompleted,
    parentId,
    x: requireCoordinate(input.x),
    y: requireCoordinate(input.y),
    width: requireSize(input.width, BRANCH_MIN_WIDTH),
    height: requireSize(input.height, 0),
    side: input.side,
    orderIndex: requireInteger(input.orderIndex),
    ...parseCarryColumns(input, id),
    ...parseProjectRef(input),
    projectHoldDismissed: input.projectHoldDismissed === undefined ? false : parseFlag(input.projectHoldDismissed),
  }
}

function parseRemovedTask(value: unknown): Task {
  const input = requireRecord(value)
  const id = requireId(input.id)
  const dateCreated = requireDateKey(input.dateCreated)
  let dateCompleted: string | null = null
  if (input.dateCompleted !== null && input.dateCompleted !== undefined) {
    dateCompleted = requireDateKey(input.dateCompleted)
  }
  let parentId: string | null = null
  if (input.parentId !== null && input.parentId !== undefined) parentId = requireId(input.parentId)
  if (parentId === id) throw new Error('Invalid task')
  if (input.side !== 'main' && input.side !== 'right') throw new Error('Invalid task')
  if (!isTaskStatus(input.status)) throw new Error('Invalid request')
  return {
    id,
    text: input.text === undefined ? '' : requireText(input.text),
    status: input.status,
    done: isCheckedStatus(input.status),
    dateCreated,
    dateCompleted,
    parentId,
    x: requireCoordinate(input.x),
    y: requireCoordinate(input.y),
    width: requireSize(input.width, BRANCH_MIN_WIDTH),
    height: requireSize(input.height, 0),
    side: input.side,
    orderIndex: requireInteger(input.orderIndex),
    ...parseCarryColumns(input, id),
    ...parseProjectRef(input),
    projectHoldDismissed: input.projectHoldDismissed === undefined ? false : parseFlag(input.projectHoldDismissed),
  }
}

function parseMapPosition(value: unknown, taskIds: Set<string>): MapPosition {
  const input = requireRecord(value)
  const taskId = requireId(input.taskId)
  if (!taskIds.has(taskId)) throw new Error('Invalid task')
  return { taskId, x: requireCoordinate(input.x), y: requireCoordinate(input.y) }
}

export function parseRemovedTasks(value: unknown): RemovedTasks {
  const input = requireRecord(value)
  if (!Array.isArray(input.tasks) || input.tasks.length === 0 || input.tasks.length > 5_000) {
    throw new Error('Invalid request')
  }
  if (!Array.isArray(input.mapPositions) || input.mapPositions.length > 5_000) {
    throw new Error('Invalid request')
  }
  if (!Array.isArray(input.carryLinks) || input.carryLinks.length > 5_000) throw new Error('Invalid request')
  if (!Array.isArray(input.parentLinks) || input.parentLinks.length > 5_000) throw new Error('Invalid request')
  if (!Array.isArray(input.comments) || input.comments.length > 5_000) throw new Error('Invalid request')
  const tasks = input.tasks.map(parseRemovedTask)
  if (new Set(tasks.map((task) => task.id)).size !== tasks.length) throw new Error('Invalid task')
  const taskIds = new Set(tasks.map((task) => task.id))
  const mapPositions = input.mapPositions.map((position) => parseMapPosition(position, taskIds))
  if (new Set(mapPositions.map((position) => position.taskId)).size !== mapPositions.length) {
    throw new Error('Invalid task')
  }
  const carryLinks = input.carryLinks.map(parseCarryLink)
  if (new Set(carryLinks.map((link) => link.id)).size !== carryLinks.length) throw new Error('Invalid task')
  const parentLinks = input.parentLinks.map((value): ParentLink => {
    const link = requireRecord(value)
    const id = requireId(link.id)
    const parentId = requireId(link.parentId)
    if (taskIds.has(id) || !taskIds.has(parentId)) throw new Error('Invalid task')
    return { id, parentId }
  })
  if (new Set(parentLinks.map((link) => link.id)).size !== parentLinks.length) throw new Error('Invalid task')
  const removedComments = input.comments.length === 0
    ? { comments: [] }
    : parseRemovedComments({ comments: input.comments })
  for (const comment of removedComments.comments) {
    if (!taskIds.has(comment.taskId)) throw new Error('Invalid task')
  }
  return { tasks, mapPositions, carryLinks, parentLinks, comments: removedComments.comments }
}

function parseCarryLink(value: unknown): CarryLink {
  const input = requireRecord(value)
  const id = requireId(input.id)
  let carriedFromId: string | null = null
  if (input.carriedFromId !== null && input.carriedFromId !== undefined) {
    carriedFromId = requireId(input.carriedFromId)
  }
  return { id, carriedFromId }
}

function parseLayoutPoint(value: unknown): LayoutPoint {
  const input = requireRecord(value)
  return { id: requireId(input.id), x: requireCoordinate(input.x), y: requireCoordinate(input.y) }
}

export function parseLayoutCommit(value: unknown): LayoutCommit {
  const input = requireRecord(value)
  if (!Array.isArray(input.tasks) || !Array.isArray(input.images) || !Array.isArray(input.comments)) {
    throw new Error('Invalid position')
  }
  const total = input.tasks.length + input.images.length + input.comments.length
  if (total === 0 || input.tasks.length > 500 || input.images.length > 500 || input.comments.length > 500) {
    throw new Error('Invalid position')
  }
  const tasks = input.tasks.map(parseLayoutPoint)
  const images = input.images.map(parseLayoutPoint)
  const comments = input.comments.map(parseLayoutPoint)
  if (new Set(tasks.map((point) => point.id)).size !== tasks.length) throw new Error('Invalid task')
  if (new Set(images.map((point) => point.id)).size !== images.length) throw new Error('Invalid image')
  if (new Set(comments.map((point) => point.id)).size !== comments.length) throw new Error('Invalid comment')
  return { tasks, images, comments }
}

export function parseImagePaste(value: unknown): ImagePasteInput {
  const input = requireRecord(value)
  return {
    id: requireId(input.id),
    dateKey: requireDateKey(input.dateKey),
    x: requireCoordinate(input.x),
    y: requireCoordinate(input.y),
  }
}

function requireCropFraction(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_CROP) {
    throw new Error('Invalid crop')
  }
  return value
}

function parseCrop(input: Record<string, unknown>): ImageCrop {
  const cropLeft = requireCropFraction(input.cropLeft)
  const cropTop = requireCropFraction(input.cropTop)
  const cropRight = requireCropFraction(input.cropRight)
  const cropBottom = requireCropFraction(input.cropBottom)
  if (cropLeft + cropRight > MAX_CROP || cropTop + cropBottom > MAX_CROP) {
    throw new Error('Invalid crop')
  }
  return { cropLeft, cropTop, cropRight, cropBottom }
}

export function parseImageSize(value: unknown): ImageSizeInput {
  const input = requireRecord(value)
  return {
    id: requireId(input.id),
    x: requireCoordinate(input.x),
    y: requireCoordinate(input.y),
    width: requireSize(input.width, 1),
    height: requireSize(input.height, 1),
    ...parseCrop(input),
  }
}

export function parseImageDrop(value: unknown): ImageDropInput {
  const input = requireRecord(value)
  const raw = input.bytes
  const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_DROP_BYTES) throw new Error('Invalid image')
  return {
    id: requireId(input.id),
    dateKey: requireDateKey(input.dateKey),
    x: requireCoordinate(input.x),
    y: requireCoordinate(input.y),
    bytes,
  }
}

function parseImageRecord(value: unknown, date: string): ImageRecord {
  const input = requireRecord(value)
  const dateKey = requireDateKey(input.dateKey)
  if (dateKey !== date) throw new Error('Invalid date')
  const fileName = input.fileName
  if (typeof fileName !== 'string' || !/^[0-9a-f-]{36}\.png$/i.test(fileName)) throw new Error('Invalid image')
  return {
    id: requireId(input.id),
    dateKey,
    fileName,
    x: requireCoordinate(input.x),
    y: requireCoordinate(input.y),
    width: requireSize(input.width, 1),
    height: requireSize(input.height, 1),
    ...parseCrop(input),
  }
}

export function parseImageReplace(value: unknown): { date: string; images: ImageRecord[] } {
  const input = requireRecord(value)
  const date = requireDateKey(input.date)
  if (!Array.isArray(input.images) || input.images.length > 500) throw new Error('Invalid image')
  const images = input.images.map((item) => parseImageRecord(item, date))
  if (new Set(images.map((image) => image.id)).size !== images.length) throw new Error('Invalid image')
  return { date, images }
}

export function parseImageDelete(value: unknown): string[] {
  const input = requireRecord(value)
  if (!Array.isArray(input.ids) || input.ids.length < 1 || input.ids.length > 500) {
    throw new Error('Invalid image')
  }
  const ids = input.ids.map((item: unknown) => requireId(item))
  if (new Set(ids).size !== ids.length) throw new Error('Invalid image')
  return ids
}

export function parseTheme(value: unknown): ThemeDocument {
  return parseThemeDocument(value)
}

export function parseAiSettingsPayload(value: unknown): AiSettings {
  return parseAiSettings(value)
}

export function parseAiBaseUrl(value: unknown): string {
  return parseBaseUrl(value)
}

export function parseFlag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid request')
  return value
}

export function parseBriefId(value: unknown): string {
  return requireId(value)
}

export function parseBriefFlag(value: unknown): { id: string; on: boolean } {
  const input = requireRecord(value)
  return { id: requireId(input.id), on: parseFlag(input.on) }
}

// The name rules belong to src/shared/ai-briefs.ts, which is where the message the panel shows comes
// from, so this only has to prove a string arrived.
export function parseBriefRename(value: unknown): { id: string; name: string } {
  const input = requireRecord(value)
  if (typeof input.name !== 'string') throw new Error('Invalid request')
  return { id: requireId(input.id), name: input.name }
}

export function parseBriefsMaxChars(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < BRIEFS_MAX_CHARS_RANGE.min ||
    value > BRIEFS_MAX_CHARS_RANGE.max
  ) {
    throw new Error('Invalid briefs limit')
  }
  return value
}

export function parseReplaceDay(value: unknown): { date: string; tasks: Task[] } {
  const input = requireRecord(value)
  const date = requireDateKey(input.date)
  if (!Array.isArray(input.tasks) || input.tasks.length > 5_000) throw new Error('Invalid request')
  const tasks = input.tasks.map((item) => parseSnapshot(item, date))
  if (new Set(tasks.map((task) => task.id)).size !== tasks.length) throw new Error('Invalid task')
  return { date, tasks }
}

const MAP_LAYOUT_MODES = ['mind', 'timeline']

export function parseMapLayoutMode(value: unknown): MapLayoutMode {
  if (typeof value !== 'string' || !MAP_LAYOUT_MODES.includes(value)) throw new Error('Invalid layout')
  return value as MapLayoutMode
}

function requireTopicColor(value: unknown): TopicColor {
  const entry = TOPIC_COLOR_LABELS.find((option) => option.id === value)
  if (!entry) throw new Error('Invalid topic color')
  return entry.id
}

// A topic name is one line of a headline length: trimmed, never empty, never a nul.
function requireTopicName(value: unknown): string {
  if (typeof value !== 'string' || value.includes('\0') || value.length > TOPIC_NAME_MAX_CHARS * 4) {
    throw new Error('Invalid topic name')
  }
  return value.trim()
}

export function parseTopicId(value: unknown): string {
  return requireId(value)
}

export function parseTopicCreate(value: unknown): TopicCreateInput {
  const input = requireRecord(value)
  return { id: requireId(input.id), name: requireTopicName(input.name), color: requireTopicColor(input.color) }
}

export function parseTopicRename(value: unknown): TopicRenameInput {
  const input = requireRecord(value)
  return { id: requireId(input.id), name: requireTopicName(input.name), color: requireTopicColor(input.color) }
}

export function parseTopicAssign(value: unknown): TopicAssignInput {
  const input = requireRecord(value)
  const topicId = input.topicId === null ? null : requireId(input.topicId)
  return { chainId: requireId(input.chainId), topicId }
}

// A dismissal names the pair the model offered, so the topic may be one that does not exist yet.
export function parseTopicDismiss(value: unknown): TopicDismissInput {
  const input = requireRecord(value)
  return { chainId: requireId(input.chainId), topicName: requireTopicName(input.topicName) }
}

function parseTopic(value: unknown): Topic {
  const input = requireRecord(value)
  return {
    id: requireId(input.id),
    name: requireTopicName(input.name),
    color: requireTopicColor(input.color),
    createdAt: parseCreatedAt(input.createdAt),
  }
}

function parseTopicLink(value: unknown): TopicLink {
  const input = requireRecord(value)
  return { chainId: requireId(input.chainId), topicId: requireId(input.topicId) }
}

function parseTopicPosition(value: unknown): TopicPosition {
  const input = requireRecord(value)
  return { topicId: requireId(input.topicId), x: requireCoordinate(input.x), y: requireCoordinate(input.y) }
}

// The undo payload: the whole small table set, so one step can put it back exactly.
export function parseTopicState(value: unknown): TopicState {
  const input = requireRecord(value)
  if (!Array.isArray(input.topics) || input.topics.length > 500) throw new Error('Invalid request')
  if (!Array.isArray(input.links) || input.links.length > 20_000) throw new Error('Invalid request')
  if (!Array.isArray(input.positions) || input.positions.length > 500) throw new Error('Invalid request')
  const topics = input.topics.map(parseTopic)
  if (new Set(topics.map((topic) => topic.id)).size !== topics.length) throw new Error('Invalid topic')
  const topicIds = new Set(topics.map((topic) => topic.id))
  const links = input.links.map(parseTopicLink)
  if (new Set(links.map((link) => link.chainId)).size !== links.length) throw new Error('Invalid topic')
  if (links.some((link) => !topicIds.has(link.topicId))) throw new Error('Invalid topic')
  const positions = input.positions.map(parseTopicPosition)
  if (new Set(positions.map((point) => point.topicId)).size !== positions.length) throw new Error('Invalid topic')
  if (positions.some((point) => !topicIds.has(point.topicId))) throw new Error('Invalid topic')
  return { topics, links, positions }
}

export function parseTopicPositions(value: unknown): TopicPosition[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 500) throw new Error('Invalid position')
  const points = value.map(parseTopicPosition)
  if (new Set(points.map((point) => point.topicId)).size !== points.length) throw new Error('Invalid topic')
  return points
}

export {
  parseAiCancel,
  parseAskAiInput,
  parseCommentReplace,
  parseCommentReply,
  parseCommentRequest,
  parseCommentStatus,
  parseCommentProject,
  parseHostInfoInput,
  parseKeptRangesInput,
  parseLmsLoadInput,
  parseOrganizeInput,
  parseRemovedComments,
} from './ai-validate'
