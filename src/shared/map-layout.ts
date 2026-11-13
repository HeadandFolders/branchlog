import dagre from '@dagrejs/dagre'
import { dateColumns, isHubLink, type MapGraph, type MapGraphNode } from './map-graph'
import { separateNearby, type SeparateBody } from './separate'
import type { MapLayoutMode } from './types'

export interface MapSize {
  width: number
  height: number
}

export interface MapPoint {
  x: number
  y: number
}

export const MAP_NODE_WIDTH = 220
export const MAP_COLUMN_PITCH = 280
export const MAP_ROW_GAP = 28
export const MAP_LEFT = 60
export const MAP_TOP = 96

// The date columns start at MAP_LEFT, so the topic rail sits one pitch to the left of them.
export const MAP_HUB_X = MAP_LEFT - MAP_COLUMN_PITCH

const CHARS_PER_LINE = 26
const LINE_HEIGHT = 19
const PAD_Y = 10
const META_ROW = 20

function lineUnits(part: string): number {
  let units = 0
  for (const char of part) units += char.charCodeAt(0) > 0x2e7f ? 2 : 1
  return units
}

export function estimateMapNodeHeight(node: MapGraphNode): number {
  const lines = node.text
    .split('\n')
    .reduce((total, part) => total + Math.max(1, Math.ceil(lineUnits(part) / CHARS_PER_LINE)), 0)
  return PAD_Y * 2 + lines * LINE_HEIGHT + META_ROW
}

export function mapNodeSize(node: MapGraphNode, measured?: ReadonlyMap<string, MapSize>): MapSize {
  return measured?.get(node.id) ?? { width: MAP_NODE_WIDTH, height: estimateMapNodeHeight(node) }
}

export function mapNodeSizes(graph: MapGraph, measured?: ReadonlyMap<string, MapSize>): Map<string, MapSize> {
  return new Map(graph.nodes.map((node) => [node.id, mapNodeSize(node, measured)]))
}

export function columnX(date: string, columns: readonly string[]): number {
  return MAP_LEFT + Math.max(0, columns.indexOf(date)) * MAP_COLUMN_PITCH
}

export function layoutMapGraph(graph: MapGraph, sizes: ReadonlyMap<string, MapSize>): Map<string, MapPoint> {
  const columns = dateColumns(graph.nodes)
  const dagreGraph = new dagre.graphlib.Graph()
  dagreGraph.setGraph({ rankdir: 'LR', nodesep: MAP_ROW_GAP, ranksep: MAP_COLUMN_PITCH })
  dagreGraph.setDefaultEdgeLabel(() => ({}))
  for (const node of graph.nodes) {
    const size = mapNodeSize(node, sizes)
    dagreGraph.setNode(node.id, { width: size.width, height: size.height })
  }
  // The hub rail is not part of the date columns, so a spoke never drags a column out of order.
  for (const link of graph.links) {
    if (!isHubLink(link.kind)) dagreGraph.setEdge(link.source, link.target)
  }
  dagre.layout(dagreGraph)

  const points = new Map<string, MapPoint>()
  for (const date of columns) {
    const column = graph.nodes.filter((node) => node.date === date)
    column.sort((a, b) => (dagreGraph.node(a.id).y ?? 0) - (dagreGraph.node(b.id).y ?? 0) || (a.id < b.id ? -1 : 1))
    let y = MAP_TOP
    for (const node of column) {
      points.set(node.id, { x: columnX(date, columns), y })
      y += mapNodeSize(node, sizes).height + MAP_ROW_GAP
    }
  }
  let rail = MAP_TOP
  for (const hub of graph.nodes.filter((node) => node.kind === 'topic').sort(compareByLabel)) {
    points.set(hub.id, { x: MAP_HUB_X, y: rail })
    rail += mapNodeSize(hub, sizes).height + MAP_ROW_GAP
  }
  return points
}

// A hub with no stored point joins the bottom of the left rail, under every hub already standing there.
export function railPoint(
  hub: MapGraphNode,
  graph: MapGraph,
  placed: ReadonlyMap<string, MapPoint>,
  sizes: ReadonlyMap<string, MapSize>,
): MapPoint {
  let y = MAP_TOP
  for (const node of graph.nodes) {
    if (node.kind !== 'topic' || node.id === hub.id) continue
    const point = placed.get(node.id)
    if (!point) continue
    y = Math.max(y, point.y + mapNodeSize(node, sizes).height + MAP_ROW_GAP)
  }
  return { x: MAP_HUB_X, y }
}

