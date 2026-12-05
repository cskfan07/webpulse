import type { CatalogSort } from './catalogFilters';

type CatalogControlsProps = {
  sort: CatalogSort;
  onSort: (value: CatalogSort) => void;
  maxPrice: string;
  onPrice: (value: string) => void;
  inStockOnly: boolean;
  onStock: (value: boolean) => void;
};

export function CatalogControls({ sort, onSort, maxPrice, onPrice, inStockOnly, onStock }: CatalogControlsProps) {
  return <div className="catalog-controls">
    <label className="sort-control">Price <select value={maxPrice} onChange={event => onPrice(event.target.value)}>
      <option value="">All prices</option><option value="5000">Up to ₹5,000</option><option value="15000">Up to ₹15,000</option><option value="60000">Up to ₹60,000</option>
    </select></label>
    <label className="availability-control"><input type="checkbox" checked={inStockOnly} onChange={event => onStock(event.target.checked)} /> In stock only</label>
    <label className="sort-control catalog-sort">Sort by <select value={sort} onChange={event => onSort(event.target.value as CatalogSort)}>
      <option value="featured">Featured</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="name">Name: A–Z</option>
    </select></label>
  </div>;
}
