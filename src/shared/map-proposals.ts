import { normalizeTopicName, topicNodeId } from './map-topics'
import type { MapGraph, MapGraphNode, MapGraphLink } from './map-graph'
import type { TopicSuggestion } from './types'

export const PROPOSED_NODE_PREFIX = 'topic-proposed-'

// Two suggestions that name the same new topic share one ghost hub, so the map shows a topic once.
export function proposalNodeId(topicName: string): string {
  return `${PROPOSED_NODE_PREFIX}${normalizeTopicName(topicName)}`
}

// A real hub always answers to a row in `topics`. A hub with no topic behind it is a proposal.
export function isProposedHub(node: MapGraphNode): boolean {
  return node.kind === 'topic' && node.topicId === null
}

// The same copy a real hub spoke to: the newest one, whether the chain stands collapsed or open.
function chainTargetNode(graph: MapGraph, chainId: string): MapGraphNode | undefined {
  let latest: MapGraphNode | undefined
  for (const node of graph.nodes) {
    if (node.kind !== 'task' || node.chainId !== chainId) continue
    if (!latest || node.date > latest.date) latest = node
  }
  return latest
}

function ghostHub(id: string, topicName: string, member: MapGraphNode): MapGraphNode {
  return {
    id,
    kind: 'topic',
    taskId: '',
    topicId: null,
    text: topicName,
    date: '',
    state: null,
    chainId: id,
    copies: [member.id],
    count: 1,
    firstDate: member.firstDate,
    lastDate: member.lastDate,
    saved: null,
  }
}

/**
 * The suggestions are drawn, never stored: each one becomes a dashed link from a hub to the chain it
 * offers. A suggestion naming a topic the notebook already has hangs off that real hub instead.
 * Anything the map no longer shows is dropped rather than guessed at.
 */
export function applyProposals(graph: MapGraph, proposals: readonly TopicSuggestion[]): MapGraph {
  if (proposals.length === 0) return graph
  const hubs = new Map<string, MapGraphNode>()
  for (const node of graph.nodes) {
    if (node.kind === 'topic') hubs.set(node.id, node)
  }
  const added: MapGraphNode[] = []
  const links: MapGraphLink[] = []
  const seen = new Set(graph.links.map((link) => `${link.source}->${link.target}`))

  for (const proposal of proposals) {
    const target = chainTargetNode(graph, proposal.chainId)
    if (!target) continue
    const sourceId = proposal.topicId === null ? proposalNodeId(proposal.topicName) : topicNodeId(proposal.topicId)
    const pair = `${sourceId}->${target.id}`
    if (sourceId === target.id || seen.has(pair)) continue
    seen.add(pair)
    let hub = hubs.get(sourceId)
    if (!hub) {
      hub = ghostHub(sourceId, proposal.topicName, target)
      hubs.set(sourceId, hub)
      added.push(hub)
    } else if (isProposedHub(hub)) {
      hub.copies.push(target.id)
      hub.count = hub.copies.length
      hub.firstDate = hub.firstDate === '' || target.firstDate < hub.firstDate ? target.firstDate : hub.firstDate
      hub.lastDate = target.lastDate > hub.lastDate ? target.lastDate : hub.lastDate
    }
    links.push({ id: `proposed:${pair}`, kind: 'proposed', source: sourceId, target: target.id, sourceTaskId: sourceId, targetTaskId: target.taskId })
  }

  if (links.length === 0) return graph
  return { nodes: [...graph.nodes, ...added], links: [...graph.links, ...links], nodeIdByTaskId: graph.nodeIdByTaskId }
}