export function placeNearParent(
  node: MapGraphNode,
  graph: MapGraph,
  placed: ReadonlyMap<string, MapPoint>,
  sizes: ReadonlyMap<string, MapSize>,
): MapPoint {
  const link =
    graph.links.find((item) => item.target === node.id && item.kind === 'branch') ??
    graph.links.find((item) => item.target === node.id)
  const parentPoint = link ? placed.get(link.source) : undefined
  if (link && parentPoint) {
    const parentHeight = sizes.get(link.source)?.height ?? 60
    return { x: parentPoint.x + 48, y: parentPoint.y + parentHeight + MAP_ROW_GAP }
  }
  const columns = dateColumns(graph.nodes)
  const x = columnX(node.date, columns)
  let y = MAP_TOP
  for (const other of graph.nodes) {
    const point = placed.get(other.id)
    if (!point || point.x !== x) continue
    y = Math.max(y, point.y + mapNodeSize(other, sizes).height + MAP_ROW_GAP)
  }
  return { x, y }
}

/**
 * Where the copies of a chain go when it opens. The held copy takes the spot the chain had; on the
 * timeline the rest fall back onto their own date columns, and on the mind map they trail one pitch to
 * the left of it, so opening a chain keeps its reading next to the node the person was looking at.
 */
export function expansionPoints(
  chain: MapGraphNode,
  copies: readonly MapGraphNode[],
  chainPoint: MapPoint,
  graph: MapGraph,
  mode: MapLayoutMode = 'timeline',
): Map<string, MapPoint> {
  const columns = dateColumns(graph.nodes)
  const dates = [...new Set(copies.map((copy) => copy.date))].sort()
  const anchor = Math.max(0, dates.indexOf(chain.date))
  const points = new Map<string, MapPoint>()
  for (const copy of copies) {
    if (copy.id === chain.taskId) {
      points.set(copy.id, { ...chainPoint })
      continue
    }
    const steps = Math.max(0, anchor - dates.indexOf(copy.date))
    points.set(
      copy.id,
      mode === 'mind'
        ? { x: chainPoint.x - steps * MAP_COLUMN_PITCH, y: chainPoint.y }
        : { x: columnX(copy.date, columns), y: chainPoint.y },
    )
  }
  return points
}

export function settleNewNodes(
  base: ReadonlyMap<string, MapPoint>,
  graph: MapGraph,
  sizes: ReadonlyMap<string, MapSize>,
  newIds: readonly string[],
): Map<string, MapPoint> {
  const next = new Map(base)
  for (const id of newIds) {
    if (!next.has(id)) continue
    const bodies: SeparateBody[] = []
    for (const node of graph.nodes) {
      const point = next.get(node.id)
      if (!point) continue
      const size = mapNodeSize(node, sizes)
      bodies.push({
        id: node.id,
        x: point.x,
        y: point.y,
        width: size.width,
        height: size.height,
        fixed: false,
        pinned: node.id !== id,
        parentId: null,
      })
    }
    for (const move of separateNearby(bodies, id)) next.set(move.id, { x: move.x, y: move.y })
  }
  return next
}

const UNSORTED_RANK = 3

