import { expect, test } from '@playwright/test'
import { buildMapGraph, dateColumns, visibleMapTasks, type TopicGraphInput } from '../src/shared/map-graph'
import type { MapPoint } from '../src/shared/map-layout'
import type { MapTask, TaskChainState, Topic } from '../src/shared/types'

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

function openState(id: string, carriedDays = 0, carriedFromDay: string | null = null): TaskChainState {
  return { id, state: 'open', date: null, copyId: null, copyDate: null, carriedFromDay, carriedDays }
}

function statesOf(tasks: readonly MapTask[]): TaskChainState[] {
  return tasks.map((item) => openState(item.id))
}

const day1 = '2026-11-01'
const day2 = '2026-11-02'
const day4 = '2026-11-04'

function chainTasks(): MapTask[] {
  return [
    task('a1', day1, { chainId: 'a' }),
    task('a2', day2, { chainId: 'a', carriedFromId: 'a1' }),
    task('a3', day4, { chainId: 'a', carriedFromId: 'a2', text: 'Milk' }),
  ]
}

test('a multi-copy chain collapses into one node keyed by the chain id', () => {
  const tasks = chainTasks()
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() })

  expect(graph.nodes).toHaveLength(1)
  const node = graph.nodes[0]
  expect(node?.id).toBe('a')
  expect(node?.taskId).toBe('a3')
  expect(node?.text).toBe('Milk')
  expect(node?.date).toBe(day4)
  expect(node?.count).toBe(3)
  expect(node?.copies).toEqual(['a1', 'a2', 'a3'])
  expect(node?.firstDate).toBe(day1)
  expect(node?.lastDate).toBe(day4)
  for (const id of ['a1', 'a2', 'a3']) expect(graph.nodeIdByTaskId.get(id)).toBe('a')
})

test('copies order by date even when rows arrive shuffled, and the latest copy wins', () => {
  const tasks = [
    task('a3', day4, { chainId: 'a', carriedFromId: 'a2', text: 'latest' }),
    task('a1', day1, { chainId: 'a', text: 'first' }),
    task('a2', day2, { chainId: 'a', carriedFromId: 'a1' }),
  ]
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() })

  const node = graph.nodes[0]
  expect(node?.taskId).toBe('a3')
  expect(node?.text).toBe('latest')
  expect(node?.copies).toEqual(['a1', 'a2', 'a3'])
  expect(node?.saved).toBeNull()
})

test('a chain with one copy is a plain node and a saved position rides along', () => {
  const tasks = [task('b1', day1, { mapX: 140, mapY: 220 })]
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() })

  expect(graph.nodes).toHaveLength(1)
  expect(graph.nodes[0]?.id).toBe('b1')
  expect(graph.nodes[0]?.count).toBe(1)
  expect(graph.nodes[0]?.saved).toEqual({ x: 140, y: 220 })
})

test('an expanded chain becomes one node per copy, each keyed by its own id', () => {
  const tasks = chainTasks()
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set(['a']) })

  expect(graph.nodes.map((node) => node.id)).toEqual(['a1', 'a2', 'a3'])
  for (const node of graph.nodes) {
    expect(node.count).toBe(1)
    expect(node.chainId).toBe('a')
  }
  expect(graph.nodeIdByTaskId.get('a2')).toBe('a2')
})

test('expandAll shows every copy of every chain without touching the expanded set', () => {
  const tasks = [...chainTasks(), task('b1', day2), task('b2', day4, { chainId: 'b', carriedFromId: 'b1' })]
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: true, expanded: new Set() })

  expect(graph.nodes).toHaveLength(5)
  expect(graph.nodes.every((node) => node.count === 1)).toBe(true)
})

test('parentId is a branch link and carriedFromId is a carry link', () => {
  const tasks = [
    task('p', day1),
    task('child', day1, { parentId: 'p' }),
    ...chainTasks(),
  ]
  const collapsed = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() })

  const branch = collapsed.links.find((link) => link.targetTaskId === 'child')
  expect(branch?.kind).toBe('branch')
  expect(branch?.source).toBe('p')
  expect(branch?.target).toBe('child')
  // A carry inside one collapsed chain stays within its own node, so nothing is drawn for it yet.
  expect(collapsed.links.filter((link) => link.kind === 'carry')).toHaveLength(0)

  const open = buildMapGraph(tasks, statesOf(tasks), { expandAll: true, expanded: new Set() })
  const carry = open.links.find((link) => link.targetTaskId === 'a3')
  expect(carry?.kind).toBe('carry')
  expect(carry?.sourceTaskId).toBe('a2')
  expect(carry?.source).toBe('a2')
  expect(carry?.target).toBe('a3')
})

