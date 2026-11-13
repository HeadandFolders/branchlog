import { useMap } from '../store/map'
import { usePreferences } from '../store/preferences'
import { useView } from '../store/view'

interface MapToolbarProps {
  onFit: () => void
}

export function MapToolbar({ onFit }: MapToolbarProps) {
  const showDaily = useView((state) => state.showDaily)
  const ready = useMap((state) => state.status === 'ready' && (state.graph?.nodes.length ?? 0) > 0)
  const rearrange = useMap((state) => state.rearrange)
  const setMode = useMap((state) => state.setMode)
  const mode = usePreferences((state) => state.mapLayout)
  const expandAll = usePreferences((state) => state.mapExpandChains)
  const setExpandAll = usePreferences((state) => state.setMapExpandChains)
  const organize = useMap((state) => state.organize)
  const organizing = useMap((state) => state.organizing)

  return (
    <div className="map-toolbar" role="toolbar" aria-label="Concept map">
      <button type="button" className="map-tool" onClick={showDaily}>
        Back
      </button>
      <span className="map-tool-sep" aria-hidden="true" />
      <span className="map-tool-segment" role="group" aria-label="Map shape">
        <button
          type="button"
          className="map-tool"
          aria-pressed={mode === 'mind'}
          onClick={() => setMode('mind')}
        >
          Mind map
        </button>
        <button
          type="button"
          className="map-tool"
          aria-pressed={mode === 'timeline'}
          onClick={() => setMode('timeline')}
        >
          Timeline
        </button>
      </span>
      <span className="map-tool-sep" aria-hidden="true" />
      <button type="button" className="map-tool" disabled={!ready} onClick={rearrange}>
        Re-arrange
      </button>
      <button type="button" className="map-tool" disabled={!ready} onClick={onFit}>
        Fit
      </button>
      <span className="map-tool-sep" aria-hidden="true" />
      <button
        type="button"
        role="switch"
        aria-checked={expandAll}
        className="map-tool map-switch"
        onClick={() => setExpandAll(!expandAll)}
      >
        Show carried copies
      </button>
      <span className="map-tool-sep" aria-hidden="true" />
      <button
        type="button"
        className="map-tool map-tool-organize"
        disabled={!ready || organizing}
        onClick={() => void organize()}
      >
        {organizing ? 'Asking…' : 'Organize with AI'}
      </button>
    </div>
  )
}