function compareByPlace(a: MapGraphNode, b: MapGraphNode): number {
  return (
    a.firstDate.localeCompare(b.firstDate) ||
    a.lastDate.localeCompare(b.lastDate) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

function compareByLabel(a: MapGraphNode, b: MapGraphNode): number {
  return a.text.localeCompare(b.text, undefined, { sensitivity: 'base' }) || compareByPlace(a, b)
}

export interface UnsortedAnchor {
  x: number
  y: number
  count: number
}

// The unassigned chains share one block instead of a hub of their own, so the label sits over them.
export function unsortedAnchor(graph: MapGraph, points: ReadonlyMap<string, MapPoint>): UnsortedAnchor | null {
  const block = unassignedChains(graph).filter((node) => points.has(node.id))
  if (block.length === 0) return null
  return {
    x: MAP_LEFT + UNSORTED_RANK * MAP_COLUMN_PITCH,
    y: Math.min(...block.map((node) => points.get(node.id)?.y ?? Number.POSITIVE_INFINITY)) - 34,
    count: block.length,
  }
}

// Unsorted means a chain that answers to no hub and hangs off no node that does: the root of its own
// reading. A branch under a hub's chain is placed with its parent, so it is not part of the block.
// A chain with a hub only on offer counts as claimed: it stands beside that ghost, not in the block.
function unassignedChains(graph: MapGraph): MapGraphNode[] {
  const assigned = new Set(graph.links.filter((link) => isHubLink(link.kind)).map((link) => link.target))
  const child = new Set(graph.links.filter((link) => !isHubLink(link.kind)).map((link) => link.target))
  return graph.nodes
    .filter((node) => node.kind === 'task' && !assigned.has(node.id) && !child.has(node.id))
    .sort(compareByPlace)
}

/**
 * Hubs on the left, their chains beside them, and every branch one column further right. Chains with no
 * hub keep one shared block at the far right, so they read as unsorted rather than as their own topic.
 * Anything already placed stays exactly where it was.
 */
export function layoutMindMapGraph(
  graph: MapGraph,
  sizes: ReadonlyMap<string, MapSize>,
  placed?: ReadonlyMap<string, MapPoint>,
): Map<string, MapPoint> {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]))
  const points = new Map<string, MapPoint>()
  for (const [id, point] of placed ?? []) {
    if (nodeById.has(id)) points.set(id, { ...point })
  }
  const height = (node: MapGraphNode): number => mapNodeSize(node, sizes).height
  const topicLinks = graph.links.filter((link) => isHubLink(link.kind))

  const children = (sourceId: string): MapGraphNode[] =>
    graph.links
      .filter((link) => link.source === sourceId && !isHubLink(link.kind))
      .map((link) => nodeById.get(link.target))
      .filter((node): node is MapGraphNode => node !== undefined)
      .sort(compareByPlace)

  const spread = (node: MapGraphNode): void => {
    for (const child of children(node.id)) {
      if (points.has(child.id)) continue
      points.set(child.id, placeNearParent(child, graph, points, sizes))
      spread(child)
    }
  }

  const hubs = graph.nodes.filter((node) => node.kind === 'topic').sort(compareByLabel)
  let cursor = MAP_TOP
  for (const hub of hubs) {
    // Only a point the caller handed in keeps a hub where it is, so Re-arrange truly re-stacks.
    if (!points.has(hub.id)) points.set(hub.id, { x: MAP_LEFT, y: cursor })
    const at = points.get(hub.id)
    if (at) cursor = Math.max(cursor, at.y + height(hub) + MAP_ROW_GAP)

    const members = topicLinks
      .filter((link) => link.source === hub.id)
      .map((link) => nodeById.get(link.target))
      .filter((node): node is MapGraphNode => node !== undefined && node.kind === 'task')
      .sort(compareByPlace)
    let branch = at ? at.y : MAP_TOP
    for (const member of members) {
      if (!points.has(member.id)) {
        points.set(member.id, { x: MAP_LEFT + MAP_COLUMN_PITCH, y: branch })
        spread(member)
      }
      const atMember = points.get(member.id)
      if (atMember) branch = Math.max(branch, atMember.y + height(member) + MAP_ROW_GAP)
    }
    cursor = Math.max(cursor, branch)
  }

  const block = unassignedChains(graph)
  let blockY = Math.max(cursor, MAP_TOP)
  for (const node of block) {
    if (!points.has(node.id)) {
      points.set(node.id, { x: MAP_LEFT + UNSORTED_RANK * MAP_COLUMN_PITCH, y: blockY })
      spread(node)
    }
    const at = points.get(node.id)
    if (at) blockY = Math.max(blockY, at.y + height(node) + MAP_ROW_GAP)
  }

  for (const node of graph.nodes) {
    if (points.has(node.id)) continue
    points.set(node.id, placeNearParent(node, graph, points, sizes))
  }
  stackByRank(graph, sizes, points)
  return points
}

// A rank is one x value. Inside it a node may only ever sit below the one before it, so a full
// mind-map tidy cannot leave two pills printed on top of each other.
function stackByRank(graph: MapGraph, sizes: ReadonlyMap<string, MapSize>, points: Map<string, MapPoint>): void {
  const ranks = new Map<number, MapGraphNode[]>()
  for (const node of graph.nodes) {
    const point = points.get(node.id)
    if (!point) continue
    const rank = ranks.get(point.x)
    if (rank) rank.push(node)
    else ranks.set(point.x, [node])
  }
  for (const [x, rank] of ranks) {
    rank.sort((a, b) => (points.get(a.id)?.y ?? 0) - (points.get(b.id)?.y ?? 0) || (a.id < b.id ? -1 : 1))
    let bottom = MAP_TOP
    for (const node of rank) {
      const point = points.get(node.id)
      if (!point) continue
      const y = Math.max(point.y, bottom)
      if (y !== point.y) points.set(node.id, { x, y })
      bottom = y + mapNodeSize(node, sizes).height + MAP_ROW_GAP
    }
  }
}