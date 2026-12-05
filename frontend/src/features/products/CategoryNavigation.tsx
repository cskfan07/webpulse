import type { CatalogCategory } from './catalogFilters';

const categoryMarks: Record<string, string> = { Laptops: '▱', Audio: '♫', Displays: '▣', Accessories: '⌨', Smartphones: '▯', Gaming: '✛', Cameras: '◉', 'Smart devices': '◷' };

type CategoryNavigationProps = { categories: CatalogCategory[]; selected: string; onSelect: (category: string) => void };

export function CategoryNavigation({ categories, selected, onSelect }: CategoryNavigationProps) {
  return <section id="categories" className="category-section" aria-labelledby="category-title">
    <div className="section-heading"><div><span className="eyebrow">FIND YOUR FIT</span><h2 id="category-title">Shop by category</h2></div><a className="text-link" href="#catalog" onClick={() => onSelect('')}>View all products ↗</a></div>
    <div className="category-grid">
      {categories.map(category => <button key={category.name} className="category-card" aria-pressed={selected === category.name} onClick={() => onSelect(selected === category.name ? '' : category.name)}>
        <span className="category-mark" aria-hidden="true">{categoryMarks[category.name] ?? '◇'}</span>
        <span><strong>{category.name}</strong><small>{category.count} {category.count === 1 ? 'product' : 'products'}</small></span><span className="category-arrow" aria-hidden="true">↗</span>
      </button>)}
    </div>
    {categories.length === 0 && <p className="muted">Categories appear when the product catalog is available.</p>}
  </section>;
}
