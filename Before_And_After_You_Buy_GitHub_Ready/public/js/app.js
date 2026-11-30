'use strict';
/**
 * Before You Buy — DESN31927, Project 1 (V4)
 * Data: CheapShark public REST API https://apidocs.cheapshark.com/
 * Created with ChatGPT assistance. The student should review and test all work.
 * Prices are never invented. Missing data remains missing.
 */
const API_BASE = 'https://www.cheapshark.com/api/1.0';
const STATIC_BASE = 'https://www.cheapshark.com';
const CACHE_MS = 90_000;
const TIMEOUT_MS = 25_000;
const memoryCache = new Map();
const $ = (selector) => document.querySelector(selector);
const dom = {
  tabDeals: $('#tab-deals'), tabGames: $('#tab-games'),
  panelDeals: $('#panel-deals'), panelGames: $('#panel-games'),
  dealsForm: $('#deals-form'), searchForm: $('#search-form'),
  budget: $('#budget'), sort: $('#sort'), onSale: $('#on-sale'), query: $('#game-query'),
  results: $('#results'), resultsTitle: $('#results-title'), context: $('#result-context'),
  meta: $('#results-meta'), pagination: $('#pagination'), pageLabel: $('#page-label'),
  prev: $('#prev-page'), next: $('#next-page'), storeRibbon: $('#store-ribbon'),
  dialog: $('#detail-dialog'), detailBody: $('#detail-body'), dialogClose: $('#dialog-close')
};
const state = {
  mode: 'deals', page: 0, pageSize: 48, stores: new Map(), deals: [],
  games: [], lastSearch: '', activeRequest: 0, activeDetailRequest: 0, previousFocus: null
};

// Output safety: all API-controlled strings are escaped before entering HTML.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
}
function safeImage(value) {
  try { const u = new URL(String(value)); return u.protocol === 'https:' ? u.href : ''; }
  catch { return ''; }
}
function validNumber(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function money(value) {
  const n = validNumber(value);
  return n === null ? 'Price unavailable' : new Intl.NumberFormat('en-US', {style:'currency',currency:'USD'}).format(n);
}
function percentOff(current, retail) {
  const a = validNumber(current), b = validNumber(retail);
  return a === null || b === null || b <= 0 || a >= b ? 0 : Math.max(0,Math.min(100,Math.round((1-a/b)*100)));
}
function currentTime() { return new Intl.DateTimeFormat('en-US', {hour:'numeric', minute:'2-digit'}).format(new Date()); }
function dateFromUnix(seconds) {
  const number = Number(seconds);
  if (!Number.isFinite(number) || number <= 0) return 'Date unavailable';
  const date = new Date(number*1000);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric'}).format(date) : 'Date unavailable';
}
function safeGameId(value) { return /^\d+$/.test(String(value)) ? String(value) : null; }
function dealRedirect(dealId) {
  // CheapShark returns URL-encoded deal IDs; do not double-encode them.
  const id = String(dealId ?? '');
  return /^[A-Za-z0-9%+/_=-]+$/.test(id) ? `${STATIC_BASE}/redirect?dealID=${id}` : null;
}
function storeName(id) { return state.stores.get(String(id))?.storeName || `Store ${String(id ?? '?')}`; }
function storeLogo(id) {
  const rel = String(state.stores.get(String(id))?.images?.icon || '');
  // Only accept static image paths returned by the /stores endpoint.
  return /^\/img\/stores\/[A-Za-z0-9/_-]+\.png$/.test(rel) ? `${STATIC_BASE}${rel}` : '';
}
function storeBadge(id, compact=false) {
  const name = storeName(id), logo = storeLogo(id);
  return `<span class="store-badge${compact?' compact':''}" title="${escapeHtml(name)}" aria-label="${escapeHtml(name)}"><span class="store-mark"><span class="store-initial" aria-hidden="true">${escapeHtml(name.slice(0,1).toUpperCase())}</span>${logo ? `<img src="${escapeHtml(logo)}" alt="" loading="lazy" onerror="this.style.display='none'">` : ''}</span><span class="store-badge-name">${escapeHtml(name)}</span></span>`;
}

async function fetchJson(url) {
  const cached = memoryCache.get(url);
  if (cached && Date.now()-cached.at < CACHE_MS) return cached.data;
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {headers:{Accept:'application/json'},signal:controller.signal});
    if (!response.ok) throw new Error(response.status===429 ? 'The API is limiting requests. Please wait a little before retrying.' : `The API returned HTTP ${response.status}. Please try again.`);
    const data = await response.json();
    memoryCache.set(url, {at:Date.now(),data});
    return data;
  } catch(error) {
    if (error?.name==='AbortError') throw new Error('This request took too long. Please try again.');
    if (error instanceof TypeError) throw new Error('We could not connect to CheapShark. Check your connection and try again.');
    throw error;
  } finally { clearTimeout(timer); }
}

