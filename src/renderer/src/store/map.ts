import { create } from 'zustand'
import type { Viewport } from '@xyflow/react'
import { buildMapGraph, type MapGraph, type MapGraphNode, type TopicGraphInput } from '@shared/map-graph'
import {
  expansionPoints,
  layoutMapGraph,
  layoutMindMapGraph,
  mapNodeSizes,
  placeNearParent,
  railPoint,
  settleNewNodes,
  type MapPoint,
  type MapSize,
} from '@shared/map-layout'
import { topicByChain, topicNodeId, topicPositions, freeTopicColor, normalizeTopicName } from '@shared/map-topics'
import { applyProposals, isProposedHub } from '@shared/map-proposals'
import type {
  MapLayoutMode,
  MapPosition,
  MapTask,
  TaskChainState,
  Topic,
  TopicAssignInput,
  TopicColor,
  TopicCreateInput,
  TopicLink,
  TopicPosition,
  TopicRenameInput,
  TopicState,
  TopicSuggestion,
  TopicWriteResult,
} from '@shared/types'
import { pushMapHistory, pushTopicHistory } from './history'
import { usePreferences } from './preferences'

export interface ChainInfo {
  count: number
  latestId: string
}

export type TopicDialog =
  | { kind: 'assign'; chainId: string; label: string }
  | { kind: 'topic'; topicId: string }
  | null

type MapLayout = (
  graph: MapGraph,
  sizes: ReadonlyMap<string, MapSize>,
  placed?: ReadonlyMap<string, MapPoint>,
) => Map<string, MapPoint>

// The mind map gives a hub a rank of its own; the timeline keeps every hub on one left rail.
function layoutFor(mode: MapLayoutMode): MapLayout {
  if (mode === 'mind') return layoutMindMapGraph
  return (graph, sizes) => layoutMapGraph(graph, sizes)
}

interface TopicSnapshotSource {
  topics: readonly Topic[]
  chainTopics: readonly TopicLink[]
  points: ReadonlyMap<string, MapPoint>
}

// The whole topic set as the tables hold it, read from the live points so an undo hands back what was seen.
function topicStateOf(state: TopicSnapshotSource): TopicState {
  const positions: TopicPosition[] = []
  for (const topic of state.topics) {
    const point = state.points.get(topicNodeId(topic.id))
    if (point) positions.push({ topicId: topic.id, x: point.x, y: point.y })
  }
  return {
    topics: state.topics.map((topic) => ({ ...topic })),
    links: state.chainTopics.map((link) => ({ ...link })),
    positions,
  }
}

// Hubs read their stored point, unless this session has already moved one.
function topicInput(state: MapState): TopicGraphInput {
  const points = new Map<string, MapPoint>()
  for (const [topicId, position] of state.topicPoints) points.set(topicId, { x: position.x, y: position.y })
  for (const topic of state.topics) {
    const point = state.points.get(topicNodeId(topic.id))
    if (point) points.set(topic.id, point)
  }
  return { list: state.topics, byChain: topicByChain(state.chainTopics), points }
}

interface MapState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  tasks: MapTask[]
  states: TaskChainState[]
  topics: Topic[]
  chainTopics: TopicLink[]
  topicPoints: ReadonlyMap<string, TopicPosition>
  graph: MapGraph | null
  nodesById: ReadonlyMap<string, MapGraphNode>
  chains: ReadonlyMap<string, ChainInfo>
  points: ReadonlyMap<string, MapPoint>
  expanded: ReadonlySet<string>
  dialog: TopicDialog
  viewport: Viewport | null
  legendOpen: boolean
  proposals: TopicSuggestion[]
  organizing: boolean
  organizeNote: string | null
  load: () => Promise<void>
  syncGraph: () => void
  toggleExpanded: (chainId: string) => void
  toggleLegend: () => void
  setMode: (mode: MapLayoutMode) => void
  openDialog: (dialog: TopicDialog) => void
  closeDialog: () => void
  moveNode: (nodeId: string, point: MapPoint) => void
  rearrange: () => void
  restorePoints: (points: readonly MapPosition[]) => void
  restoreTopics: (state: TopicState) => void
  createTopic: (name: string, color: TopicColor, chainId?: string) => Promise<void>
  renameTopic: (topicId: string, name: string, color: TopicColor) => Promise<void>
  removeTopic: (topicId: string) => Promise<void>
  assignTopic: (chainId: string, topicId: string | null) => Promise<void>
  organize: () => Promise<void>
  acceptProposal: (chainId: string) => Promise<void>
  dismissProposal: (chainId: string) => Promise<void>
  acceptAllProposals: () => Promise<void>
  closeProposals: () => void
  setViewport: (viewport: Viewport) => void
}

