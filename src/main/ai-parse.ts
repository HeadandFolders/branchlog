import { isAiCommentType, type AiCommentType } from '@shared/ai-comments'
import { DEFAULT_ANSWER_MAX_CHARS } from '@shared/ai-settings'
import { normalizeTopicName, TOPIC_NAME_MAX_CHARS } from '@shared/map-topics'
import type { Topic, TopicSuggestion } from '@shared/types'

const MAX_COMMENT_CHARS = 500
const MAX_REPLY_CHARS = 2_000
const TRUNCATION_MARKER = ' [truncated]'

export interface ParsedComment {
  text: string
  type: AiCommentType
}

export type ProseKind = 'question' | 'deliverable'

export function parseCommentJson(json: unknown): ParsedComment | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null
  const record = json as { comment?: unknown; type?: unknown }
  if (typeof record.comment !== 'string') return null
  const text = record.comment.trim()
  if (text === '' || text.length > MAX_COMMENT_CHARS) return null
  const type = isAiCommentType(record.type) ? record.type : 'remark'
  return { text, type }
}

// A long answer is still the answer. Cutting it says so; discarding it throws away the only work
// the model did, which on this hardware can cost minutes.
export function truncateToCharBudget(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  const budget = Math.max(0, maxChars - TRUNCATION_MARKER.length)
  const head = text.slice(0, budget)
  const boundary = lastSentenceEnd(head)
  const kept = (boundary > 0 ? head.slice(0, boundary) : head).trimEnd()
  return `${kept}${TRUNCATION_MARKER}`
}

function lastSentenceEnd(head: string): number {
  const boundary = /[.!?…]["')\]]?(?=\s|$)/g
  let end = -1
  let match: RegExpExecArray | null = boundary.exec(head)
  while (match !== null) {
    end = match.index + match[0].length
    match = boundary.exec(head)
  }
  return end
}

export function parseAnswerJson(json: unknown, maxChars = DEFAULT_ANSWER_MAX_CHARS): string | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null
  const answer = (json as { answer?: unknown }).answer
  if (typeof answer !== 'string') return null
  const text = answer.trim()
  if (text === '') return null
  return truncateToCharBudget(text, maxChars)
}

export function parseReplyJson(json: unknown, maxChars = MAX_REPLY_CHARS): string | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null
  const reply = (json as { reply?: unknown }).reply
  if (typeof reply !== 'string') return null
  const text = reply.trim()
  if (text === '') return null
  return truncateToCharBudget(text, maxChars)
}

// Prose has no schema to carry the intent, so a leading QUESTION: is the whole signal that the
// model is asking instead of handing over a deliverable.
export function classifyProse(text: string): { kind: ProseKind; text: string } {
  const trimmed = text.trim()
  const prefix = /^question\s*:/i.exec(trimmed)
  if (!prefix) return { kind: 'deliverable', text: trimmed }
  return { kind: 'question', text: trimmed.slice(prefix[0].length).trim() }
}

const MAX_ORGANIZE_ASSIGNMENTS = 400

export interface OrganizeAnswerInput {
  // The chain behind each numbered row, in the order the rows were sent.
  chainIds: readonly string[]
  topics: readonly Topic[]
  dismissed: ReadonlySet<string>
}

export function organizeDismissalKey(chainId: string, topicName: string): string {
  return `${chainId}\u0000${normalizeTopicName(topicName)}`
}

// A topic name is one headline. Control characters, line breaks and over-long answers are model
// drift, so they are dropped rather than trimmed into a topic the person never asked for.
function requireTopicWord(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  if (name === '' || name.length > TOPIC_NAME_MAX_CHARS) return null
  for (let index = 0; index < name.length; index += 1) {
    const code = name.charCodeAt(index)
    if (code < 32 || code === 127) return null
  }
  return name
}

/**
 * The organize answer is a list of row numbers and topic words. A row the notebook never sent, a
 * second answer for one row, a word that is not a headline and a pair the person already said no to
 * are all dropped here, so nothing but a clean suggestion can reach the map.
 */
export function parseOrganizeReply(json: unknown, input: OrganizeAnswerInput): TopicSuggestion[] {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return []
  const raw = (json as { assignments?: unknown }).assignments
  if (!Array.isArray(raw) || raw.length > MAX_ORGANIZE_ASSIGNMENTS) return []
  const byName = new Map(input.topics.map((topic) => [normalizeTopicName(topic.name), topic]))
  const answered = new Set<string>()
  const suggestions: TopicSuggestion[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const row = (entry as { row?: unknown; topic?: unknown }).row
    if (typeof row !== 'number' || !Number.isInteger(row) || row < 1 || row > input.chainIds.length) continue
    const chainId = input.chainIds[row - 1]
    if (!chainId || answered.has(chainId)) continue
    const topic = (entry as { topic?: unknown }).topic
    // A null topic is the model declining the row, which is the answer the prompt asks for most often.
    if (topic === null) continue
    const word = requireTopicWord(topic)
    if (word === null) continue
    const existing = byName.get(normalizeTopicName(word))
    const topicName = existing ? existing.name : word
    if (input.dismissed.has(organizeDismissalKey(chainId, topicName))) continue
    answered.add(chainId)
    suggestions.push({ chainId, topicId: existing ? existing.id : null, topicName })
  }
  return suggestions
}
