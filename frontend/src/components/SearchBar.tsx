import type { FormEvent } from 'react';

export function SearchBar({ query, onSearch }: { query: string; onSearch: (value: string) => void }) {
  function showResults(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    document.getElementById('catalog')?.scrollIntoView({ block: 'start' });
  }

  return <form className="search-bar" role="search" onSubmit={showResults}>
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
    <input type="search" maxLength={100} aria-label="Search products" placeholder="Search laptops, audio, accessories…" value={query} onChange={event => onSearch(event.target.value)} />
    <button type="submit">Search</button>
  </form>;
}
