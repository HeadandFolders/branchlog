import {
  isAiCommentType,
  parseKeptRanges,
  type AiComment,
  type AiCommentStatus,
  type AiReply,
  type AskAiInput,
  type CommentReplyInput,
  type CommentProjectInput,
  type CommentRequest,
  type KeptRangesInput,
  type RemovedComments,
} from '@shared/ai-comments'
import type { OrganizeInput } from '@shared/types'
import { MODEL_CONTEXT_TOKENS_RANGE } from '@shared/ai-settings'
import { PARALLEL_RANGE, isModelKey, type LmLoadRequest } from '@shared/lm-host'
import { parseAiBaseUrl, requireCoordinate, requireDateKey, requireId, requireRecord, requireText } from './validate'

// The panel may ask for the host's own numbers, and after a reload it must not be answered from a read
// that is fifteen seconds old.
export function parseHostInfoInput(value: unknown): { baseUrl: string; force: boolean } {
  const input = requireRecord(value)
  return { baseUrl: parseAiBaseUrl(input.baseUrl), force: input.force === true }
}

// A reload request names one model the server reported and two whole numbers, and it carries no address:
// main points the runner at the host the person already configured, not at one the page chose.
function requireCount(value: unknown, range: { min: number; max: number }): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < range.min || value > range.max) {
    throw new Error('Invalid load request')
  }
  return value
}

export function parseLmsLoadInput(value: unknown): LmLoadRequest {
  const input = requireRecord(value)
  if (!isModelKey(input.modelKey)) throw new Error('Invalid load request')
  return {
    modelKey: input.modelKey,
    contextTokens: requireCount(input.contextTokens, MODEL_CONTEXT_TOKENS_RANGE),
    parallel: requireCount(input.parallel, PARALLEL_RANGE),
  }
}

export function parseCommentRequest(value: unknown): CommentRequest {
  const input = requireRecord(value)
  return {
    taskId: requireId(input.taskId),
    requestId: requireId(input.requestId),
    text: requireText(input.text),
    x: requireCoordinate(input.x),
    y: requireCoordinate(input.y),
  }
}

export function parseAskAiInput(value: unknown): AskAiInput {
  const input = requireRecord(value)
  const text = requireText(input.text)
  if (text.trim() === '') throw new Error('Invalid text')
  if (input.request !== undefined && typeof input.request !== 'boolean') throw new Error('Invalid text')
  return {
    taskId: requireId(input.taskId),
    requestId: requireId(input.requestId),
    text,
    ...(input.request === true ? { request: true } : {}),
  }
}

export function parseAiCancel(value: unknown): string {
  return requireId(value)
}

// The map's "Organize with AI" batch needs nothing from the page but its own request id: main reads
// the notebook itself, so no task text crosses the bridge to be echoed back as a suggestion.
export function parseOrganizeInput(value: unknown): OrganizeInput {
  const input = requireRecord(value)
  return { requestId: requireId(input.requestId) }
}

export function parseCommentReply(value: unknown): CommentReplyInput {
  const input = requireRecord(value)
  const text = requireText(input.text)
  if (text.trim() === '') throw new Error('Invalid text')
  return {
    commentId: requireId(input.commentId),
    requestId: requireId(input.requestId),
    text,
  }
}

export function parseCommentStatus(value: unknown): { id: string; status: AiCommentStatus } {
  const input = requireRecord(value)
  if (input.status !== 'open' && input.status !== 'resolved') throw new Error('Invalid comment')
  return { id: requireId(input.id), status: input.status }
}

// A chip is re-labelled with a brief that is still linked, or with no project at all.
export function parseCommentProject(value: unknown): CommentProjectInput {
  const input = requireRecord(value)
  const projectId = input.projectId === null || input.projectId === undefined ? null : requireId(input.projectId)
  return { commentId: requireId(input.commentId), projectId }
}

export function parseKeptRangesInput(value: unknown): KeptRangesInput {
  const input = requireRecord(value)
  const commentId = requireId(input.commentId)
  const replyId = input.replyId === null ? null : requireId(input.replyId)
  const keptRanges = parseKeptRanges(input.keptRanges)
  const ranges = JSON.parse(keptRanges) as [number, number][]
  let cursor = 0
  for (const [start, end] of ranges) {
    if (start < cursor || end <= start) throw new Error('Invalid comment')
    cursor = end
  }
  return { commentId, replyId, keptRanges }
}

export function parseCreatedAt(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 40 || Number.isNaN(Date.parse(value))) {
    throw new Error('Invalid comment')
  }
  return value
}

function parseReply(value: unknown, commentId: string): AiReply {
  const input = requireRecord(value)
  if (requireId(input.commentId) !== commentId) throw new Error('Invalid comment')
  if (input.role !== 'user' && input.role !== 'ai') throw new Error('Invalid comment')
  return {
    id: requireId(input.id),
    commentId,
    role: input.role,
    text: requireText(input.text),
    keptRanges: parseKeptRanges(input.keptRanges),
    createdAt: parseCreatedAt(input.createdAt),
  }
}

function parseComment(value: unknown): AiComment {
  const input = requireRecord(value)
  const id = requireId(input.id)
  if (input.side !== 'left' && input.side !== 'right') throw new Error('Invalid comment')
  if (!isAiCommentType(input.type)) throw new Error('Invalid comment')
  if (input.status !== 'open' && input.status !== 'resolved') throw new Error('Invalid comment')
  if (!Array.isArray(input.replies) || input.replies.length > 500) throw new Error('Invalid comment')
  const replies = input.replies.map((reply) => parseReply(reply, id))
  if (new Set(replies.map((reply) => reply.id)).size !== replies.length) throw new Error('Invalid comment')
  return {
    id,
    taskId: requireId(input.taskId),
    side: input.side,
    type: input.type,
    text: requireText(input.text),
    status: input.status,
    keptRanges: parseKeptRanges(input.keptRanges),
    x: requireCoordinate(input.x),
    y: requireCoordinate(input.y),
    createdAt: parseCreatedAt(input.createdAt),
    // A comment carries its own project label, so an undo that writes the row back keeps it.
    projectId: input.projectId === null || input.projectId === undefined ? null : requireId(input.projectId),
    projectPinned: input.projectPinned === true,
    replies,
  }
}

export function parseRemovedComments(value: unknown): RemovedComments {
  const input = requireRecord(value)
  if (!Array.isArray(input.comments) || input.comments.length === 0 || input.comments.length > 5_000) {
    throw new Error('Invalid comment')
  }
  const comments = input.comments.map(parseComment)
  if (new Set(comments.map((comment) => comment.id)).size !== comments.length) throw new Error('Invalid comment')
  return { comments }
}

export function parseCommentReplace(value: unknown): { date: string; comments: AiComment[] } {
  const input = requireRecord(value)
  const date = requireDateKey(input.date)
  if (!Array.isArray(input.comments) || input.comments.length > 5_000) throw new Error('Invalid comment')
  const comments = input.comments.map(parseComment)
  if (new Set(comments.map((comment) => comment.id)).size !== comments.length) throw new Error('Invalid comment')
  return { date, comments }
}