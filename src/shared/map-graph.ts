import { topicNodeId } from './map-topics'
import type { MapTask, TaskChainState, Topic } from './types'

export interface MapGraphNode {
  id: string
  kind: 'task' | 'topic'
  taskId: string
  topicId: string | null
  text: string
  date: string
  state: TaskChainState | null
  chainId: string
  copies: string[]
  count: number
  firstDate: string
  lastDate: string
  saved: { x: number; y: number } | null
}

export type MapLinkKind = 'branch' | 'carry' | 'topic' | 'proposed'

// A hub spoke, whether it is written down or only offered: both hang a chain off a hub, and neither
// is a reading order the layout should follow.
export function isHubLink(kind: MapLinkKind): boolean {
  return kind === 'topic' || kind === 'proposed'
}

export interface MapGraphLink {
  id: string
  kind: MapLinkKind
  source: string
  target: string
  sourceTaskId: string
  targetTaskId: string
}

export interface MapGraph {
  nodes: MapGraphNode[]
  links: MapGraphLink[]
  nodeIdByTaskId: ReadonlyMap<string, string>
}

export interface CollapseOptions {
  expandAll: boolean
  expanded: ReadonlySet<string>
}

export interface TopicGraphInput {
  list: readonly Topic[]
  byChain: ReadonlyMap<string, string>
  points: ReadonlyMap<string, { x: number; y: number }>
}

/** A task with no written text is not a thought, so it earns no node and no link. */
export function visibleMapTasks<T extends { text: string }>(tasks: readonly T[]): T[] {
  return tasks.filter((task) => task.text.trim() !== '')
}

interface ChainHalf {
  latest: MapTask
  firstDate: string
  lastDate: string
  copies: string[]
  expanded: boolean
}

function compareCopies(a: MapTask, b: MapTask): number {
  return (
    a.dateCreated.localeCompare(b.dateCreated) ||
    a.orderIndex - b.orderIndex ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

export function dateColumns(nodes: readonly MapGraphNode[]): string[] {
  return [...new Set(nodes.filter((node) => node.kind === 'task').map((node) => node.date))].sort()
}

export function buildMapGraph(
  tasks: readonly MapTask[],
  states: readonly TaskChainState[],
  options: CollapseOptions,
  topics?: TopicGraphInput,
): MapGraph {
  const stateById = new Map(states.map((state) => [state.id, state]))
  const chains = new Map<string, MapTask[]>()
  for (const task of tasks) {
    const chain = chains.get(task.chainId)
    if (chain) chain.push(task)
    else chains.set(task.chainId, [task])
  }

  const nodes: MapGraphNode[] = []
  const nodeIdByTaskId = new Map<string, string>()
  const nodeIds = new Set<string>()
  const representativeByChain = new Map<string, string>()
  const boundsByChain = new Map<string, { first: string; last: string }>()
  for (const [chainId, chain] of chains) {
    chain.sort(compareCopies)
    const latest = chain[chain.length - 1]
    if (!latest) continue
    const half: ChainHalf = {
      latest,
      firstDate: chain[0]?.dateCreated ?? latest.dateCreated,
      lastDate: latest.dateCreated,
      copies: chain.map((task) => task.id),
      expanded: chain.length === 1 || options.expandAll || options.expanded.has(chainId),
    }
    boundsByChain.set(chainId, { first: half.firstDate, last: half.lastDate })
    if (half.expanded) {
      for (const task of chain) {
        nodes.push({
          id: task.id,
          kind: 'task',
          taskId: task.id,
          topicId: null,
          text: task.text,
          date: task.dateCreated,
          state: stateById.get(task.id) ?? null,
          chainId,
          copies: [task.id],
          count: 1,
          firstDate: task.dateCreated,
          lastDate: task.dateCreated,
          saved: task.mapX !== null && task.mapY !== null ? { x: task.mapX, y: task.mapY } : null,
        })
        nodeIdByTaskId.set(task.id, task.id)
        nodeIds.add(task.id)
      }
      representativeByChain.set(chainId, latest.id)
    } else {
      nodes.push({
        id: chainId,
        kind: 'task',
        taskId: latest.id,
        topicId: null,
        text: latest.text,
        date: latest.dateCreated,
        state: stateById.get(latest.id) ?? null,
        chainId,
        copies: half.copies,
        count: chain.length,
        firstDate: half.firstDate,
        lastDate: half.lastDate,
        saved: latest.mapX !== null && latest.mapY !== null ? { x: latest.mapX, y: latest.mapY } : null,
      })
      nodeIds.add(chainId)
      representativeByChain.set(chainId, latest.id)
      for (const task of chain) nodeIdByTaskId.set(task.id, chainId)
    }
  }

  if (topics) {
    for (const topic of topics.list) {
      const members: string[] = []
      let first = ''
      let last = ''
      for (const [chainId, latestId] of representativeByChain) {
        if (topics.byChain.get(chainId) !== topic.id) continue
        const nodeId = nodeIdByTaskId.get(latestId)
        const bounds = boundsByChain.get(chainId)
        if (!nodeId || !bounds) continue
        members.push(nodeId)
        if (first === '' || bounds.first < first) first = bounds.first
        if (bounds.last > last) last = bounds.last
      }
      const point = topics.points.get(topic.id)
      nodes.push({
        id: topicNodeId(topic.id),
        kind: 'topic',
        taskId: '',
        topicId: topic.id,
        text: topic.name,
        date: '',
        state: null,
        chainId: topic.id,
        copies: members,
        count: members.length,
        firstDate: first,
        lastDate: last,
        saved: point ?? null,
      })
      nodeIds.add(topicNodeId(topic.id))
    }
  }

  const links: MapGraphLink[] = []
  const seen = new Set<string>()
  const addLink = (kind: MapLinkKind, source: string, targetTaskId: string): void => {
    const target = nodeIdByTaskId.get(targetTaskId)
    if (!target || !nodeIds.has(source) || source === target) return
    const id = `${kind}:${source}->${target}`
    if (seen.has(id)) return
    seen.add(id)
    links.push({ id, kind, source, target, sourceTaskId: source, targetTaskId })
  }
  const addTaskLink = (kind: MapLinkKind, sourceTaskId: string, targetTaskId: string): void => {
    const source = nodeIdByTaskId.get(sourceTaskId)
    if (source) addLink(kind, source, targetTaskId)
  }
  for (const task of tasks) {
    if (task.parentId !== null) addTaskLink('branch', task.parentId, task.id)
    if (task.carriedFromId !== null) addTaskLink('carry', task.carriedFromId, task.id)
  }
  if (topics) {
    for (const [chainId, topicId] of topics.byChain) {
      const latestId = representativeByChain.get(chainId)
      if (latestId) addLink('topic', topicNodeId(topicId), latestId)
    }
  }

  return { nodes, links, nodeIdByTaskId }
}