function updateStoreRibbon() {
  const active = [...state.stores.values()].filter(store=>String(store.isActive)==='1');
  const prefer = ['Steam','GOG','Epic Games Store','Fanatical','GreenManGaming','GamersGate'];
  const ranked = active.sort((a,b)=>{
    const ia=prefer.indexOf(a.storeName), ib=prefer.indexOf(b.storeName);
    return (ia<0?100:ia)-(ib<0?100:ib);
  }).slice(0,5);
  if (!ranked.length) {
    dom.storeRibbon.innerHTML='<span class="store-ribbon-loading">Store names will appear when the API responds.</span>';
    return;
  }
  dom.storeRibbon.innerHTML=ranked.map(store=>storeBadge(store.storeID)).join('') +
    (active.length>ranked.length ? `<span class="more-stores" title="Additional stores may appear in game results">+${active.length-ranked.length} more</span>`:'');
}
async function loadStores() {
  try {
    const data = await fetchJson(`${API_BASE}/stores`);
    if (Array.isArray(data)) state.stores = new Map(data.map(row=>[String(row.storeID),row]));
    updateStoreRibbon();
  } catch(error) {
    console.warn('Store list unavailable:',error.message);
    dom.storeRibbon.innerHTML='<span class="store-ribbon-loading">Store names temporarily unavailable</span>';
  }
}

function announce(message){dom.meta.textContent=message;}
function setLoading(title) {
  dom.results.setAttribute('aria-busy','true');dom.pagination.hidden=true;
  dom.results.innerHTML=`<div class="loading-state" role="status"><span class="loader" aria-hidden="true"></span><strong>${escapeHtml(title)}</strong><span>Retrieving live data from CheapShark.</span></div>`;
  announce('Loading…');
}
function setEmpty(message) {
  dom.results.setAttribute('aria-busy','false');
  dom.results.innerHTML=`<div class="empty-state"><strong>No results this time.</strong><p>${escapeHtml(message)}</p></div>`;
}
function setError(error,retry) {
  dom.results.setAttribute('aria-busy','false');dom.pagination.hidden=true;
  dom.results.innerHTML=`<div class="error-state" role="alert"><strong>We couldn't load the results.</strong><p>${escapeHtml(error?.message||'Please try again soon.')}</p><button type="button" class="button button-outline" id="results-retry">Try again</button></div>`;
  announce('Unable to load results');
  $('#results-retry')?.addEventListener('click',retry,{once:true});
}
function imageHtml(url,alt) {
  const src=safeImage(url);
  if (!src) return '<span class="image-fallback" aria-hidden="true">◈</span>';
  return `<span class="image-fallback" aria-hidden="true">◈</span><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'">`;
}