function resolvePoints(
  graph: MapGraph,
  previous: MapGraph | null,
  previousPoints: ReadonlyMap<string, MapPoint>,
  mode: MapLayoutMode,
): Map<string, MapPoint> {
  const sizes = mapNodeSizes(graph)
  const next = new Map<string, MapPoint>()
  const fresh: MapGraphNode[] = []
  const collapsed = (previous?.nodes ?? []).filter((node) => node.kind === 'task' && node.count > 1)
  const anchorIds = new Set(collapsed.map((node) => node.id))
  const anchorCopies = new Map(collapsed.map((node) => [node.chainId, node.taskId]))
  for (const node of graph.nodes) {
    // While a chain was collapsed its one point stood for the whole chain and sat in the latest
    // copy's column, so on expansion that point belongs to the latest copy only.
    const inherited =
      node.kind === 'topic'
        ? previousPoints.get(node.id) ?? node.saved
        : node.count > 1
          ? previousPoints.get(node.taskId) ?? previousPoints.get(node.id) ?? node.saved
          : anchorIds.has(node.chainId)
            ? node.id === anchorCopies.get(node.chainId)
              ? previousPoints.get(node.chainId) ?? node.saved
              : node.saved
            : previousPoints.get(node.id) ?? previousPoints.get(node.taskId) ?? node.saved
    if (inherited) next.set(node.id, inherited)
    else fresh.push(node)
  }
  if (fresh.length === 0) return next
  if (next.size === 0) return layoutFor(mode)(graph, sizes)

  const previousById = new Map(previous?.nodes.map((node) => [node.id, node]) ?? [])
  const handledChains = new Set<string>()
  const moved: string[] = []
  for (const node of fresh) {
    if (next.has(node.id) || node.kind !== 'task') continue
    const chainNode = previousById.get(node.chainId)
    const chainPoint = previousPoints.get(node.chainId) ?? next.get(node.chainId)
    if (!chainNode || !chainPoint || handledChains.has(node.chainId)) continue
    handledChains.add(node.chainId)
    const copies = graph.nodes.filter((item) => item.chainId === node.chainId)
    const spread = expansionPoints(chainNode, copies, chainPoint, graph, mode)
    for (const copy of copies) {
      if (next.has(copy.id)) continue
      const point = spread.get(copy.id)
      if (!point) continue
      next.set(copy.id, point)
      moved.push(copy.id)
    }
  }
  for (const node of fresh) {
    // Whatever is still unplaced belongs to the active reading: mind map ranks, or the timeline
    // column beside its parent with a new hub joining the rail.
    if (next.has(node.id)) continue
    const point =
      mode === 'mind'
        ? layoutMindMapGraph(graph, sizes, next).get(node.id)
        : node.kind === 'topic'
          ? railPoint(node, graph, next, sizes)
          : placeNearParent(node, graph, next, sizes)
    if (!point) continue
    next.set(node.id, point)
    moved.push(node.id)
  }
  return settleNewNodes(next, graph, sizes, moved)
}

function chainInfo(tasks: readonly MapTask[]): Map<string, ChainInfo> {
  const chains = new Map<string, ChainInfo>()
  const latestDate = new Map<string, string>()
  for (const task of tasks) {
    const info = chains.get(task.chainId)
    if (!info) {
      chains.set(task.chainId, { count: 1, latestId: task.id })
      latestDate.set(task.chainId, task.dateCreated)
      continue
    }
    info.count += 1
    if (task.dateCreated >= (latestDate.get(task.chainId) ?? '')) {
      info.latestId = task.id
      latestDate.set(task.chainId, task.dateCreated)
    }
  }
  return chains
}

async function writePoints(points: readonly MapPosition[]): Promise<void> {
  if (points.length === 0) return
  try {
    const wrote = await window.branchlog.map.savePositions([...points])
    if (!wrote.ok) useMap.setState({ error: 'Could not save that position.' })
  } catch (error) {
    console.error(error)
    useMap.setState({ error: 'Could not save that position.' })
  }
}

function writeHubPoints(positions: readonly TopicPosition[]): void {
  if (positions.length === 0) return
  try {
    const wrote = window.branchlog.topics.savePositionsSync([...positions])
    if (!wrote.ok) useMap.setState({ error: 'Could not save that position.' })
  } catch (error) {
    console.error(error)
    useMap.setState({ error: 'Could not save that position.' })
  }
}

