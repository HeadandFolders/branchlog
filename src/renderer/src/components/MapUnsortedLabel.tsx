import { ViewportPortal } from '@xyflow/react'
import { unsortedAnchor } from '@shared/map-layout'
import { useMap } from '../store/map'

// Chains with no topic share one block at the right. The label names the block rather than each row.
export function MapUnsortedLabel() {
  const graph = useMap((state) => state.graph)
  const points = useMap((state) => state.points)
  if (!graph || graph.nodes.length === 0) return null
  const anchor = unsortedAnchor(graph, points)
  if (!anchor) return null
  return (
    <ViewportPortal>
      <div className="map-date-labels" aria-hidden="true">
        <span className="map-date-label map-unsorted-label" style={{ left: anchor.x, top: anchor.y }}>
          {`Unsorted · ${anchor.count}`}
        </span>
      </div>
    </ViewportPortal>
  )
}
