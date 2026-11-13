import { expect, test } from '@playwright/test'
import { buildMapGraph, type MapGraph, type TopicGraphInput } from '../src/shared/map-graph'
import { MAP_LEFT, layoutMindMapGraph, mapNodeSizes, unsortedAnchor } from '../src/shared/map-layout'
import { applyProposals, isProposedHub, proposalNodeId } from '../src/shared/map-proposals'
import { topicNodeId } from '../src/shared/map-topics'
import type { MapTask, TaskChainState, Topic, TopicSuggestion } from '../src/shared/types'

function task(id: string, dateCreated: string, extra: Partial<MapTask> = {}): MapTask {
  return {
    id,
    text: id,
    dateCreated,
    dateCompleted: null,
    droppedAt: null,
    parentId: null,
    carriedFromId: null,
    chainId: id,
    orderIndex: 0,
    mapX: null,
    mapY: null,
    ...extra,
  }
}

function openState(id: string): TaskChainState {
  return { id, state: 'open', date: null, copyId: null, copyDate: null, carriedFromDay: null, carriedDays: 0 }
}

function graphOf(tasks: readonly MapTask[], topics?: TopicGraphInput, expanded?: Set<string>): MapGraph {
  return buildMapGraph(tasks, tasks.map((item) => openState(item.id)), { expandAll: false, expanded: expanded ?? new Set() }, topics)
}

function proposal(chainId: string, topicName: string, topicId: string | null = null): TopicSuggestion {
  return { chainId, topicId, topicName }
}

const day1 = '2026-11-01'
const day2 = '2026-11-02'
const day4 = '2026-11-04'

function notebook(): MapTask[] {
  return [
    task('a1', day1, { chainId: 'a' }),
    task('a2', day2, { chainId: 'a', carriedFromId: 'a1' }),
    task('a3', day4, { chainId: 'a', carriedFromId: 'a2', text: 'Milk' }),
    task('b1', day4, { text: 'Bread' }),
  ]
}

function groceries(): Topic {
  return { id: 't1', name: 'Groceries', color: 'accent-dot', createdAt: `${day1}T09:00:00.000Z` }
}

test('a suggestion for a name the notebook has never used grows a ghost hub beside the chain', () => {
  const base = graphOf(notebook())
  const graph = applyProposals(base, [proposal('a', 'Errands')])

  const ghosts = graph.nodes.filter(isProposedHub)
  expect(ghosts).toHaveLength(1)
  const hub = ghosts[0]
  expect(hub?.id).toBe(proposalNodeId('Errands'))
  expect(hub?.kind).toBe('topic')
  expect(hub?.text).toBe('Errands')
  expect(hub?.taskId).toBe('')
  expect(hub?.topicId).toBeNull()
  expect(hub?.count).toBe(1)
  expect(hub?.copies).toEqual(['a'])
  expect(hub?.firstDate).toBe(day1)
  expect(hub?.lastDate).toBe(day4)

  const spoke = graph.links.find((link) => link.kind === 'proposed')
  expect(spoke).toMatchObject({ id: `proposed:${proposalNodeId('Errands')}->a`, source: proposalNodeId('Errands'), target: 'a' })
  // Nothing about a proposal is stored, so the chains the map already drew keep their own links.
  expect(graph.nodes.filter((node) => node.kind === 'task')).toEqual(base.nodes.filter((node) => node.kind === 'task'))
  expect(graph.links.filter((link) => link.kind !== 'proposed')).toEqual(base.links)
})

test('two rows naming the same topic answer with one hub carrying both spokes', () => {
  const graph = applyProposals(graphOf(notebook()), [proposal('a', 'Errands'), proposal('b1', '  errands  ')])

  const hubs = graph.nodes.filter((node) => node.kind === 'topic')
  expect(hubs).toHaveLength(1)
  expect(hubs[0]?.id).toBe(proposalNodeId('Errands'))
  expect(hubs[0]?.count).toBe(2)
  expect(hubs[0]?.copies).toEqual(['a', 'b1'])
  expect(graph.links.filter((link) => link.kind === 'proposed').map((link) => link.target)).toEqual(['a', 'b1'])
})

test('a suggestion for a topic that exists hangs off the real hub and adds no ghost', () => {
  const topics: TopicGraphInput = { list: [groceries()], byChain: new Map([['b1', 't1']]), points: new Map() }
  const base = graphOf(notebook(), topics)
  const graph = applyProposals(base, [proposal('a', 'groceries', 't1')])

  expect(graph.nodes).toHaveLength(base.nodes.length)
  expect(graph.nodes.some(isProposedHub)).toBe(false)
  const spoke = graph.links.find((link) => link.kind === 'proposed')
  expect(spoke?.source).toBe(topicNodeId('t1'))
  expect(spoke?.target).toBe('a')
  // The hub's own tally stays the stored one: an offer is a drawing, not yet a filing.
  const real = graph.nodes.find((node) => node.id === topicNodeId('t1'))
  expect(real?.copies).toEqual(['b1'])
  expect(real?.count).toBe(1)
})

test('a chain the map does not show, and a pair already drawn, leave the graph untouched', () => {
  const base = graphOf(notebook())
  expect(applyProposals(base, [])).toBe(base)
  expect(applyProposals(base, [proposal('gone', 'Errands')])).toBe(base)

  const topics: TopicGraphInput = { list: [groceries()], byChain: new Map([['a', 't1']]), points: new Map() }
  const filed = graphOf(notebook(), topics)
  expect(applyProposals(filed, [proposal('a', 'Groceries', 't1')])).toBe(filed)
})

test('an expanded chain takes its spoke on the newest copy', () => {
  const base = graphOf(notebook(), undefined, new Set(['a']))
  const graph = applyProposals(base, [proposal('a', 'Errands')])

  expect(graph.links.find((link) => link.kind === 'proposed')?.target).toBe('a3')
})

test('a chain standing only on offer leaves the unsorted block and reads beside its ghost', () => {
  const base = graphOf(notebook())
  const offered = applyProposals(base, [proposal('a', 'Errands')])
  const points = layoutMindMapGraph(offered, mapNodeSizes(offered))
  const plain = layoutMindMapGraph(base, mapNodeSizes(base))

  const hub = points.get(proposalNodeId('Errands'))
  expect(hub?.x).toBe(MAP_LEFT)
  expect(points.get('a')?.x).toBeGreaterThan(hub?.x ?? 0)
  // Without the offer both chains are unsorted and share one column; with it only Bread is.
  expect(plain.get('a')?.x).toBe(plain.get('b1')?.x)
  expect(points.get('b1')?.x).toBeGreaterThan(points.get('a')?.x ?? 0)
  expect(unsortedAnchor(offered, points)?.count).toBe(1)
  expect(unsortedAnchor(base, plain)?.count).toBe(2)
})
