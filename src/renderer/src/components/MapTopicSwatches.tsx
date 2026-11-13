import type { CSSProperties } from 'react'
import { TOPIC_COLOR_LABELS, topicColorToken } from '@shared/map-topics'
import type { TopicColor } from '@shared/types'

interface MapTopicSwatchesProps {
  color: TopicColor
  setColor: (color: TopicColor) => void
}

export function MapTopicSwatches({ color, setColor }: MapTopicSwatchesProps) {
  return (
    <div className="map-topic-swatches" role="group" aria-label="Topic color">
      {TOPIC_COLOR_LABELS.map((option) => (
        <button
          key={option.id}
          type="button"
          className="map-topic-swatch"
          aria-pressed={option.id === color}
          aria-label={option.label}
          title={option.label}
          style={{ '--map-topic-color': topicColorToken(option.id) } as CSSProperties}
          onClick={() => setColor(option.id)}
        />
      ))}
    </div>
  )
}
