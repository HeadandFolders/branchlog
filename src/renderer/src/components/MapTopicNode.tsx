import { memo, type CSSProperties } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { topicColorToken } from '@shared/map-topics'
import { isProposedHub } from '@shared/map-proposals'
import { textDirection } from '../lib/direction'
import { useMap } from '../store/map'

export const MapTopicNode = memo(function MapTopicNode({ id }: NodeProps) {
  const node = useMap((state) => state.nodesById.get(id))
  const topic = useMap((state) => {
    const topicId = node?.topicId
    return topicId ? state.topics.find((item) => item.id === topicId) : undefined
  })
  if (!node || node.kind !== 'topic') return null
  // A hub with no row behind it is one the AI offered: the same shape, the AI's own color, and
  // nothing to edit. Saying yes is the panel's job, never a click on the pill.
  const ghost = isProposedHub(node)
  if (!ghost && !topic) return null

  const chains = node.copies.length
  const style = {
    '--map-topic-color': ghost ? 'var(--edge-ai)' : topicColorToken(topic?.color ?? 'accent-dot'),
  } as CSSProperties
  return (
    <div
      className="map-node map-node-topic"
      data-ghost={ghost ? '1' : undefined}
      style={style}
      title={ghost ? `Suggested topic: ${node.text}` : (topic?.name ?? node.text)}
    >
      <span className="map-topic-line">
        <span className="map-topic-dot" aria-hidden="true" />
        <span className="map-node-text" dir={textDirection(node.text)}>
          {node.text}
        </span>
      </span>
      <span className="map-node-meta">
        {ghost ? <span className="map-topic-offer">on offer</span> : null}
        <span className="map-node-date">{chains === 1 ? '1 chain' : `${chains} chains`}</span>
      </span>
      <Handle type="target" position={Position.Left} isConnectable={false} className="map-handle" />
      <Handle type="source" position={Position.Right} isConnectable={false} className="map-handle" />
    </div>
  )
})
