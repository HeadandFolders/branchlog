import { useState } from 'react'
import { MODEL_CONTEXT_TOKENS_RANGE } from '@shared/ai-settings'
import {
  PARALLEL_RANGE,
  effectiveContextTokens,
  formatGib,
  formatTokenCount,
  pickLmModel,
  type LmLoadRequest,
} from '@shared/lm-host'
import { useAiSettings } from '../store/ai-settings'
import { useLmLoad } from '../store/lm-load'

function tokenLine(label: string, value: number | null): string {
  return `${label}: ${value === null ? 'unknown' : formatTokenCount(value)}`
}

// A blank field means the number the host already reports; anything typed is held to what the CLI takes.
function draftNumber(raw: string, fallback: number | null, range: { min: number; max: number }): number | null {
  if (raw.trim() === '') return fallback
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed)) return null
  return Math.min(range.max, Math.max(range.min, parsed))
}

export function ModelContextSection() {
  const settings = useAiSettings((state) => state.settings)
  const host = useAiSettings((state) => state.host)
  const loading = useAiSettings((state) => state.hostLoading)
  const update = useAiSettings((state) => state.update)
  const refreshHost = useAiSettings((state) => state.refreshHost)
  const instances = useAiSettings((state) => state.instances)
  const instancesMessage = useAiSettings((state) => state.instancesMessage)

  const estimate = useLmLoad((state) => state.estimate)
  const estimating = useLmLoad((state) => state.estimating)
  const applying = useLmLoad((state) => state.applying)
  const applied = useLmLoad((state) => state.applied)
  const requestEstimate = useLmLoad((state) => state.requestEstimate)
  const clearEstimate = useLmLoad((state) => state.clearEstimate)
  const reload = useLmLoad((state) => state.apply)

  const [contextDraft, setContextDraft] = useState('')
  const [parallelDraft, setParallelDraft] = useState('')
  const [confirming, setConfirming] = useState(false)

  const model = host ? pickLmModel(host.models, settings.model) : null
  const detected = model?.loadedContextTokens ?? null
  const ceiling = model?.maxContextTokens ?? null
  const effective = effectiveContextTokens({
    mode: settings.contextMode,
    setting: settings.modelContextTokens,
    detected,
  })
  const overreached = settings.contextMode === 'manual' && detected !== null && settings.modelContextTokens > detected
  const source =
    detected === null
      ? 'the number in this panel'
      : settings.contextMode === 'manual'
        ? 'your number'
        : 'what LM Studio says'

  // The command line names the model the way the server does, and it is the only place concurrency shows.
  const instance = model ? (instances.find((entry) => entry.modelKey === model.id) ?? null) : null
  const headroom = detected === null || ceiling === null ? null : ceiling - detected
  const proposedContext = draftNumber(contextDraft, detected, MODEL_CONTEXT_TOKENS_RANGE)
  const proposedParallel = draftNumber(parallelDraft, instance?.parallel ?? null, PARALLEL_RANGE)
  const request: LmLoadRequest | null =
    model !== null && proposedContext !== null && proposedParallel !== null
      ? { modelKey: model.id, contextTokens: proposedContext, parallel: proposedParallel }
      : null
  const status = applying ? 'Reloading the model…' : applied

  const commitOwn = (raw: string): void => {
    const parsed = Number.parseInt(raw, 10)
    if (!Number.isFinite(parsed)) return
    const value = Math.min(MODEL_CONTEXT_TOKENS_RANGE.max, Math.max(MODEL_CONTEXT_TOKENS_RANGE.min, parsed))
    if (value !== settings.modelContextTokens) update({ modelContextTokens: value })
  }

  const editDraft = (setter: (raw: string) => void) => (raw: string): void => {
    setter(raw)
    setConfirming(false)
    clearEstimate()
  }

  return (
    <div className="ai-host" data-ai-host="true">
      <h3 className="ai-host-title">Model context</h3>
      {loading && !host ? <p className="ai-settings-note">Asking LM Studio what it loaded…</p> : null}
      {host && !host.ok ? (
        <p className="ai-settings-note" role="status" data-ai-host-error="true">
          {host.message}
        </p>
      ) : null}
      <p className="ai-host-line" data-lm-model={model?.id ?? ''}>
        {model ? model.id : 'No model reported'}
      </p>
      <p className="ai-host-line" data-lm-ceiling={String(ceiling ?? '')} data-lm-headroom={String(headroom ?? '')}>
        {tokenLine('Loaded context', detected)} · {tokenLine('Model maximum', ceiling)}
        {headroom === null || headroom <= 0 ? '' : ` · ${formatTokenCount(headroom)} of room left`}
      </p>
      <p className="ai-host-line" data-lm-effective={String(effective)} data-lm-source={settings.contextMode}>
        Every request budgets against {formatTokenCount(effective)} tokens — {source}.
      </p>
      {overreached ? (
        <p className="ai-settings-note" role="note" data-lm-overreached="true">
          The server holds {formatTokenCount(detected ?? 0)}. Budgeting more does not buy more: the request gets
          truncated, so {formatTokenCount(effective)} is what is used.
        </p>
      ) : null}
      <p className="ai-host-line" data-ram-total={String(host?.totalMemoryBytes ?? 0)} data-ram-free={String(host?.freeMemoryBytes ?? 0)}>
        This machine: {formatGib(host?.totalMemoryBytes ?? 0)} of memory, {formatGib(host?.freeMemoryBytes ?? 0)} free
        right now.
      </p>
      <p className="ai-host-line" {...(instance ? { 'data-lm-parallel': String(instance.parallel ?? '') } : {})}>
        {instance?.parallel
          ? `Answering ${instance.parallel} ${instance.parallel === 1 ? 'prediction' : 'predictions'} at once.`
          : `Predictions at once: unknown.${instancesMessage === '' ? '' : ` ${instancesMessage}`}`}
      </p>
      <div className="ai-host-mode" role="radiogroup" aria-label="Context budget source">
        <label>
          <input
            type="radio"
            name="ai-context-mode"
            checked={settings.contextMode === 'auto'}
            onChange={() => update({ contextMode: 'auto' })}
          />
          Follow LM Studio
        </label>
        <label>
          <input
            type="radio"
            name="ai-context-mode"
            checked={settings.contextMode === 'manual'}
            onChange={() => update({ contextMode: 'manual' })}
          />
          Use my own number
        </label>
        {settings.contextMode === 'manual' ? (
          // A label names only the first control inside it, so this field needs its own.
          <label className="ai-host-own">
            Tokens to budget
            <input
              className="ai-host-tokens"
              type="number"
              min={MODEL_CONTEXT_TOKENS_RANGE.min}
              max={MODEL_CONTEXT_TOKENS_RANGE.max}
              step={512}
              value={settings.modelContextTokens}
              onChange={(event) => commitOwn(event.target.value)}
            />
          </label>
        ) : null}
      </div>
      <button type="button" className="ai-host-refresh" disabled={loading} onClick={() => void refreshHost(true)}>
        {loading ? 'Reading…' : 'Read LM Studio again'}
      </button>
      <p className="ai-settings-note">
        Budgeting fewer tokens than the model holds is instant and changes nothing on the server. Holding more needs
        the reload below.
      </p>

      {model ? (
        <div className="ai-host-load">
          <h4 className="ai-host-load-title">Reload this model with</h4>
          <div className="ai-host-load-fields">
            <label>
              Context tokens
              <input
                className="ai-host-tokens"
                type="number"
                min={MODEL_CONTEXT_TOKENS_RANGE.min}
                max={ceiling ?? MODEL_CONTEXT_TOKENS_RANGE.max}
                step={1024}
                value={contextDraft}
                disabled={applying}
                onChange={(event) => editDraft(setContextDraft)(event.target.value)}
              />
            </label>
            <label>
              Predictions at once
              <input
                className="ai-host-tokens"
                type="number"
                min={PARALLEL_RANGE.min}
                max={PARALLEL_RANGE.max}
                step={1}
                value={parallelDraft}
                disabled={applying}
                onChange={(event) => editDraft(setParallelDraft)(event.target.value)}
              />
            </label>
          </div>
          <p className="ai-settings-note">
            Leave a field empty to keep the number above it. Memory is spent on the whole context even when a
            sentence uses less, and this machine has {formatGib(host?.totalMemoryBytes ?? 0)}.
          </p>
          <button
            type="button"
            className="ai-host-estimate"
            disabled={request === null || loading || estimating || applying}
            onClick={() => {
              if (request) void requestEstimate(request)
            }}
          >
            {estimating ? 'Estimating…' : 'Estimate the memory it needs'}
          </button>
          {estimate && !estimate.ok ? (
            <p className="ai-settings-note" role="note" data-lm-load-error="true">
              {estimate.message}
            </p>
          ) : null}
          {estimate?.ok ? (
            <p className="ai-host-line" data-lm-estimate={String(estimate.estimatedBytes ?? 0)}>
              {formatGib(estimate.estimatedBytes ?? 0)} of memory at {formatTokenCount(estimate.contextTokens ?? 0)}{' '}
              tokens. {estimate.verdict}
            </p>
          ) : null}
          {estimate?.ok && request ? (
            confirming ? (
              <div className="ai-host-confirm">
                <p className="ai-settings-note" role="note" data-lm-confirm="true">
                  Reload with {formatTokenCount(request.contextTokens)} tokens and{' '}
                  {formatTokenCount(request.parallel)} at once? That takes about half a minute and stops any answer in
                  progress.
                </p>
                <button
                  type="button"
                  className="ai-host-apply"
                  onClick={() => {
                    setConfirming(false)
                    if (request) void reload(request)
                  }}
                >
                  Confirm reload
                </button>
                <button type="button" className="ai-host-cancel" onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="ai-host-apply" onClick={() => setConfirming(true)}>
                Apply
              </button>
            )
          ) : null}
          {status ? (
            <p className="ai-settings-note" role="status" data-lm-applied="true">
              {status}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
