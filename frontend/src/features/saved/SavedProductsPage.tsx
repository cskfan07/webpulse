import { useSavedProducts } from './SavedProductsProvider';

export function SaveProduct({ productId, signedIn }: { productId: string; signedIn: boolean }) {
  const saved = useSavedProducts();
  const selected = saved.ids.includes(productId);
  const pending = saved.draft?.edits.some(e => e.product_id === productId);
  return <div className="purchase-actions">
    {signedIn ? <button className="secondary-button" aria-pressed={selected} disabled={!saved.canEdit} onClick={() => void saved.change(productId, !selected)}>{selected ? 'Remove from saved' : 'Save product'}{pending ? ' · Pending' : ''}</button> : <a className="text-link" href="#account">Sign in to save products</a>}
    {signedIn && <a className="text-link" href="#saved">View saved products</a>}
    {saved.message && <p role="status">{saved.message}</p>}
  </div>;
}

export function SavedProductsPage({ names }: { names: Record<string, string> }) {
  const saved = useSavedProducts();
  const draft = saved.draft;
  return <section className="shopping-page" id="saved" tabIndex={-1}>
    <a className="text-link" href="#catalog">← Continue shopping</a>
    <div className="shopping-heading"><span className="eyebrow">Your collection</span><h1>Saved products</h1></div>
    {!saved.reachable && <p role="status">Offline or session verification pending · Previously loaded list.</p>}
    {saved.message && <p role="status">{saved.message}</p>}
    {draft && <section className="bag-recovery"><div><span className="eyebrow">LOCAL SAVED CHANGES</span><h2>{saved.stale ? 'Draft expired' : draft.phase === 'conflict' ? 'Review required' : 'Awaiting synchronization'}</h2><p>Changes are stored on this device, not confirmed on the server. Reopen online with the same account to sync.</p></div>
      <ul>{draft.edits.map(edit => <li key={edit.product_id}>{names[edit.product_id] ?? saved.base?.names[edit.product_id] ?? edit.product_id}: {edit.saved ? 'Save' : 'Remove'}</li>)}</ul>
      {!saved.enabled && <p>Enable optimization to resume synchronization.</p>}
      <div className="bag-recovery-actions"><button className="secondary-button" disabled={!saved.enabled || !saved.reachable || !saved.base || saved.busy || Boolean(saved.stale) || draft.phase === 'conflict'} onClick={() => void saved.replay(true)}>Retry sync</button><button className="text-link" disabled={saved.busy} onClick={() => { if (window.confirm('Discard pending edits? Server changes already committed cannot be undone.')) void saved.discard(); }}>Discard draft</button></div>
    </section>}
    {!saved.base ? <p>Connect and verify your account to load saved products.</p> : !saved.ids.length ? <p>No saved products yet.</p> : saved.ids.map(id => <article key={id} className="order-history"><div className="order-heading"><a href={`#product/${encodeURIComponent(id)}`}>{names[id] ?? saved.base?.names[id] ?? id}</a><button className="text-link" disabled={!saved.canEdit} onClick={() => void saved.change(id, false)}>Remove</button></div></article>)}
  </section>;
}