test('links that collapse onto the same pair are drawn once, and separate when the chain is open', () => {
  // Bread was branched from the first copy and carried on; its copy was branched from the second.
  const tasks: MapTask[] = [
    ...chainTasks(),
    task('q1', day4, { chainId: 'q', parentId: 'a1', text: 'from the first day' }),
    task('q2', day4, { chainId: 'q', parentId: 'a2', carriedFromId: 'q1', text: 'the same task later' }),
  ]
  const collapsed = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() })
  expect(collapsed.links.map((link) => `${link.kind}:${link.source}->${link.target}`)).toEqual(['branch:a->q'])

  const open = buildMapGraph(tasks, statesOf(tasks), { expandAll: true, expanded: new Set() })
  expect(
    open.links
      .filter((link) => link.kind === 'branch')
      .map((link) => `${link.source}->${link.target}`)
      .sort(),
  ).toEqual(['a1->q1', 'a2->q2'])
  expect(
    open.links
      .filter((link) => link.kind === 'carry')
      .map((link) => `${link.source}->${link.target}`)
      .sort(),
  ).toEqual(['a1->a2', 'a2->a3', 'q1->q2'])
})

test('links inside one collapsed chain are skipped', () => {
  const tasks = chainTasks()
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() })

  expect(graph.links).toHaveLength(0)

  const doubled = [...tasks, task('a3b', day4, { chainId: 'a', carriedFromId: 'a2', orderIndex: 1 })]
  const secondGraph = buildMapGraph(doubled, statesOf(doubled), { expandAll: false, expanded: new Set() })
  expect(secondGraph.links).toHaveLength(0)
})

test('a link to a task that is not there is skipped, not crashed', () => {
  const tasks = [task('orphan', day1, { parentId: 'gone', carriedFromId: 'alsoGone' })]
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() })

  expect(graph.nodes).toHaveLength(1)
  expect(graph.links).toHaveLength(0)
})

test('the collapsed node carries the state of its latest copy', () => {
  const tasks = chainTasks()
  const states: TaskChainState[] = [
    openState('a1'),
    openState('a2'),
    { id: 'a3', state: 'done', date: day4, copyId: null, copyDate: null, carriedFromDay: day1, carriedDays: 3 },
  ]
  const graph = buildMapGraph(tasks, states, { expandAll: false, expanded: new Set() })

  expect(graph.nodes[0]?.state.state).toBe('done')
  expect(graph.nodes[0]?.state.carriedDays).toBe(3)
})

test('a task with nothing written earns no node', () => {
  const blank = [
    task('e1', day1, { text: '' }),
    task('e2', day2, { text: '   ' }),
    task('e3', day2, { text: '\t\n ' }),
  ]
  expect(visibleMapTasks(blank)).toHaveLength(0)

  const graph = buildMapGraph([], statesOf([]), { expandAll: true, expanded: new Set() })
  expect(graph.nodes).toHaveLength(0)
})

test('an all-empty chain is omitted and a chain keeps its latest non-empty copy', () => {
  const tasks: MapTask[] = [
    task('g1', day1, { chainId: 'g', text: '' }),
    task('g2', day2, { chainId: 'g', carriedFromId: 'g1', text: ' \t ' }),
    task('a1', day1, { chainId: 'a', text: 'Milk' }),
    task('a2', day2, { chainId: 'a', carriedFromId: 'a1', text: '' }),
    task('a3', day4, { chainId: 'a', carriedFromId: 'a2', text: '  ' }),
  ]
  const visible = visibleMapTasks(tasks)
  expect(visible.map((task) => task.id)).toEqual(['a1'])

  const graph = buildMapGraph(visible, statesOf(visible), { expandAll: false, expanded: new Set() })
  expect(graph.nodes).toHaveLength(1)
  const milk = graph.nodes[0]
  expect(milk?.taskId).toBe('a1')
  expect(milk?.text).toBe('Milk')
  expect(milk?.count).toBe(1)
})

test('links pointing at an omitted task are dropped', () => {
  const tasks: MapTask[] = [
    task('p', day1),
    task('blank', day1, { parentId: 'p', text: '' }),
    task('kept', day2, { carriedFromId: 'blank' }),
  ]
  const visible = visibleMapTasks(tasks)
  const graph = buildMapGraph(visible, statesOf(visible), { expandAll: false, expanded: new Set() })

  expect(graph.nodes.map((node) => node.id)).toEqual(['p', 'kept'])
  expect(graph.links).toHaveLength(0)
})

test('dateColumns are the distinct node dates in ascending order', () => {
  const tasks = [task('b', day4), task('a', day1), task('c', day2), task('d', day1)]
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() })

  expect(dateColumns(graph.nodes)).toEqual([day1, day2, day4])
})

