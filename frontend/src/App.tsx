import { Header } from './components/Header';
import { ProductCatalog } from './features/products/ProductCatalog';
import { EnginePanel } from './features/engine/EnginePanel';
import { useWebPulse } from './features/engine/useWebPulse';
export default function App() {
  const { snapshot, setOptimization } = useWebPulse();
  return <><Header enabled={snapshot.optimizationEnabled} onChange={setOptimization}/><main id="top" className="container">
    <section className="hero"><div><span className="eyebrow">TECH THAT KEEPS UP</span><h1>Good technology.<br/>Better connections.</h1><p>A storefront powered by an independent network intelligence engine. Browse the collection and observe live optimization decisions.</p><a className="primary-button" href="#catalog">Explore collection</a></div><div className="hero-visual" aria-hidden="true"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="pulse-symbol">∿</div><span>INTELLIGENCE / ALWAYS ON</span></div></section>
    <div id="engine"><EnginePanel snapshot={snapshot}/></div><ProductCatalog quality={snapshot.effectiveStrategy.imageQuality}/>
  </main><footer>PulseStore · WebPulse development preview · Demo catalog</footer></>;
}
