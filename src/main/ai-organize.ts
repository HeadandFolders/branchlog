import { buildMapGraph, type MapGraph } from '@shared/map-graph'
import { topicByChain } from '@shared/map-topics'
import type { OrganizeInput, OrganizeResult, Topic, TopicSuggestion } from '@shared/types'
import { organizeDismissalKey, parseOrganizeReply, type OrganizeAnswerInput } from './ai-parse'
import { buildOrganizeMessages, MAX_ORGANIZE_ROWS, ORGANIZE_SCHEMA, type OrganizeRow } from './ai-prompts'
import { finishAiFlight, isCurrentAiFlight, startAiFlight } from './ai-flight'
import { readAiSettings } from './ai-settings-store'
import { requestChat } from './lm-studio'
import { loadMapData } from './map-data'
import { listTopicDismissals } from './topic-store'

interface OrganizeBatch extends OrganizeAnswerInput {
  rows: OrganizeRow[]
}

// The notebook is read here, through the map's own query, so no task text crosses the bridge to be
// echoed back as a suggestion and map:load stays the page's only read. Only a chain the person has
// not filed anywhere is offered: an assignment they made by hand is never up for debate.
function readBatch(): OrganizeBatch | null {
  const data = loadMapData()
  const graph: MapGraph = buildMapGraph(data.tasks, data.states, { expandAll: false, expanded: new Set() })
  const assigned = topicByChain(data.chainTopics)
  const chains = graph.nodes
    .filter((node) => node.kind === 'task' && !assigned.has(node.chainId))
    .sort((a, b) => a.firstDate.localeCompare(b.firstDate) || a.text.localeCompare(b.text))
    .slice(0, MAX_ORGANIZE_ROWS)
  if (chains.length === 0) return null
  return {
    chainIds: chains.map((node) => node.chainId),
    rows: chains.map((node) => ({ text: node.text, date: node.firstDate })),
    topics: data.topics satisfies Topic[],
    dismissed: new Set(
      listTopicDismissals().map((row) => organizeDismissalKey(row.chainId, row.topicName)),
    ),
  }
}

/**
 * One batch, one answer, nothing written. The suggestions go back to the page as proposed links,
 * and only an accept reaches the topic tables.
 */
export async function organizeTopics(input: OrganizeInput): Promise<OrganizeResult> {
  const flight = startAiFlight('user', input.requestId)
  try {
    const settings = readAiSettings()
    if (!settings.enabled) return { kind: 'disabled' }
    const batch = readBatch()
    if (!batch) return { kind: 'none' }
    const reply = await requestChat({
      baseUrl: settings.baseUrl,
      model: settings.model,
      messages: buildOrganizeMessages(
        batch.rows,
        batch.topics.map((topic) => topic.name),
      ),
      schema: ORGANIZE_SCHEMA,
      timeoutMs: settings.chatTimeoutMs,
      signal: flight.controller.signal,
    })
    if (!isCurrentAiFlight(flight)) return { kind: 'none' }
    if (!reply.ok) return reply.badAnswer ? { kind: 'none' } : { kind: 'offline' }
    const suggestions: TopicSuggestion[] = 'json' in reply ? parseOrganizeReply(reply.json, batch) : []
    return { kind: 'suggestions', suggestions }
  } finally {
    finishAiFlight(flight)
  }
}
