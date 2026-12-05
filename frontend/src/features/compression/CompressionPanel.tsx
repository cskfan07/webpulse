import { useSyncExternalStore } from 'react';
import { publicCompression } from './publicCompression';
const bytes = (value: number) => `${value.toLocaleString()} B`;
export function CompressionPanel() {
  const status = useSyncExternalStore(publicCompression.subscribe, publicCompression.getSnapshot);
  const last = status.last;
  return <section className="prefetch-status" aria-label="Adaptive public payload compression">
    <h3>Payload compression</h3>
    <p>{status.reason}</p>
    <dl>
      <div><dt>Proposed / effective</dt><dd>{status.proposed} / {status.effective}</dd></div>
      <div><dt>Gzip requested / received</dt><dd>{status.requested} / {status.gzipResponses}</dd></div>
      <div><dt>Measured / unknown responses</dt><dd>{status.measured} / {status.unknown}</dd></div>
      <div><dt>Last raw / encoded</dt><dd>{last ? `${bytes(last.rawBytes)} / ${bytes(last.encodedBytes)}` : '—'}</dd></div>
      <div><dt>Total raw / encoded</dt><dd>{bytes(status.rawBytes)} / {bytes(status.encodedBytes)}</dd></div>
      <div><dt>Payload bytes saved</dt><dd>{bytes(status.savedBytes)}{status.rawBytes > 0 ? ` (${(100 * status.savedBytes / status.rawBytes).toFixed(1)}%)` : ''}</dd></div>
      <div><dt>Server gzip time</dt><dd>{status.compressionMs.toFixed(3)} ms</dd></div>
    </dl>
    <p>Origin body sizes for completed public reads only; not total network traffic or end-to-end speed savings.</p>
  </section>;
}