function applyPoints(tasks: readonly MapTask[], points: readonly MapPosition[]): MapTask[] {
  const byId = new Map(points.map((point) => [point.taskId, point]))
  return tasks.map((task) => {
    const point = byId.get(task.id)
    return point ? { ...task, mapX: point.x, mapY: point.y } : task
  })
}

function withoutProposal(proposals: readonly TopicSuggestion[], chainId: string): TopicSuggestion[] {
  return proposals.filter((proposal) => proposal.chainId !== chainId)
}

/**
 * Accept all is one decision, so it is one write and one undo step. New topics are minted here the
 * way a single create mints one, and the whole small table set goes back through the same channel
 * undo uses, so main still owns what landed.
 */
function acceptedState(state: MapState, proposals: readonly TopicSuggestion[]): TopicState | null {
  const topics: Topic[] = state.topics.map((topic) => ({ ...topic }))
  const byName = new Map(topics.map((topic) => [normalizeTopicName(topic.name), topic]))
  const links: TopicLink[] = state.chainTopics.map((link) => ({ ...link }))
  const held = new Set(links.map((link) => link.chainId))
  const color = freeTopicColor(topics.map((topic) => topic.color))
  let wrote = false
  for (const proposal of proposals) {
    if (held.has(proposal.chainId) || proposal.topicName.trim() === '') continue
    let topicId = proposal.topicId
    if (topicId === null) {
      const existing = byName.get(normalizeTopicName(proposal.topicName))
      const topic: Topic = existing ?? {
        id: crypto.randomUUID(),
        name: proposal.topicName.trim(),
        color,
        createdAt: new Date().toISOString(),
      }
      if (!existing) {
        topics.push(topic)
        byName.set(normalizeTopicName(topic.name), topic)
      }
      topicId = topic.id
    }
    held.add(proposal.chainId)
    links.push({ chainId: proposal.chainId, topicId })
    wrote = true
  }
  if (!wrote) return null
  // The live point of every hub that already stands, so a batch accept never teleports one.
  return { topics, links, positions: topicStateOf({ ...state, topics, chainTopics: links }).positions }
}

// A topic write answers with the whole table set, so the page adopts that instead of guessing what landed.
async function writeTopic(run: () => Promise<TopicWriteResult>): Promise<boolean> {
  try {
    const result = await run()
    if (!result.ok || !result.state) {
      useMap.setState({ error: result.message ?? 'Could not save that topic.' })
      return false
    }
    useMap.setState({
      topics: result.state.topics,
      chainTopics: result.state.links,
      topicPoints: topicPositions(result.state),
    })
    useMap.getState().syncGraph()
    return true
  } catch (error) {
    console.error(error)
    useMap.setState({ error: 'Could not save that topic.' })
    return false
  }
}