function topic(id: string, name: string): Topic {
  return { id, name, color: 'accent-dot', createdAt: `${day1}T09:00:00.000Z` }
}

function topicsOf(list: readonly Topic[], links: [string, string][], points: [string, MapPoint][] = []): TopicGraphInput {
  return { list, byChain: new Map(links), points: new Map(points) }
}

test('a topic becomes one hub node with an edge to each chain that answers to it', () => {
  const tasks = [...chainTasks(), task('b1', day2), task('c1', day4)]
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() }, topicsOf(
    [topic('t1', 'Groceries')],
    [
      ['a', 't1'],
      ['b1', 't1'],
      ['c1', 't1'],
    ],
  ))

  const hub = graph.nodes.find((node) => node.kind === 'topic')
  expect(hub?.id).toBe('topic-t1')
  expect(hub?.taskId).toBe('')
  expect(hub?.topicId).toBe('t1')
  expect(hub?.state).toBeNull()
  expect(hub?.text).toBe('Groceries')
  expect(hub?.count).toBe(3)
  expect([...(hub?.copies ?? [])].sort()).toEqual(['a', 'b1', 'c1'])
  // The hub spans the days of everything hanging off it.
  expect(hub?.firstDate).toBe(day1)
  expect(hub?.lastDate).toBe(day4)
  expect(
    graph.links
      .filter((link) => link.kind === 'topic')
      .map((link) => `${link.source}->${link.target}`)
      .sort(),
  ).toEqual(['topic-t1->a', 'topic-t1->b1', 'topic-t1->c1'])
  // A hub is not a date, so it never opens a column of its own.
  expect(dateColumns(graph.nodes)).toEqual([day2, day4])
})

test('one collapsed chain draws one topic edge, and an open chain draws it to its latest copy', () => {
  const tasks = chainTasks()
  const input = topicsOf([topic('t1', 'Groceries')], [['a', 't1']])

  const collapsed = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() }, input)
  expect(
    collapsed.links
      .filter((link) => link.kind === 'topic')
      .map((link) => `${link.source}->${link.target}`),
  ).toEqual(['topic-t1->a'])

  const open = buildMapGraph(tasks, statesOf(tasks), { expandAll: true, expanded: new Set() }, input)
  expect(
    open.links
      .filter((link) => link.kind === 'topic')
      .map((link) => `${link.source}->${link.target}`),
  ).toEqual(['topic-t1->a3'])
})

test('a topic edge to a chain that is not drawn is skipped, and a hub keeps its stored point', () => {
  const tasks = [task('milk', day1, { text: '   ' }), task('bread', day2)]
  const visible = visibleMapTasks(tasks)
  const graph = buildMapGraph(visible, statesOf(visible), { expandAll: false, expanded: new Set() }, topicsOf(
    [topic('t1', 'Groceries')],
    [
      ['milk', 't1'],
      ['gone', 't1'],
      ['bread', 't1'],
    ],
    [['t1', { x: -240, y: 80 }]],
  ))

  expect(graph.nodes.map((node) => node.id)).toEqual(['bread', 'topic-t1'])
  expect(
    graph.links
      .filter((link) => link.kind === 'topic')
      .map((link) => `${link.source}->${link.target}`),
  ).toEqual(['topic-t1->bread'])
  expect(graph.nodes.find((node) => node.kind === 'topic')?.saved).toEqual({ x: -240, y: 80 })
})

test('a hub with nothing assigned is still a hub, and its chain keeps its own branch links', () => {
  const tasks = [task('p', day1), task('child', day1, { parentId: 'p' })]
  const graph = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() }, topicsOf(
    [topic('t1', 'Ideas')],
    [],
  ))

  const hub = graph.nodes.find((node) => node.kind === 'topic')
  expect(hub?.count).toBe(0)
  expect(hub?.copies).toEqual([])
  expect(hub?.firstDate).toBe('')
  expect(graph.links.filter((link) => link.kind === 'topic')).toHaveLength(0)
  expect(graph.links.find((link) => link.kind === 'branch')?.id).toBe('branch:p->child')
})

test('without topics the graph is the same set of nodes it always was', () => {
  const tasks = chainTasks()
  const plain = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() })
  const empty = buildMapGraph(tasks, statesOf(tasks), { expandAll: false, expanded: new Set() }, topicsOf([], []))

  expect(plain.nodes.map((node) => node.id)).toEqual(['a'])
  expect(empty.nodes.map((node) => node.id)).toEqual(['a'])
  expect(empty.nodes[0]?.kind).toBe('task')
  expect(empty.nodes[0]?.topicId).toBeNull()
})

