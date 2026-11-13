import { useMap } from '../store/map'
import { textDirection } from '../lib/direction'

// The list is the decision surface: every row names one chain, the topic offered for it, and the two
// ways out. Nothing here writes until a button is pressed.
function useChainLabel(chainId: string): string {
  const graph = useMap((state) => state.graph)
  const chains = useMap((state) => state.chains)
  const nodesById = useMap((state) => state.nodesById)
  const latestId = chains.get(chainId)?.latestId
  const nodeId = latestId ? graph?.nodeIdByTaskId.get(latestId) : undefined
  return nodeId ? (nodesById.get(nodeId)?.text ?? '') : ''
}

function ProposalRow({ chainId, topicName, isNew }: { chainId: string; topicName: string; isNew: boolean }) {
  const label = useChainLabel(chainId)
  const accept = useMap((state) => state.acceptProposal)
  const dismiss = useMap((state) => state.dismissProposal)
  return (
    <li className="map-proposal">
      <span className="map-proposal-row">
        <span className="map-proposal-text" dir={textDirection(label)}>
          {label}
        </span>
        <span className="map-proposal-arrow" aria-hidden="true">
          &rarr;
        </span>
        <span className="map-proposal-topic" dir={textDirection(topicName)}>
          {topicName}
          {isNew ? <span className="map-proposal-new">new</span> : null}
        </span>
      </span>
      <span className="map-proposal-actions">
        <button type="button" className="map-proposal-accept" onClick={() => void accept(chainId)}>
          Accept
        </button>
        <button type="button" className="map-proposal-dismiss" onClick={() => void dismiss(chainId)}>
          Dismiss
        </button>
      </span>
    </li>
  )
}

export default function MapProposals() {
  const organizing = useMap((state) => state.organizing)
  const proposals = useMap((state) => state.proposals)
  const note = useMap((state) => state.organizeNote)
  const acceptAll = useMap((state) => state.acceptAllProposals)
  const close = useMap((state) => state.closeProposals)

  if (!organizing && note === null && proposals.length === 0) return null
  const count = proposals.length

  return (
    <section className="map-proposals" role="region" aria-label="Topic suggestions">
      <header className="map-proposals-head">
        <span className="map-proposals-title">Topic suggestions</span>
        {count > 0 ? (
          <span className="map-proposals-count">{count === 1 ? '1 chain' : `${count} chains`}</span>
        ) : null}
        <button type="button" className="map-proposals-close" onClick={close}>
          Close
        </button>
      </header>
      {organizing ? (
        <p className="map-proposals-status" role="status">
          Reading the notebook&hellip;
        </p>
      ) : null}
      {note !== null ? (
        <p className="map-proposals-note" role="status">
          {note}
        </p>
      ) : null}
      {count > 0 ? (
        <>
          <p className="map-proposals-hint">Nothing is filed until you accept.</p>
          <ul className="map-proposal-list">
            {proposals.map((proposal) => (
              <ProposalRow
                key={proposal.chainId}
                chainId={proposal.chainId}
                topicName={proposal.topicName}
                isNew={proposal.topicId === null}
              />
            ))}
          </ul>
          {count > 1 ? (
            <button type="button" className="map-proposals-all" onClick={() => void acceptAll()}>
              Accept all
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