// Offers can repeat a game across stores. Group the offers on this page by gameID.
// Each visible price is the cheapest among *these returned offers*, not a claim about every store.
function groupDeals(raw) {
  const groups=new Map();
  raw.forEach(item=>{
    const gameId=safeGameId(item.gameID);
    const key=gameId ? `id:${gameId}` : `title:${String(item.title||'').toLowerCase()}`;
    const offerPrice=validNumber(item.salePrice);
    if (!groups.has(key)) groups.set(key,{...item,storeIDs:[],offerCount:0});
    const group=groups.get(key);
    group.offerCount++;
    if (!group.storeIDs.includes(String(item.storeID))) group.storeIDs.push(String(item.storeID));
    const originalPrice=validNumber(group.salePrice);
    if (offerPrice!==null && (originalPrice===null||offerPrice<originalPrice)) {
      Object.assign(group,{salePrice:item.salePrice,normalPrice:item.normalPrice,storeID:item.storeID,dealID:item.dealID,thumb:item.thumb||group.thumb,title:item.title||group.title});
    }
  });
  return [...groups.values()];
}
function cardHtml(item,type) {
  window.BuyList?.registerSummary(item,type);
  const isGameSearch=type==='games';
  const id=safeGameId(item.gameID);
  const name=String((isGameSearch?item.external:item.title)||'Untitled game');
  const value=validNumber(isGameSearch?item.cheapest:item.salePrice);
  const retail=isGameSearch?null:validNumber(item.normalPrice);
  const free=!isGameSearch && value===0;
  const discount=isGameSearch?0:percentOff(value,retail);
  const tag=isGameSearch?'GAME SEARCH':free?'FREE OFFER':discount>0?`${discount}% OFF`:'CURRENT OFFER';
  // V4: the same readable discount cue appears on the image and beside the price.
  // Both use the current price and retail price of the same returned offer.
  // Search results do not include a retail price, so they never get an invented discount.
  const tagClass=isGameSearch?'is-search':free?'discount-free':discount>=75?'discount-high':discount>=50?'discount-medium':discount>=25?'discount-regular':discount>0?'discount-low':'discount-neutral';
  const priceDiscount=(!isGameSearch && (free || discount>0))
    ? `<span class="price-discount ${tagClass}" aria-label="${free?'Free offer':`${discount} percent off the listed retail price`}">${free?'FREE':`−${discount}%`}</span>`
    : '';
  const labelPrice=value===null?'Price unavailable':`${isGameSearch?'From ':''}${money(value)}`;
  const helper=isGameSearch?'Lowest current listed offer · USD':(item.offerCount>1?`Lowest of ${item.offerCount} offers shown · USD`:'Current listed offer · USD');
  const retailMarkup=retail!==null && value!==null && retail>value?`<span class="price-retail" title="Listed retail price" aria-label="Listed retail price ${escapeHtml(money(retail))}">${escapeHtml(money(retail))}</span>`:'';
  const badges=isGameSearch?'<span class="search-type">PC game · Open to compare stores</span>':
    `<span class="badge-caption">STORE${item.storeIDs?.length>1?'S':''} IN RESULTS</span><span class="card-stores">${(item.storeIDs||[]).slice(0,3).map(s=>storeBadge(s,true)).join('')}${(item.storeIDs||[]).length>3?`<span class="extra-stores">+${item.storeIDs.length-3}</span>`:''}</span>`;
  return `<article class="deal-card">
    <button type="button" class="deal-card-main" data-game-id="${escapeHtml(id||'')}" aria-label="View prices for ${escapeHtml(name)}" ${id?'':'disabled'}>
      <span class="deal-card-image">${imageHtml(item.thumb,`${name} promotional artwork`)}<span class="deal-tag ${tagClass}">${escapeHtml(tag)}</span></span>
      <span class="card-content"><span class="card-title">${escapeHtml(name)}</span><span class="card-pricing">
        <span class="card-price-line"><span class="card-price">${escapeHtml(labelPrice)}</span>${priceDiscount}${retailMarkup}</span>
        <span class="card-helper">${escapeHtml(helper)}</span></span>
        <span class="card-foot"><span class="card-store-group">${badges}</span><span class="card-arrow" aria-hidden="true">→</span></span>
      </span>
    </button>
    <div class="card-save-row">${id ? `<button type="button" class="save-button" data-save-id="${escapeHtml(id)}" aria-pressed="${window.BuyList?.has(id)?'true':'false'}" aria-label="${window.BuyList?.has(id)?'Remove':'Save'} ${escapeHtml(name)} ${window.BuyList?.has(id)?'from':'to'} saved games"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 4h12v17l-6-4-6 4Z"/></svg><span>${window.BuyList?.has(id)?'Saved':'Save game'}</span></button>`:''}<span>Keep it for later</span></div>
  </article>`;
}
function drawCards(data,type) {
  dom.results.setAttribute('aria-busy','false');
  if (!data.length) {setEmpty(type==='games'?'Try another game title or a shorter search.':'Try a higher budget or turn off the sale-only filter.');return;}
  dom.results.innerHTML=data.map(item=>cardHtml(item,type)).join('');
  dom.results.querySelectorAll('[data-game-id]').forEach(el=>el.addEventListener('click',()=>openGameDetails(el.dataset.gameId)));
}
function showPagination(rawCount) {
  dom.pagination.hidden=false;
  dom.pageLabel.textContent=`Page ${state.page+1}`;
  dom.prev.disabled=state.page===0;
  dom.next.disabled=rawCount<state.pageSize;
}
async function loadDeals() {
  const requestId=++state.activeRequest;
  state.mode='deals';setLoading('Looking for PC game deals…');
  dom.resultsTitle.textContent='Games within your budget';
  dom.context.textContent='Each game appears once per page. Open it to compare other stores.';
  const params=new URLSearchParams({sortBy:dom.sort.value,pageSize:String(state.pageSize),pageNumber:String(state.page)});
  if (dom.budget.value) params.set('upperPrice',dom.budget.value);
  if (dom.onSale.checked) params.set('onSale','1');
  try {
    const data=await fetchJson(`${API_BASE}/deals?${params}`);
    if (requestId!==state.activeRequest) return;
    if (!Array.isArray(data)) throw new Error('Unexpected data format received.');
    state.deals=data;
    const groups=groupDeals(data);
    drawCards(groups,'deals');
    if (data.length) showPagination(data.length);
    announce(`${groups.length} games from ${data.length} offers · page ${state.page+1} · checked ${currentTime()}`);
  } catch(error) { if(requestId===state.activeRequest) setError(error,()=>loadDeals()); }
}
async function searchGames() {
  const text=dom.query.value.trim();
  if (text.length<2) {dom.query.setCustomValidity('Enter at least two characters.');dom.query.reportValidity();return;}
  dom.query.setCustomValidity('');state.lastSearch=text;
  const requestId=++state.activeRequest;
  setLoading(`Searching for “${text}”…`);
  dom.resultsTitle.textContent=`Games matching “${text}”`;
  dom.context.textContent='Select a game to compare its available store offers.';
  try {
    const params=new URLSearchParams({title:text,limit:'24'});
    const data=await fetchJson(`${API_BASE}/games?${params}`);
    if (requestId!==state.activeRequest) return;
    if (!Array.isArray(data)) throw new Error('Unexpected data format received.');
    const query=text.toLocaleLowerCase();
    const relevance=s=>{const n=String(s||'').toLocaleLowerCase();return n===query?0:n.startsWith(query)?1:n.includes(query)?2:3;};
    state.games=[...data].sort((a,b)=>relevance(a.external)-relevance(b.external));
    drawCards(state.games,'games');dom.pagination.hidden=true;
    announce(`${data.length} games found · checked ${currentTime()}`);
  } catch(error) { if(requestId===state.activeRequest) setError(error,()=>searchGames()); }
}
function switchMode(target,{focus=true}={}) {
  const deals=target==='deals';
  state.activeRequest++;state.mode=target;
  dom.tabDeals.classList.toggle('is-active',deals);
  dom.tabGames.classList.toggle('is-active',!deals);
  dom.tabDeals.setAttribute('aria-selected',String(deals));dom.tabGames.setAttribute('aria-selected',String(!deals));
  dom.tabDeals.tabIndex=deals?0:-1;dom.tabGames.tabIndex=deals?-1:0;
  dom.panelDeals.hidden=!deals;dom.panelGames.hidden=deals;
  if (deals) {
    if (state.deals.length) {
      const groups=groupDeals(state.deals);drawCards(groups,'deals');
      dom.resultsTitle.textContent='Games within your budget';dom.context.textContent='Each game appears once per page. Open it to compare other stores.';
      showPagination(state.deals.length);announce(`${groups.length} games · page ${state.page+1}`);
    } else void loadDeals();
  } else {
    dom.resultsTitle.textContent=state.lastSearch?`Games matching “${state.lastSearch}”`:'Find a specific PC game';
    dom.context.textContent='Search by title to compare available offers.';dom.pagination.hidden=true;
    if (state.games.length) {drawCards(state.games,'games');announce(`${state.games.length} games found`);}
    else {
      dom.results.setAttribute('aria-busy','false');
      dom.results.innerHTML='<div class="empty-state"><strong>Which game are you looking for?</strong><p>Try a game title above. Open a result to compare current prices and the lowest price recorded by CheapShark.</p></div>';
      announce('Ready to search');
    }
    if (focus) dom.query.focus({preventScroll:true});
  }
}

function detailLoading() {
  dom.detailBody.innerHTML='<div class="detail-loading" role="status"><span class="loader" aria-hidden="true"></span> Loading available store offers…</div>';
}
function detailError(text,id) {
  dom.detailBody.innerHTML=`<div class="error-state" role="alert"><strong>We couldn't load this game's prices.</strong><p>${escapeHtml(text)}</p><button type="button" class="button button-outline" id="detail-retry">Try again</button></div>`;
  $('#detail-retry')?.addEventListener('click',()=>openGameDetails(id,true),{once:true});
}
function renderDetails(data) {
  const info=data.info||{};
  const name=String(info.title||'Untitled game');
  const offers=(Array.isArray(data.deals)?data.deals:[]).filter(o=>validNumber(o.price)!==null).sort((a,b)=>Number(a.price)-Number(b.price));
  const historical=validNumber(data.cheapestPriceEver?.price);
  const current=offers.length?Number(offers[0].price):null;
  const lowDate=data.cheapestPriceEver?.date?dateFromUnix(data.cheapestPriceEver.date):'Date unavailable';
  const difference=current!==null&&historical!==null?current-historical:null;
  const context=difference===null?'Compare today’s offers with the historical record.':difference>.009?`The lowest current listed offer is ${money(difference)} higher than the recorded low.`:difference<-.009?'The lowest current listed offer is below the previous low returned by the API. The record may not be updated yet.':'The lowest current listed offer matches the recorded low.';
  const artwork=safeImage(info.thumb);
  const allOffers=offers.slice(0,30).map(offer=>{
    const nameOfStore=storeName(offer.storeID), price=validNumber(offer.price), retail=validNumber(offer.retailPrice);
    const discount=percentOff(price,retail), url=dealRedirect(offer.dealID);
    return `<div class="offer-row">
      <div class="offer-store">${storeBadge(offer.storeID)}<div class="offer-sub">${discount?`${discount}% below listed retail price`:'No discount shown'}</div></div>
      <div class="offer-right"><div class="offer-price">${escapeHtml(money(price))}${retail!==null&&price!==null&&retail>price?`<small>Listed retail ${escapeHtml(money(retail))}</small>`:''}</div>
      ${url?`<a class="offer-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="View ${escapeHtml(name)} deal at ${escapeHtml(nameOfStore)} in a new tab">View deal ↗</a>`:''}</div>
    </div>`;
  }).join('');
  dom.detailBody.innerHTML=`<div class="modal-head">${artwork?`<img class="modal-cover" src="${escapeHtml(artwork)}" alt="${escapeHtml(name)} artwork">`:''}<div><h2 class="modal-title" id="detail-heading">${escapeHtml(name)}</h2><p class="modal-sub">${offers.length} current store offer${offers.length===1?'':'s'} · Prices in USD</p></div></div>
    <div class="modal-metrics"><div class="metric"><p class="metric-label">Lowest listed now</p><p class="metric-value">${escapeHtml(money(current))}</p><p class="metric-note">Among the returned store offers</p></div><div class="metric"><p class="metric-label">Lowest price recorded</p><p class="metric-value">${escapeHtml(money(historical))}</p><p class="metric-note">${escapeHtml(lowDate)}</p></div></div>
    <p class="detail-note">${escapeHtml(context)} The historical low may not be available today.</p>
    <h3 class="offers-heading">Compare current store offers</h3><p class="offers-note">Listed from lowest to highest. Use “View deal” to check the retailer’s latest price.</p>
    ${allOffers||'<p class="detail-empty">No current offers were returned for this title.</p>'}
    <p class="detail-note">Prices come from CheapShark in USD. Taxes, region and checkout fees may vary. External deal links use CheapShark redirects.</p>`;
}
async function openGameDetails(id,retry=false) {
  if(!safeGameId(id)) return;
  state.openGameId=String(id);
  const currentRequest=++state.activeDetailRequest;
  if(!retry){state.previousFocus=document.activeElement;if(!dom.dialog.open)dom.dialog.showModal();}
  detailLoading();
  try {
    const result=await fetchJson(`${API_BASE}/games?id=${id}`);
    if(currentRequest!==state.activeDetailRequest||!dom.dialog.open)return;
    if(!result?.info||!Array.isArray(result.deals))throw new Error('The API did not return the expected detail fields.');
    renderDetails(result);
    window.BuyList?.decorateDetail(String(id),result);
  } catch(error){if(currentRequest===state.activeDetailRequest&&dom.dialog.open)detailError(error.message,id);}
}
function closeDetails(){state.activeDetailRequest++;if(dom.dialog.open)dom.dialog.close();}

// Events. We only send API requests when the user initiates an action or loads the page.
dom.dealsForm.addEventListener('submit',event=>{event.preventDefault();state.page=0;loadDeals();});
dom.searchForm.addEventListener('submit',event=>{event.preventDefault();searchGames();});
dom.query.addEventListener('input',()=>dom.query.setCustomValidity(''));
dom.tabDeals.addEventListener('click',()=>switchMode('deals'));
dom.tabGames.addEventListener('click',()=>switchMode('games'));
for(const tab of [dom.tabDeals,dom.tabGames]){
  tab.addEventListener('keydown',event=>{
    if(event.key==='ArrowRight'||event.key==='ArrowLeft'){
      event.preventDefault();const target=tab===dom.tabDeals?'games':'deals';
      switchMode(target,{focus:false});(target==='deals'?dom.tabDeals:dom.tabGames).focus();
    }
  });
}
document.querySelectorAll('[data-show-games]').forEach(el=>el.addEventListener('click',()=>switchMode('games',{focus:false})));
document.querySelectorAll('[data-show-deals]').forEach(el=>el.addEventListener('click',()=>switchMode('deals',{focus:false})));
document.querySelectorAll('[data-example]').forEach(el=>el.addEventListener('click',()=>{dom.query.value=el.dataset.example;searchGames();}));
dom.prev.addEventListener('click',()=>{if(state.page>0){state.page--;loadDeals();$('#explorer').scrollIntoView({behavior:'smooth'});}});
dom.next.addEventListener('click',()=>{state.page++;loadDeals();$('#explorer').scrollIntoView({behavior:'smooth'});});
dom.dialogClose.addEventListener('click',closeDetails);
dom.dialog.addEventListener('click',event=>{if(event.target===dom.dialog)closeDetails();});
dom.dialog.addEventListener('close',()=>{state.activeDetailRequest++;state.previousFocus?.focus?.();});

void loadStores().then(()=>{if(state.mode==='deals'&&state.deals.length)drawCards(groupDeals(state.deals),'deals');});
void loadDeals();
