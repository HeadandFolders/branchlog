import type { Topic, TopicColor, TopicLink, TopicPosition, TopicState } from './types'

export const TOPIC_NODE_PREFIX = 'topic-'

export const TOPIC_COLOR_LABELS: { id: TopicColor; label: string }[] = [
  { id: 'accent-dot', label: 'Dot' },
  { id: 'carried', label: 'Carried' },
  { id: 'edge-ai', label: 'AI' },
  { id: 'finished-later', label: 'Finished' },
  { id: 'dropped', label: 'Dropped' },
]

export const TOPIC_NAME_MAX_CHARS = 60

export function topicNameError(name: string): string | null {
  const trimmed = name.trim()
  if (trimmed === '') return 'A topic needs a name.'
  if (trimmed.length > TOPIC_NAME_MAX_CHARS) {
    return `A topic name is at most ${TOPIC_NAME_MAX_CHARS} characters.`
  }
  return null
}

export function normalizeTopicName(name: string): string {
  return name.trim().toLowerCase()
}

export function topicNameTaken(name: string, taken: Iterable<string>): boolean {
  const key = normalizeTopicName(name)
  for (const other of taken) {
    if (normalizeTopicName(other) === key) return true
  }
  return false
}

// One hub node per topic, keyed apart from every task id so the two kinds never collide.
export function topicNodeId(topicId: string): string {
  return `${TOPIC_NODE_PREFIX}${topicId}`
}

export function isTopicNodeId(nodeId: string): boolean {
  return nodeId.startsWith(TOPIC_NODE_PREFIX)
}

export function topicIdFromNode(nodeId: string): string {
  return nodeId.slice(TOPIC_NODE_PREFIX.length)
}

export function topicByChain(links: readonly TopicLink[]): Map<string, string> {
  const byChain = new Map<string, string>()
  for (const link of links) byChain.set(link.chainId, link.topicId)
  return byChain
}

export function topicPositions(state: TopicState): Map<string, TopicPosition> {
  return new Map(state.positions.map((point) => [point.topicId, point]))
}

export function topicOf(state: TopicState, topicId: string): Topic | undefined {
  return state.topics.find((topic) => topic.id === topicId)
}

export function topicColorToken(color: TopicColor): string {
  return `var(--${color})`
}

// A new topic takes a color nobody is using yet, so an accepted suggestion never arrives wearing the
// same hue as a hub already on the map.
export function freeTopicColor(used: Iterable<TopicColor>): TopicColor {
  const taken = new Set(used)
  const free = TOPIC_COLOR_LABELS.find((option) => !taken.has(option.id))
  return free ? free.id : 'accent-dot'
}
