// Search in every saved thread, opened from the top of the home screen.
export const SEARCH_CSS = String.raw`
#search-btn[hidden] { display: none; }
.search-bar { display: none; flex: 1; align-items: center; gap: 4px; min-width: 0; }
.searching .search-bar { display: flex; }
.searching .nav-title, .searching .nav-actions, .searching .filters { display: none; }
html.kb-open .searching .tabbar { display: none; }
.search-field { position: relative; flex: 1; min-width: 0; }
.search-field svg { position: absolute; top: 50%; left: 11px; width: 17px; height: 17px; margin-top: -8.5px; stroke: var(--text-2); fill: none; stroke-width: 2; stroke-linecap: round; pointer-events: none; }
.search-field input { appearance: none; width: 100%; height: 40px; padding: 0 12px 0 36px; border: 0; border-radius: 12px; outline: none; background: var(--surface-2); color: var(--text); font: 400 16px/1.2 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; }
.search-field input:focus-visible { box-shadow: inset 0 0 0 1px var(--sep-strong); }
.search-field input::placeholder { color: var(--text-2); opacity: 1; }
.search-field input::-webkit-search-cancel-button { display: none; }
.search-cancel { appearance: none; flex: none; height: 40px; margin-right: -8px; padding: 0 8px; border: 0; background: transparent; color: var(--blue); font: 400 16px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; cursor: pointer; }
.row.search-row { align-items: flex-start; min-height: 44px; padding: 11px 16px; }
.search-row .logo-wrap { height: 20px; }
.search-row .logo-wrap img { width: 17px; height: 17px; }
.search-main { flex: 1; min-width: 0; }
.search-title { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere; font-size: 14.5px; font-weight: 500; line-height: 1.38; letter-spacing: -0.01em; color: var(--text); }
.search-snippet { display: -webkit-box; overflow: hidden; margin-top: 2px; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere; font-size: 13px; line-height: 1.4; color: var(--text-2); }
.search-row mark { background: transparent; color: var(--blue); font-weight: 600; }
.search-more { padding: 14px 16px; text-align: center; font-size: 12.5px; color: var(--text-2); }
.search-note { color: var(--text-2); }
`;

export const SEARCH_BAR_HTML = `
    <div class="search-bar" role="search">
      <div class="search-field">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
        <input type="search" id="search-input" placeholder="Search all threads" aria-label="Search all threads" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
      </div>
      <button type="button" class="search-cancel" onclick="closeSearch()">Cancel</button>
    </div>`;

export const SEARCH_BUTTON_HTML = `
      <button class="nav-btn" id="search-btn" onclick="openSearch()" aria-label="Search threads" title="Search threads">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
      </button>`;

export const SEARCH_JS = String.raw`
const appEl = document.querySelector('.app');
const searchInput = document.getElementById('search-input');
let searchTimer = null;
let searchRequest = 0;
let search = null;

const searchQuery = () => (appEl.classList.contains('searching') ? searchInput.value.trim() : '');

window.openSearch = () => {
  revealCloseAction(null);
  appEl.classList.add('searching');
  // iOS only opens the keyboard when focus happens in the tap itself.
  searchInput.focus();
  void fetch('/api/threads/search?q=').catch(() => {});
};

window.closeSearch = () => {
  if (!appEl.classList.contains('searching')) return;
  clearTimeout(searchTimer);
  searchRequest += 1;
  search = null;
  searchInput.value = '';
  searchInput.blur();
  appEl.classList.remove('searching');
  threadsBody.scrollTop = 0;
  renderThreads();
};

async function runSearch() {
  const query = searchQuery();
  const request = ++searchRequest;
  if (!query) {
    search = null;
    renderThreads();
    return;
  }
  let next;
  try {
    const r = await fetch('/api/threads/search?q=' + encodeURIComponent(query));
    if (!r.ok) throw new Error('Search failed.');
    next = await r.json();
  } catch {
    next = { results: [], failed: true };
  }
  if (request !== searchRequest) return;
  if (search?.query !== query) threadsBody.scrollTop = 0;
  search = { ...next, query };
  renderThreads();
  if (next.indexing) searchTimer = setTimeout(runSearch, 1500);
}

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 160);
});
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSearch();
  if (e.key === 'Enter' && !e.isComposing) searchInput.blur();
});
threadsBody.addEventListener('touchmove', () => {
  if (document.activeElement === searchInput) searchInput.blur();
}, { passive: true });

const markedHtml = (parts) => parts.map(([text, hit]) => (hit ? '<mark>' + esc(text) + '</mark>' : esc(text))).join('');

function searchRowHtml(item, index) {
  return '<button type="button" class="row search-row" data-search-idx="' + index + '">' + logoHtml(item.provider, false) +
    '<span class="search-main"><span class="search-title">' + markedHtml(item.titleParts) + '</span>' +
    '<span class="search-snippet">' + (item.snippet.length ? markedHtml(item.snippet) : esc(item.cwd)) + '</span></span>' +
    '<span class="recent-time">' + esc(recentTime(item.updatedAtMs, recentDay(item.updatedAtMs) === 'Today' ? 'Today' : 'Earlier')) + '</span></button>';
}

function searchHtml() {
  const note = (text) => '<div class="empty-msg search-note" role="status">' + esc(text) + '</div>';
  if (!search) return note('Searching…');
  if (search.failed) return note('Could not search. Check the connection to your Mac.');
  const reading = search.indexing ? note('Reading older threads…') : '';
  if (!search.results.length) return reading || note('No threads match “' + search.query + '”.');
  const more = search.total > search.results.length
    ? '<div class="search-more">Top ' + search.results.length + ' of ' + search.total + '. Add a word to narrow it down.</div>' : '';
  return search.results.map(searchRowHtml).join('') + more + reading;
}

threadsBody.addEventListener('click', (e) => {
  const row = e.target.closest('[data-search-idx]');
  const item = row && search?.results[Number(row.dataset.searchIdx)];
  if (!item) return;
  searchInput.blur();
  openThread(threads.find((thread) => thread.id === item.id && thread.provider === item.provider) || item);
});
`;
