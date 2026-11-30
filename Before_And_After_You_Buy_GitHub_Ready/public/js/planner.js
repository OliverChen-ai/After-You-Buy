'use strict';
/**
 * Saved games and budget planning for Before You Buy V3.
 * ChatGPT-assisted implementation for Oliver Chen's project.
 * No invented prices, no account, no payments and no background tracking.
 * localStorage is a convenience, not a database or cross-device sync service.
 */
(() => {
  const KEY = 'beforeyoubuy.saved.v3';
  const MAX_ITEMS = 100;
  const STALE_MS = 15 * 60 * 1000;
  const summaries = new Map();
  const inFlight = new Map();
  const pending = new Set();
  let saved = new Map();
  let budgetCents = null;
  let storageOk = true;
  let batchBusy = false;
  let lastRemoved = null;
  let toastTimer;
  const elements = {
    count: $('#saved-count'), items: $('#saved-items'), toolbar: $('#saved-toolbar'),
    refresh: $('#refresh-saved'), progress: $('#refresh-status'),
    totals: $('#plan-totals'), byStore: $('#plan-by-store'), budget: $('#plan-budget'),
    budgetForm: $('#plan-budget-form'), budgetStatus: $('#plan-budget-status'),
    notice: $('#storage-notice'), toast: $('#toast')
  };
  const esc = escapeHtml;
  const bookmark = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 4h12v17l-6-4-6 4Z"/></svg>';
  const cents = value => { const n = validNumber(value); return n === null ? null : Math.round(n * 100); };
  const cash = value => Number.isSafeInteger(value) && value >= 0 ? money(value / 100) : 'Price unavailable';
  function timeStamp(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 'Not checked yet';
    return new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'}).format(new Date(n));
  }
  function has(id) { return saved.has(String(id)); }
  function normaliseOffers(rows) {
    const cheapestByStore = new Map();
    for (const o of Array.isArray(rows) ? rows : []) {
      const priceCents = cents(o.price);
      const storeID = /^\d+$/.test(String(o.storeID)) ? String(o.storeID) : null;
      if (priceCents === null || !Number.isSafeInteger(priceCents) || !storeID) continue;
      const old = cheapestByStore.get(storeID);
      if (old && old.priceCents <= priceCents) continue;
      cheapestByStore.set(storeID, {
        storeID, storeName: storeName(storeID), priceCents, retailCents: cents(o.retailPrice),
        dealID: dealRedirect(o.dealID) ? String(o.dealID) : ''
      });
    }
    return [...cheapestByStore.values()].sort((a,b) => a.priceCents - b.priceCents);
  }
  function storeLabel(o) {
    return state.stores.has(String(o.storeID)) ? storeName(o.storeID) : String(o.storeName || `Store ${o.storeID}`);
  }
  function selectedOffer(item) {
    if (!item.offers.length) return null;
    return item.selectedStoreID ? item.offers.find(o => o.storeID === item.selectedStoreID) || null : item.offers[0];
  }
  function sanitizeEntry(value) {
    if (!value || !safeGameId(value.id)) return null;
    const offers = (Array.isArray(value.offers) ? value.offers : []).slice(0,100).filter(o =>
      o && /^\d+$/.test(String(o.storeID)) && Number.isSafeInteger(o.priceCents) && o.priceCents >= 0
    ).map(o => ({storeID:String(o.storeID), storeName:String(o.storeName || '').slice(0,100),
      priceCents:o.priceCents, retailCents:Number.isSafeInteger(o.retailCents) && o.retailCents>=0 ? o.retailCents : null,
      dealID:dealRedirect(o.dealID) ? String(o.dealID) : ''})).sort((a,b)=>a.priceCents-b.priceCents);
    return {
      id:String(value.id), title:String(value.title || 'Untitled game').slice(0,200),
      thumb:safeImage(value.thumb), steamAppID:safeGameId(value.steamAppID),
      included:value.included !== false, selectedStoreID:/^\d+$/.test(String(value.selectedStoreID)) ? String(value.selectedStoreID) : '',
      offers, addedAt:Number.isFinite(value.addedAt) ? value.addedAt : Date.now(),
      checkedAt:Number.isFinite(value.checkedAt) && value.checkedAt > 0 && value.checkedAt <= Date.now()+60000 ? value.checkedAt : null,
      error:typeof value.error === 'string' ? value.error.slice(0,250) : ''
    };
  }
  function readStorage() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || data.version !== 3 || !Array.isArray(data.items)) throw new Error('Unsupported saved list');
      saved = new Map(data.items.slice(0,MAX_ITEMS).map(sanitizeEntry).filter(Boolean).map(item=>[item.id,item]));
      budgetCents = Number.isSafeInteger(data.budgetCents) && data.budgetCents>=0 && data.budgetCents<=100000000 ? data.budgetCents : null;
    } catch { storageOk = false; }
  }
  function showStorageNotice() {
    elements.notice.textContent = !storageOk
      ? 'This browser could not save your list reliably. Keep this tab open. Changes may be lost when you leave.'
      : location.protocol === 'file:'
        ? 'Saved in this browser only. Local HTML files may not keep the list reliably. The preview and published site do not share a saved list.'
        : 'Saved in this browser only. No account, cross-device sync or checkout. Clearing site data removes this list.';
    elements.notice.classList.toggle('is-warning',!storageOk);
  }
  function persist() {
    try { localStorage.setItem(KEY,JSON.stringify({version:3,budgetCents,items:[...saved.values()]})); storageOk=true; }
    catch { storageOk=false; }
    showStorageNotice();
  }
  function notify(message,undo=false) {
    clearTimeout(toastTimer);
    elements.toast.hidden=false;
    elements.toast.innerHTML=`<span>${esc(message)}</span>${undo ? '<button type="button" id="undo-remove">Undo</button>' : '<a href="#saved-games" data-go-saved>View saved games →</a>'}`;
    $('#undo-remove')?.addEventListener('click',()=>{
      if (lastRemoved && !saved.has(lastRemoved.id)) {saved.set(lastRemoved.id,lastRemoved);persist();render();syncButtons();}
      lastRemoved=null;elements.toast.hidden=true;
    });
    toastTimer=setTimeout(()=>{elements.toast.hidden=true;},7000);
  }
  function registerSummary(item,type) {
    const id=safeGameId(item.gameID);
    if (!id) return;
    summaries.set(id, {id, title:String(type==='games' ? item.external : item.title), thumb:safeImage(item.thumb), steamAppID:safeGameId(item.steamAppID)});
  }
  function syncButtons() {
    elements.count.textContent=String(saved.size);
    document.querySelectorAll('[data-save-id]').forEach(button=>{
      const id=String(button.dataset.saveId), item=saved.get(id)||summaries.get(id);
      const active=has(id);
      button.setAttribute('aria-pressed',String(active));
      button.setAttribute('aria-label',`${active?'Remove':'Save'} ${item?.title || 'game'} ${active?'from':'to'} saved games`);
      button.innerHTML=`${bookmark}<span>${active?'Saved':'Save game'}</span>`;
    });
  }
  function recordQuotes(item,result,url) {
    if (!result?.info || !Array.isArray(result.deals)) throw new Error('The API did not return usable game details.');
    item.title=String(result.info.title || item.title);
    item.thumb=safeImage(result.info.thumb)||item.thumb;
    item.steamAppID=safeGameId(result.info.steamAppID)||item.steamAppID;
    item.offers=normaliseOffers(result.deals);
    item.checkedAt=memoryCache.get(url)?.at || Date.now();
    item.error='';
  }
  async function checkGame(id,force=false) {
    id=String(id);
    if (inFlight.has(id)) return inFlight.get(id);
    const item=saved.get(id);
    if (!item) return {ok:false};
    const work=(async()=>{
      pending.add(id);renderItems();updateTotals();
      const url=`${API_BASE}/games?id=${id}`;
      if (force) memoryCache.delete(url);
      try {
        const result=await fetchJson(url);
        if (saved.get(id) !== item) return {ok:false};
        recordQuotes(item,result,url);
        persist();return {ok:true};
      } catch(error) {
        if (saved.get(id)===item) {item.error=String(error?.message||'Price refresh failed.');persist();}
        return {ok:false,rateLimited:/limit|429/i.test(String(error?.message))};
      } finally {pending.delete(id);renderItems();updateTotals();syncButtons();}
    })();
    inFlight.set(id,work);
    try {return await work;} finally {inFlight.delete(id);}
  }
  function toggleSave(id) {
    id=safeGameId(id);
    if (!id) return;
    if (has(id)) { removeGame(id);return; }
    if (saved.size>=MAX_ITEMS) {notify('Your list holds up to 100 games. Remove one before saving another.');return;}
    const summary=summaries.get(id);
    if (!summary) return;
    saved.set(id,{...summary, included:true, selectedStoreID:'',offers:[],addedAt:Date.now(),checkedAt:null,error:''});
    persist();render();syncButtons();notify(`${summary.title} saved.`);
    void checkGame(id);
  }
  function removeGame(id) {
    const item=saved.get(String(id));
    if (!item) return;
    lastRemoved={...item,offers:[...item.offers]};
    saved.delete(String(id));persist();render();syncButtons();notify(`${item.title} removed.`,true);
  }
  function statusText(item) {
    if (pending.has(item.id)) return 'Checking available store prices…';
    if (item.error) return item.checkedAt ? `Refresh failed. Keeping the quote fetched ${timeStamp(item.checkedAt)}.` : 'Price unavailable. Try refreshing prices.';
    if (!item.checkedAt) return 'Waiting for a price check.';
    if (!item.offers.length) return 'No usable current offers returned. Not included in the priced subtotal.';
    if (!selectedOffer(item)) return 'Your chosen store no longer has an offer. Choose another store.';
    return `${Date.now()-item.checkedAt>STALE_MS?'Older quote':'Quote fetched'} ${timeStamp(item.checkedAt)}.`;
  }
  function renderItems() {
    const focus=document.activeElement;
    const focusToken=focus && elements.items.contains(focus) ? {id:focus.dataset.includeId||focus.dataset.storeChoice||focus.dataset.removeId,kind:focus.dataset.includeId?'include':focus.dataset.storeChoice?'store':'remove'} : null;
    elements.toolbar.hidden=saved.size===0;
    if (!saved.size) {
      elements.items.innerHTML='<div class="saved-empty"><img src="assets/pixel-cat.svg" alt="" width="48" height="48"><h3>A place for your next few games.</h3><p>Tap “Save game” on a card. Your list and estimated total will appear here.</p><a class="button button-outline" href="#explorer" data-empty-browse>Browse games →</a></div>';
      return;
    }
    elements.items.innerHTML=[...saved.values()].map(item=>{
      const choice=selectedOffer(item);
      const missing=!!item.selectedStoreID && !item.offers.some(o=>o.storeID===item.selectedStoreID);
      const availableLink=choice && dealRedirect(choice.dealID);
      const options=`<option value="" ${!item.selectedStoreID?'selected':''}>Lowest returned offer${item.offers[0]?` · ${cash(item.offers[0].priceCents)}`:''}</option>` +
        (missing?`<option value="${esc(item.selectedStoreID)}" selected>Chosen store unavailable</option>`:'')+
        item.offers.map(o=>`<option value="${esc(o.storeID)}" ${o.storeID===item.selectedStoreID?'selected':''}>${esc(storeLabel(o))} · ${esc(cash(o.priceCents))}</option>`).join('');
      return `<article class="saved-item ${item.included?'':'is-excluded'}">
        <div class="saved-item-top"><input type="checkbox" data-include-id="${esc(item.id)}" aria-label="Include ${esc(item.title)} in planned total" ${item.included?'checked':''}>
        <div class="saved-cover">${imageHtml(item.thumb,`${item.title} artwork`)}</div><div class="saved-game-name"><button type="button" data-open-saved="${esc(item.id)}">${esc(item.title)}</button><p>${item.included?'Included in this plan':'Saved for another time'}</p></div><button type="button" data-remove-id="${esc(item.id)}" class="remove-saved" aria-label="Remove ${esc(item.title)} from saved games">×</button></div>
        <div class="saved-quote"><label for="saved-store-${esc(item.id)}">Price to use<select id="saved-store-${esc(item.id)}" data-store-choice="${esc(item.id)}" ${item.offers.length?'':'disabled'}>${options}</select></label><div class="saved-price">${esc(choice?cash(choice.priceCents):'Price unavailable')}<span>USD · one copy</span></div></div>
        <div class="saved-item-bottom"><p class="quote-status ${item.error||missing?'is-warning':''}">${esc(statusText(item))}</p>${availableLink?`<a href="${esc(availableLink)}" target="_blank" rel="noopener noreferrer" aria-label="View ${esc(item.title)} offer at ${esc(storeLabel(choice))}">View at ${esc(storeLabel(choice))} ↗</a>`:''}</div>
      </article>`;
    }).join('');
    if (focusToken?.id) {
      const attr=focusToken.kind==='include'?'data-include-id':focusToken.kind==='store'?'data-store-choice':'data-remove-id';
      elements.items.querySelector(`[${attr}="${focusToken.id}"]`)?.focus({preventScroll:true});
    }
  }
  function calculation() {
    const selected=[...saved.values()].filter(item=>item.included);
    const priced=selected.map(item=>({item,offer:selectedOffer(item)})).filter(x=>x.offer);
    const total=priced.reduce((sum,x)=>sum+x.offer.priceCents,0);
    const stale=priced.filter(x=>x.item.error||!x.item.checkedAt||Date.now()-x.item.checkedAt>STALE_MS).length;
    return {selected,priced,total,missing:selected.length-priced.length,stale};
  }
  function updateTotals() {
    const {selected,priced,total,missing,stale}=calculation();
    elements.totals.innerHTML=`<p class="total-caption">${missing?'Known-price subtotal':'Estimated subtotal'}</p><p class="plan-amount">${esc(cash(total))}<span>USD</span></p><p class="plan-count">${selected.length} game${selected.length===1?'':'s'} selected · ${priced.length} with a quote</p>${missing?`<p class="total-warning">Total incomplete. ${missing} selected game${missing===1?' has':'s have'} no usable quote. Missing prices are not free.</p>`:''}${stale?`<p class="total-warning">${stale} quote${stale===1?' needs':'s need'} a refresh. This estimate includes older prices.</p>`:''}`;
    const remains=budgetCents===null?null:budgetCents-total;
    elements.budgetStatus.classList.toggle('over-budget',remains!==null&&remains<0);
    elements.budgetStatus.textContent=remains===null?'Set a budget to see how this selection fits.':missing?(remains<0?`Already ${cash(-remains)} over budget. Other selected prices are missing.`:`${cash(remains)} left before missing prices are included.`):remains<0?`${cash(-remains)} over your budget.`:remains===0?'This selection uses your full budget.':`${cash(remains)} left in your budget.`;
    const grouped=new Map();
    for (const {offer} of priced) {
      const group=grouped.get(offer.storeID)||{name:storeLabel(offer),total:0,count:0};
      group.total+=offer.priceCents;group.count++;grouped.set(offer.storeID,group);
    }
    elements.byStore.innerHTML=grouped.size?`<div class="store-breakdown"><h4>By store</h4>${[...grouped.values()].map(g=>`<div><span>${esc(g.name)} <small>(${g.count})</small></span><strong>${esc(cash(g.total))}</strong></div>`).join('')}<p>${grouped.size>1?'Each store has its own checkout.':'Check the final price at the retailer.'}</p></div>`:'';
  }
  function render() {renderItems();updateTotals();showStorageNotice();}
  async function refreshAll() {
    if (batchBusy || !saved.size) return;
    batchBusy=true;elements.refresh.disabled=true;
    const ids=[...saved.keys()];let ok=0,failed=0;
    try {
      for (let i=0;i<ids.length;i++) {
        if (!has(ids[i])) continue;
        elements.progress.textContent=`Checking ${i+1} of ${ids.length} saved games…`;
        const result=await checkGame(ids[i],true);
        result.ok?ok++:failed++;
        if (result.rateLimited) {elements.progress.textContent=`${ok} checked. The API asked us to pause. Remaining quotes have not been refreshed.`;return;}
        if (i<ids.length-1) await new Promise(resolve=>setTimeout(resolve,450));
      }
      elements.progress.textContent=`${ok} game${ok===1?'':'s'} checked.${failed?` ${failed} could not be refreshed. Older quotes are labelled.`:''}`;
    } finally {batchBusy=false;elements.refresh.disabled=false;render();}
  }
  function decorateDetail(id,result) {
    const info=result.info||{};
    summaries.set(id,{id,title:String(info.title||'Untitled game'),thumb:safeImage(info.thumb),steamAppID:safeGameId(info.steamAppID)});
    const item=saved.get(id);
    if (item) {recordQuotes(item,result,`${API_BASE}/games?id=${id}`);persist();render();}
    const name=String(info.title||'Untitled game');
    const toolbar=document.createElement('div');toolbar.className='detail-save-bar';
    toolbar.innerHTML=`<button class="save-button" type="button" data-save-id="${esc(id)}" aria-pressed="${has(id)}">${bookmark}<span>${has(id)?'Saved':'Save game'}</span></button><a href="#saved-games" data-go-saved>View saved games &amp; total →</a>`;
    dom.detailBody.querySelector('.modal-head')?.after(toolbar);
    const prices=normaliseOffers(result.deals);
    const current=prices[0]?.priceCents ?? null;
    const historical=cents(result.cheapestPriceEver?.price);
    const refs=[{label:'Lowest listed now',price:current,note:'Among the returned stores'},{label:'Recorded low',price:historical,note:dateFromUnix(result.cheapestPriceEver?.date)}];
    const max=Math.max(1,...refs.filter(r=>r.price!==null).map(r=>r.price));
    const context=document.createElement('section');context.className='price-context';context.setAttribute('aria-label','Current price and recorded low comparison');
    context.innerHTML=`<h3>Today's price and the recorded low</h3><p>These are two reference prices, not a timeline.</p>${refs.map(r=>`<div class="reference-row"><div><span>${esc(r.label)}</span><strong>${esc(r.price===null?'Unavailable':cash(r.price))}</strong></div><div class="reference-track" aria-hidden="true"><span style="width:${r.price===null?0:100*r.price/max}%"></span></div><small>${esc(r.note)}</small></div>`).join('')}<p class="history-explanation">The recorded low does not show how often the game reached that price, or what it cost in between.</p>${safeGameId(info.steamAppID)?`<a class="history-external" href="https://steamdb.info/app/${safeGameId(info.steamAppID)}/#pricehistory" target="_blank" rel="noopener noreferrer">See Steam price history on SteamDB ↗</a><p class="history-scope">Steam only, not all stores. Check the title, currency and region on the external page.</p>`:''}`;
    dom.detailBody.querySelector('.detail-note')?.after(context);
    syncButtons();
  }
  document.addEventListener('click',event=>{
    const saveButton=event.target.closest('[data-save-id]');
    if (saveButton) {event.preventDefault();toggleSave(saveButton.dataset.saveId);return;}
    const remove=event.target.closest('[data-remove-id]');
    if (remove) {removeGame(remove.dataset.removeId);return;}
    const open=event.target.closest('[data-open-saved]');
    if (open) {void openGameDetails(open.dataset.openSaved);return;}
    if (event.target.closest('[data-go-saved]')) {
      event.preventDefault();closeDetails();elements.toast.hidden=true;
      setTimeout(()=>{location.hash='saved-games';$('#saved-heading').setAttribute('tabindex','-1');$('#saved-heading').focus({preventScroll:true});$('#saved-games').scrollIntoView({behavior:'smooth'});},0);
    }
    if (event.target.closest('[data-empty-browse]')) switchMode('deals',{focus:false});
  });
  elements.items.addEventListener('change',event=>{
    const included=event.target.dataset.includeId;
    if (included && saved.has(included)) {
      saved.get(included).included=event.target.checked;
      persist();renderItems();updateTotals();return;
    }
    const id=event.target.dataset.storeChoice;
    if (id && saved.has(id)) {saved.get(id).selectedStoreID=event.target.value;persist();renderItems();updateTotals();}
  });
  $('#select-all-saved').addEventListener('click',()=>{saved.forEach(i=>i.included=true);persist();render();});
  $('#select-none-saved').addEventListener('click',()=>{saved.forEach(i=>i.included=false);persist();render();});
  elements.refresh.addEventListener('click',()=>void refreshAll());
  elements.budgetForm.addEventListener('submit',event=>{
    event.preventDefault();const raw=elements.budget.value.trim();
    budgetCents=raw===''?null:cents(raw);persist();updateTotals();
  });
  window.addEventListener('storage',event=>{if(event.key===KEY || event.key===null) {saved=new Map();budgetCents=null;readStorage();elements.budget.value=budgetCents===null?'':String(budgetCents/100);render();syncButtons();}});
  // Update stale labels while the tab is open. This does not fetch or poll the API.
  setInterval(()=>{if(saved.size&&!document.hidden){updateTotals();}},60000);
  window.BuyList={registerSummary,has,decorateDetail};
  readStorage();elements.budget.value=budgetCents===null?'':String(budgetCents/100);render();syncButtons();
})();
