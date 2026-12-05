import type { CatalogComputationStatus } from './useCatalogComputation';

export function ComputationPanel({ status }: { status: CatalogComputationStatus }) {
  const { policy, last } = status;
  return <section className="prefetch-status" aria-label="Adaptive computation placement">
    <h3>Computation placement</h3><p>{policy.reason}</p>
    <dl>
      <div><dt>Proposed / effective</dt><dd>{policy.proposed} / {policy.effective}</dd></div>
      <div><dt>Local catalog eligible</dt><dd>{policy.localEligible ? 'Yes' : 'No'}</dd></div>
      <div><dt>Estimated local cost</dt><dd>{policy.estimatedLocalMs === null ? '—' : `~${policy.estimatedLocalMs.toFixed(2)} ms`}</dd></div>
      <div><dt>Observed endpoint response</dt><dd>{policy.observedEndpointMs === null ? '—' : `${policy.observedEndpointMs} ms`}</dd></div>
      <div><dt>Browser / server completed</dt><dd>{status.browserCompleted} / {status.serverCompleted}</dd></div>
      <div><dt>Failed / pending</dt><dd>{status.failed} / {status.pending ? 'Yes' : 'No'}</dd></div>
      <div><dt>Last actual execution</dt><dd>{last ? `${last.location} · ${last.durationMs.toFixed(2)} ms · ${last.count} results` : '—'}</dd></div>
    </dl>
    <p>Local cost is a heuristic; measured server duration includes request scheduling and transfer. Checkout is always server-validated.</p>
  </section>;
}
