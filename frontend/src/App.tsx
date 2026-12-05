import { SavedProductsProvider } from './features/saved/SavedProductsProvider';
import { SavedProductsPage } from './features/saved/SavedProductsPage';
import { CartRecoveryProvider } from './features/recovery/CartRecoveryProvider';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { Hero } from './features/storefront/Hero';
import { StoreBenefits } from './features/storefront/StoreBenefits';
import { CategoryNavigation } from './features/products/CategoryNavigation';
import { ProductCatalog } from './features/products/ProductCatalog';
import { ProductDetailsPage } from './features/products/ProductDetailsPage';
import { useProducts } from './features/products/useProducts';
import { useProductDetails } from './features/products/useProductDetails';
import { EngineDrawer } from './features/engine/EngineDrawer';
import { useWebPulse } from './features/engine/useWebPulse';
import { useCatalogComputation } from './features/computation/useCatalogComputation';
import { getCategories, type CatalogSort } from './features/products/catalogFilters';
import { AccountPage } from './features/account/AccountPage';
import { useAccount } from './features/account/useAccount';
import { CartPage } from './features/shopping/CartPage';
import { OrdersPage } from './features/shopping/OrdersPage';
import { useHashRoute } from './routes/useHashRoute';

export default function App() {
  const { snapshot, setOptimization } = useWebPulse();
  const account = useAccount(snapshot.latestSample?.reachable);
  const [monitorOpen, setMonitorOpen] = useState(false);
  const monitorToggleRef = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<CatalogSort>('featured');
  const [maxPrice, setMaxPrice] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const { hash, productId } = useHashRoute();
  // A private account subtree remount must not re-arm an automatic public preview.
  const previewVisit = useMemo(()=>({consumed:false}),[productId]);
  // Public detail requests must not restart when the private account subtree resets.
  const detail = useProductDetails(productId);
  const accountOpen = hash === '#account';
  const shoppingOpen = hash === '#cart' || hash === '#orders' || hash === '#saved';
  const storefrontHidden = Boolean(productId) || accountOpen || shoppingOpen;
  const catalog = useProducts(!storefrontHidden, snapshot);
  const categories = getCategories(catalog.products);
  const computation = useCatalogComputation(snapshot, catalog.products, catalog.loadedAt, !storefrontHidden, {
    query, category, sort, maxPrice: maxPrice ? Number(maxPrice) : undefined, inStockOnly,
  });
  const quality = snapshot.effectiveStrategy.imageQuality;

  useEffect(() => {
    // Route updates must happen after the destination is visible.
    if (hash === '#engine') {
      setMonitorOpen(true);
      return;
    }
    if (productId) {
      document.getElementById('product-details')?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else {
      const target = document.getElementById(hash.slice(1));
      target?.scrollIntoView({ block: 'start' });
    }
  }, [hash, productId]);

  function openMonitor() {
    setMonitorOpen(true);
    monitorToggleRef.current?.focus({ preventScroll: true });
  }

  function selectCategory(value: string) { setCategory(value); setQuery(''); }
  function search(value: string) {
    setQuery(value); setCategory('');
    if (storefrontHidden) window.location.hash = 'catalog';
  }

  return <CartRecoveryProvider key={account.customer?.id ?? 'guest'} customerId={account.customer?.id ?? null} verified={account.verified} snapshot={snapshot}>
    <SavedProductsProvider customerId={account.customer?.id ?? null} verified={account.verified} snapshot={snapshot}>
    <a className="skip-link" href={shoppingOpen ? hash : accountOpen ? '#account' : productId ? '#product-details' : '#catalog'} onClick={event => {
      if (storefrontHidden) { event.preventDefault(); document.getElementById(shoppingOpen ? hash.slice(1) : accountOpen ? 'account' : 'product-details')?.focus(); }
    }}>Skip to content</a>
    <Header snapshot={snapshot} onChange={setOptimization} query={query} onSearch={search} signedIn={Boolean(account.customer)} onOpenMonitor={openMonitor} monitorOpen={monitorOpen} />
    <main id="top" className="container">
      <PrivatePages key={account.customer?.id ?? "guest"} account={account} hash={hash} enabled={snapshot.optimizationEnabled} automatic={snapshot.latestSample?.reachable === true && snapshot.prediction.state === "healthy" && !snapshot.forecast.preventiveActionRecommended} />
      {productId && <ProductDetailsPage key={`${productId}:${account.customer?.id ?? 'guest'}`} detail={detail} snapshot={snapshot} quality={quality} signedIn={Boolean(account.customer)} allowAutoplay={!monitorOpen} previewVisit={previewVisit} />}
      {shoppingOpen && (account.customer ? (hash === '#cart' ? <CartPage key={account.customer.id} /> : hash === '#saved' ? <SavedProductsPage names={Object.fromEntries(catalog.products.map(p => [p.id, p.name]))} /> : null) : account.loading ? <p role="status">Checking your account…</p> : <section id={hash.slice(1)} className="shopping-page" tabIndex={-1}><h1>Sign in to continue</h1><p>Reconnect to verify your account and recover pending changes.</p><a className="shopping-primary" href="#account">My account</a></section>)}
      <div hidden={storefrontHidden}>
        <Hero onOpenMonitor={openMonitor} />
        <CategoryNavigation categories={categories} selected={category} onSelect={selectCategory} />
        <ProductCatalog {...catalog} visible={!storefrontHidden} quality={quality} query={query} category={category} sort={sort} onSort={setSort} maxPrice={maxPrice} onPrice={setMaxPrice} inStockOnly={inStockOnly} onStock={setInStockOnly}
          computation={computation} onClear={() => { selectCategory(''); setSort('featured'); setMaxPrice(''); setInStockOnly(false); }} />
        <StoreBenefits onOpenMonitor={openMonitor} />
      </div>
    </main>
    <Footer onOpenMonitor={openMonitor} />
    <EngineDrawer computationStatus={computation.status} syncStatus={catalog.syncStatus} snapshot={snapshot} open={monitorOpen} onOpenChange={setMonitorOpen} onOptimizationChange={setOptimization} toggleRef={monitorToggleRef} />
    </SavedProductsProvider>
  </CartRecoveryProvider>;
}

// Keep only visited private pages mounted for this verified-account lifetime.
// A new account key, logout or offline retention expiry destroys the snapshots.
function PrivatePages({ account, hash, enabled, automatic }: { account: ReturnType<typeof useAccount>; hash: string; enabled: boolean; automatic: boolean }) {
  const [visitedAccount, visitAccount] = useState(hash === '#account');
  const [visitedOrders, visitOrders] = useState(hash === '#orders');
  useEffect(() => { if (hash === '#account') visitAccount(true); if (hash === '#orders') visitOrders(true); }, [hash]);
  return <>
    {(hash === '#account' || account.customer && visitedAccount) && <div hidden={hash !== '#account'}><AccountPage account={account} enabled={enabled} automatic={automatic} visible={hash === '#account'} /></div>}
    {account.customer && (hash === '#orders' || visitedOrders) && <div hidden={hash !== '#orders'}><OrdersPage customerId={account.customer.id} verified={account.verified} visible={hash === '#orders'} /></div>}
  </>;
}