export const useMap = create<MapState>((set, get) => ({
  status: 'idle',
  error: null,
  tasks: [],
  states: [],
  topics: [],
  chainTopics: [],
  topicPoints: new Map(),
  graph: null,
  nodesById: new Map(),
  chains: new Map(),
  points: new Map(),
  expanded: new Set(),
  dialog: null,
  viewport: null,
  legendOpen: true,
  proposals: [],
  organizing: false,
  organizeNote: null,

  load: async () => {
    set({ status: 'loading', error: null })
    try {
      const data = await window.branchlog.map.load()
      set({
        tasks: data.tasks,
        states: data.states,
        topics: data.topics,
        chainTopics: data.chainTopics,
        topicPoints: topicPositions({ topics: data.topics, links: data.chainTopics, positions: data.topicPositions }),
        status: 'ready',
      })
      get().syncGraph()
    } catch (error) {
      console.error(error)
      set({ status: 'error', error: error instanceof Error ? error.message : 'Could not load the concept map.' })
    }
  },

  syncGraph: () => {
    const state = get()
    if (state.status !== 'ready') return
    const preferences = usePreferences.getState()
    const assigned = topicByChain(state.chainTopics)
    // A chain the person filed by hand while the answer was in flight has nothing left to propose.
    const proposals = state.proposals.filter((proposal) => !assigned.has(proposal.chainId))
    const graph = applyProposals(
      buildMapGraph(
        state.tasks,
        state.states,
        { expandAll: preferences.mapExpandChains, expanded: state.expanded },
        state.topics.length === 0 ? undefined : topicInput(state),
      ),
      proposals,
    )
    set({
      proposals,
      graph,
      nodesById: new Map(graph.nodes.map((node) => [node.id, node])),
      chains: chainInfo(state.tasks),
      points: resolvePoints(graph, state.graph, state.points, preferences.mapLayout),
    })
  },

  toggleExpanded: (chainId) => {
    const expanded = new Set(get().expanded)
    if (expanded.has(chainId)) expanded.delete(chainId)
    else expanded.add(chainId)
    set({ expanded })
    get().syncGraph()
  },

  toggleLegend: () => set((state) => ({ legendOpen: !state.legendOpen })),

  openDialog: (dialog) => set({ dialog }),

  closeDialog: () => set({ dialog: null }),

  setMode: (mode) => {
    if (usePreferences.getState().mapLayout === mode) return
    usePreferences.getState().setMapLayout(mode)
    // The setting rolls itself back when the write fails, so re-arrange only for the value that stuck.
    if (usePreferences.getState().mapLayout !== mode) return
    get().rearrange()
  },

  moveNode: (nodeId, point) => {
    const state = get()
    const node = state.nodesById.get(nodeId)
    const previous = state.points.get(nodeId)
    if (!node || !previous || (previous.x === point.x && previous.y === point.y)) return
    const points = new Map(state.points)
    points.set(nodeId, point)
    // A hub on offer is a row in no table, so moving it stays in this session and writes nothing.
    if (isProposedHub(node)) {
      set({ points })
      return
    }
    if (node.kind === 'topic' && node.topicId) {
      const before = topicStateOf(state)
      const after = topicStateOf({ topics: state.topics, chainTopics: state.chainTopics, points })
      set({ points })
      pushTopicHistory(before, after)
      writeHubPoints([{ topicId: node.topicId, x: point.x, y: point.y }])
      return
    }
    const before: MapPosition[] = [{ taskId: node.taskId, x: previous.x, y: previous.y }]
    const after: MapPosition[] = [{ taskId: node.taskId, x: point.x, y: point.y }]
    set({ points, tasks: applyPoints(state.tasks, after) })
    pushMapHistory(before, after)
    void writePoints(after)
  },

  rearrange: () => {
    const state = get()
    if (!state.graph || state.graph.nodes.length === 0) return
    const layout = layoutFor(usePreferences.getState().mapLayout)
    const laid = layout(state.graph, mapNodeSizes(state.graph))
    const before: MapPosition[] = []
    const after: MapPosition[] = []
    const hubs: TopicPosition[] = []
    const points = new Map(state.points)
    for (const node of state.graph.nodes) {
      const point = laid.get(node.id)
      const previous = state.points.get(node.id)
      if (!point) continue
      points.set(node.id, point)
      if (node.kind === 'topic' && node.topicId) {
        if (previous && previous.x === point.x && previous.y === point.y) continue
        hubs.push({ topicId: node.topicId, x: point.x, y: point.y })
        continue
      }
      if (previous) before.push({ taskId: node.taskId, x: previous.x, y: previous.y })
      after.push({ taskId: node.taskId, x: point.x, y: point.y })
    }
    const beforeTopics = topicStateOf(state)
    const afterTopics = topicStateOf({ topics: state.topics, chainTopics: state.chainTopics, points })
    set({ points, tasks: applyPoints(state.tasks, after) })
    pushMapHistory(before, after, hubs.length === 0 ? undefined : { before: beforeTopics, after: afterTopics })
    void writePoints(after)
    writeHubPoints(hubs)
  },

  restorePoints: (points) => {
    const state = get()
    if (!state.graph || points.length === 0) return
    const next = new Map(state.points)
    for (const point of points) {
      const nodeId = state.graph.nodeIdByTaskId.get(point.taskId)
      if (nodeId) next.set(nodeId, { x: point.x, y: point.y })
    }
    set({ points: next, tasks: applyPoints(state.tasks, points) })
    void writePoints(points)
  },

  restoreTopics: (snapshot) => {
    const points = new Map(get().points)
    for (const position of snapshot.positions) {
      points.set(topicNodeId(position.topicId), { x: position.x, y: position.y })
    }
    set({
      points,
      topics: snapshot.topics,
      chainTopics: snapshot.links,
      topicPoints: topicPositions(snapshot),
      dialog: null,
    })
    get().syncGraph()
    try {
      const wrote = window.branchlog.topics.replaceSync(snapshot)
      if (!wrote.ok) set({ error: 'Could not undo that topic change.' })
    } catch (error) {
      console.error(error)
      set({ error: 'Could not undo that topic change.' })
    }
  },

  createTopic: async (name, color, chainId) => {
    const before = topicStateOf(get())
    const input: TopicCreateInput = { id: crypto.randomUUID(), name, color }
    if (!(await writeTopic(() => window.branchlog.topics.create(input)))) return
    if (chainId) await writeTopic(() => window.branchlog.topics.assign({ chainId, topicId: input.id }))
    pushTopicHistory(before, topicStateOf(get()))
    set({ dialog: null })
  },

  renameTopic: async (topicId, name, color) => {
    const before = topicStateOf(get())
    const input: TopicRenameInput = { id: topicId, name, color }
    if (!(await writeTopic(() => window.branchlog.topics.rename(input)))) return
    pushTopicHistory(before, topicStateOf(get()))
    set({ dialog: null })
  },

  removeTopic: async (topicId) => {
    const before = topicStateOf(get())
    if (!(await writeTopic(() => window.branchlog.topics.remove(topicId)))) return
    pushTopicHistory(before, topicStateOf(get()))
    set({ dialog: null })
  },

  assignTopic: async (chainId, topicId) => {
    const before = topicStateOf(get())
    const input: TopicAssignInput = { chainId, topicId }
    if (!(await writeTopic(() => window.branchlog.topics.assign(input)))) return
    pushTopicHistory(before, topicStateOf(get()))
    set({ dialog: null })
  },

  organize: async () => {
    if (get().organizing) return
    set({ organizing: true, organizeNote: null, proposals: [] })
    try {
      const result = await window.branchlog.ai.organize({ requestId: crypto.randomUUID() })
      // An unreachable host is the only thing this button can report: nothing was written, so
      // nothing on the map has changed. The wording stays as calm as an Ask AI answer.
      if (result.kind === 'offline') {
        set({ organizing: false, organizeNote: 'LM Studio is offline.' })
        return
      }
      if (result.kind === 'disabled') {
        set({ organizing: false, organizeNote: 'Comments are off in the AI settings (Ctrl+,).' })
        return
      }
      const proposals = result.kind === 'suggestions' ? result.suggestions : []
      // No offer either means every chain is already filed or the model declined the rows; saying so
      // beats a panel that vanishes without a word.
      set({ organizing: false, proposals, organizeNote: proposals.length === 0 ? 'No topic this time.' : null })
      get().syncGraph()
    } catch (error) {
      console.error(error)
      set({ organizing: false, organizeNote: 'Could not organize with AI.' })
    }
  },

  acceptProposal: async (chainId) => {
    const state = get()
    const proposal = state.proposals.find((item) => item.chainId === chainId)
    if (!proposal) return
    set({ proposals: withoutProposal(state.proposals, chainId) })
    get().syncGraph()
    if (proposal.topicId !== null) {
      await get().assignTopic(chainId, proposal.topicId)
      return
    }
    await get().createTopic(proposal.topicName, freeTopicColor(state.topics.map((topic) => topic.color)), chainId)
  },

  // The only write a dismissal makes is the note that this pair was offered and refused once.
  dismissProposal: async (chainId) => {
    const state = get()
    const proposal = state.proposals.find((item) => item.chainId === chainId)
    if (!proposal) return
    set({ proposals: withoutProposal(state.proposals, chainId) })
    get().syncGraph()
    try {
      const ack = await window.branchlog.topics.dismiss({ chainId, topicName: proposal.topicName })
      if (!ack.ok) set({ error: 'Could not remember that choice.' })
    } catch (error) {
      console.error(error)
      set({ error: 'Could not remember that choice.' })
    }
  },

  acceptAllProposals: async () => {
    const state = get()
    const proposals = [...state.proposals]
    if (proposals.length === 0) return
    const after = acceptedState(state, proposals)
    set({ proposals: [] })
    get().syncGraph()
    if (!after) return
    const before = topicStateOf(state)
    try {
      const wrote = window.branchlog.topics.replaceSync(after)
      if (!wrote.ok) {
        set({ error: 'Could not save those topics.' })
        return
      }
      set({ topics: after.topics, chainTopics: after.links, topicPoints: topicPositions(after) })
      pushTopicHistory(before, after)
      get().syncGraph()
    } catch (error) {
      console.error(error)
      set({ error: 'Could not save those topics.' })
    }
  },

  closeProposals: () => {
    set({ proposals: [], organizeNote: null })
    get().syncGraph()
  },

  setViewport: (viewport) => set({ viewport }),
}))