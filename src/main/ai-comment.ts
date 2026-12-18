import { randomUUID } from 'node:crypto'
import type {
  AiComment,
  AiCommentResult,
  AiReply,
  AiReplyResult,
  CommentReplyInput,
  CommentRequest,
} from '@shared/ai-comments'
import type { Task } from '@shared/types'
import { splitRequestPrefix } from '@shared/ai-request'
import { refsForTask, withBriefContext } from './ai-brief-context'
import { ancestorsOf } from './ai-context'
import { contextTokensFor } from './ai-context-window'
import { finishAiFlight, isCurrentAiFlight, startAiFlight } from './ai-flight'
import { readAiSettings } from './ai-settings-store'
import { parseCommentJson, parseReplyJson } from './ai-parse'
import { briefIdsForProject, projectForComment } from './ai-project'
import { buildCommentMessages, buildReplyMessages, COMMENT_SCHEMA, REPLY_SCHEMA } from './ai-prompts'
import { addReplies, countCommentsOn, getComment, insertComment } from './ai-store'
import { getTask, listTasksByDate } from './database'
import { requestChat } from './lm-studio'

function eligible(task: Task | undefined, text: string): task is Task {
  return Boolean(
    task && task.side === 'main' && !task.done && task.droppedAt === null && task.text === text,
  )
}

export async function requestComment(input: CommentRequest): Promise<AiCommentResult> {
  const settings = readAiSettings()
  if (!settings.enabled) return { kind: 'none' }
  const task = getTask(input.taskId)
  if (!eligible(task, input.text)) return { kind: 'none' }
  // A request row is answered, not remarked, unless the person asked for both.
  if (splitRequestPrefix(task.text).isRequest && !settings.remarkOnRequests) return { kind: 'none' }
  if (countCommentsOn(task.dateCreated) >= settings.maxCommentsPerDay) return { kind: 'none' }

  const flight = startAiFlight('auto', input.requestId)
  try {
    const refs = refsForTask(task)
    const project = projectForComment(task)
    const contextTokens = await contextTokensFor(settings)
    const messages = withBriefContext({
      messages: buildCommentMessages(
        task,
        ancestorsOf(task),
        listTasksByDate(task.dateCreated),
        settings.requestClarify,
      ),
      briefIds: briefIdsForProject(refs.briefIds, project.projectId),
      dayNote: refs.dayNote,
      modelContextTokens: contextTokens,
      answerMaxChars: settings.answerMaxChars,
    })
    const reply = await requestChat({
      baseUrl: settings.baseUrl,
      model: settings.model,
      messages,
      schema: COMMENT_SCHEMA,
      timeoutMs: settings.chatTimeoutMs,
      signal: flight.controller.signal,
    })
    if (!isCurrentAiFlight(flight)) return { kind: 'none' }
    if (!reply.ok) return reply.badAnswer ? { kind: 'none' } : { kind: 'offline' }
    if (!('json' in reply)) return { kind: 'none' }
    const parsed = parseCommentJson(reply.json)
    if (!parsed) return { kind: 'none' }
    if (!readAiSettings().enabled || !eligible(getTask(input.taskId), input.text)) return { kind: 'none' }

    const comment: AiComment = {
      id: randomUUID(),
      taskId: task.id,
      side: 'left',
      type: parsed.type,
      text: parsed.text,
      status: 'open',
      keptRanges: '[]',
      x: input.x,
      y: input.y,
      createdAt: new Date().toISOString(),
      projectId: project.projectId,
      projectPinned: project.projectPinned,
      replies: [],
    }
    insertComment(comment)
    return { kind: 'comment', comment }
  } finally {
    finishAiFlight(flight)
  }
}

export async function replyToComment(input: CommentReplyInput): Promise<AiReplyResult> {
  const flight = startAiFlight('user', input.requestId)
  try {
    const settings = readAiSettings()
    if (!settings.enabled) return { kind: 'none' }
    const comment = getComment(input.commentId)
    if (!comment) return { kind: 'none' }
    const task = getTask(comment.taskId)
    if (!task) return { kind: 'none' }

    const reply = await requestChat({
      baseUrl: settings.baseUrl,
      model: settings.model,
      messages: withBriefContext({
        messages: buildReplyMessages(task, comment, input.text, settings.requestClarify),
        ...refsForTask(task),
        modelContextTokens: await contextTokensFor(settings),
        answerMaxChars: settings.answerMaxChars,
      }),
      schema: REPLY_SCHEMA,
      timeoutMs: settings.chatTimeoutMs,
      signal: flight.controller.signal,
    })
    if (!isCurrentAiFlight(flight)) return { kind: 'none' }
    if (!reply.ok) return reply.badAnswer ? { kind: 'none' } : { kind: 'offline' }
    if (!('json' in reply)) return { kind: 'none' }
    const text = parseReplyJson(reply.json)
    if (text === null) return { kind: 'none' }
    if (!readAiSettings().enabled || !getComment(input.commentId)) return { kind: 'none' }

    const createdAt = new Date().toISOString()
    const userReply: AiReply = {
      id: randomUUID(),
      commentId: comment.id,
      role: 'user',
      text: input.text,
      keptRanges: '[]',
      createdAt,
    }
    const aiReply: AiReply = {
      id: randomUUID(),
      commentId: comment.id,
      role: 'ai',
      text,
      keptRanges: '[]',
      createdAt,
    }
    addReplies(comment.id, [userReply, aiReply])
    const updated = getComment(comment.id)
    if (!updated) return { kind: 'none' }
    return { kind: 'replied', comment: updated }
  } finally {
    finishAiFlight(flight)
  }
}