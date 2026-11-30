'use strict';
/* After You Buy — Project 2 frontend.
   Works with the existing Express/Mongoose CRUD API at /api/purchases.
   Records are fictional classroom data until authentication and ownership checks exist.
   No external exchange-rate service, game search service, or invented prices are used. */
(() => {
  const API = '/api/purchases';
  const $ = (selector) => document.querySelector(selector);
  const elements = {
    createForm: $('#purchase-form'), createError: $('#create-error'), createSuccess: $('#create-success'),
    saveButton: $('#save-button'), list: $('#purchase-list'), resultCount: $('#journal-count'),
    search: $('#search-purchases'), statusFilter: $('#filter-status'), refresh: $('#refresh-purchases'),
    editDialog: $('#edit-dialog'), editForm: $('#edit-form'), editError: $('#edit-error'), editSave: $('#edit-save'),
    deleteDialog: $('#delete-dialog'), deleteError: $('#delete-error'), deleteConfirm: $('#delete-confirm'),
    deleteDescription: $('#delete-description'), toast: $('#toast'),
    statCount: $('#stat-count'), statPlaying: $('#stat-playing'), statRated: $('#stat-rated')
  };
  const state = { records: [], deleteId: null, loading: false, storageMode: 'checking' };
  const statusLabels = { not_started: 'Not started', playing: 'Playing', completed: 'Completed', stopped: 'Stopped' };
  const worthLabels = { worth_it: 'Worth it', somewhat: 'Somewhat', not_worth_it: 'Not worth it', not_sure: 'Not sure' };
  const currencyPriority = ['CAD','USD','CNY','JPY','EUR','GBP','AUD','NZD','KRW','TWD','HKD','SGD','INR','BRL','MXN','CHF','SEK','NOK','DKK','PLN','TRY','THB','MYR','PHP','IDR','VND','AED','SAR','ZAR','KWD','BHD','CLP'];
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const isObjectId = (id) => /^[a-f\d]{24}$/i.test(String(id ?? ''));
  let toastTimeout;

  async function apiRequest(path, options = {}) {
    let response;
    try {
      response = await fetch(path, { cache: 'no-store', ...options });
    } catch {
      throw new Error('Cannot reach the local API. Check that npm start is still running in VS Code.');
    }
    let payload;
    try { payload = await response.json(); } catch { payload = null; }
    if (!response.ok) {
      const detail = payload && typeof payload === 'object' ? (payload.details || payload.error) : null;
      throw new Error(String(detail || `API request failed (${response.status}).`));
    }
    if (payload === null) throw new Error('The API did not return valid JSON.');
    return payload;
  }

  function supportedCurrencies() {
    const fallback = ['CAD','USD','CNY','JPY','EUR','GBP','AUD','NZD','KRW','TWD','HKD','SGD','INR','BRL','MXN','CHF','SEK','NOK','DKK','PLN','TRY','THB','MYR','PHP','IDR','VND','AED','SAR','ZAR','KWD','BHD','CLP'];
    let codes = fallback;
    try {
      if (typeof Intl.supportedValuesOf === 'function') codes = Intl.supportedValuesOf('currency');
    } catch { codes = fallback; }
    const unique = [...new Set([...currencyPriority, ...codes])];
    const priority = currencyPriority.filter(code => unique.includes(code));
    const rest = unique.filter(code => !currencyPriority.includes(code)).sort();
    return [...priority, ...rest];
  }

  function currencyLabel(code) {
    try {
      if (typeof Intl.DisplayNames === 'function') {
        const name = new Intl.DisplayNames(['en'], { type:'currency' }).of(code);
        if (name && name !== code) return `${code} · ${name}`;
      }
    } catch { /* return code */ }
    return code;
  }

  function populateCurrencySelect(select, preferred = 'CAD') {
    select.replaceChildren();
    supportedCurrencies().forEach(code => {
      const option = document.createElement('option');
      option.value = code;
      option.textContent = currencyLabel(code);
      select.append(option);
    });
    if (preferred && ![...select.options].some(option => option.value === preferred)) {
      const option = new Option(currencyLabel(preferred), preferred);
      select.add(option);
    }
    select.value = preferred || 'CAD';
  }

  function currencyDigits(code) {
    try {
      return new Intl.NumberFormat('en', {style:'currency', currency: code}).resolvedOptions().maximumFractionDigits;
    } catch { return 2; }
  }

  // Exact string-to-integer conversion. No float multiplication or invented exchange rates.
  // E.g. CAD 19.99 -> amountMinor 1999, JPY 1200 -> amountMinor 1200.
  function toMinorUnit(rawValue, code) {
    const raw = String(rawValue ?? '').trim();
    if (raw === '') return null;
    if (!/^\d+(?:\.\d+)?$/.test(raw)) throw new Error('Enter a non-negative price using digits and a decimal point only.');
    const digits = currencyDigits(code);
    const [whole, fraction = ''] = raw.split('.');
    if (fraction.length > digits) {
      throw new Error(`${code} uses ${digits} decimal place${digits === 1 ? '' : 's'}. Please adjust the price.`);
    }
    const amount = BigInt(whole) * 10n ** BigInt(digits) + BigInt((fraction.padEnd(digits, '0')) || '0');
    if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('The price is too large to save safely.');
    return Number(amount);
  }

  function minorUnitToInput(amountMinor, code) {
    if (amountMinor === null || amountMinor === undefined || !Number.isFinite(Number(amountMinor))) return '';
    const digits = currencyDigits(code);
    const divisor = 10 ** digits;
    const amount = Number(amountMinor) / divisor;
    return amount.toFixed(digits);
  }

  function formattedPrice(record) {
    if (record.amountMinor === null || record.amountMinor === undefined) return 'Price not recorded';
    const code = record.currency || 'CAD';
    const value = Number(record.amountMinor) / (10 ** currencyDigits(code));
    if (!Number.isFinite(value)) return 'Price unavailable';
    try { return new Intl.NumberFormat('en-CA', { style:'currency', currency:code, currencyDisplay:'code' }).format(value); }
    catch { return `${code} ${value}`; }
  }

  function feedback(element, message = '') {
    element.textContent = message;
    element.hidden = !message;
  }
  function announce(message) {
    elements.toast.textContent = message;
    elements.toast.hidden = false;
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => { elements.toast.hidden = true; }, 4500);
  }
  function dateLabel(raw) {
    if (!raw) return 'Earlier entry';
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return 'Earlier entry';
    return `Added ${new Intl.DateTimeFormat('en-CA', {year:'numeric',month:'short',day:'numeric'}).format(date)}`;
  }

  function updateStats() {
    elements.statCount.textContent = String(state.records.length);
    elements.statPlaying.textContent = String(state.records.filter(p => p.playStatus === 'playing').length);
    elements.statRated.textContent = String(state.records.filter(p => Number.isInteger(p.ratingStars) && p.ratingStars >= 1 && p.ratingStars <= 5).length);
  }

  function cardMarkup(record) {
    const id = escapeHtml(record._id);
    const title = escapeHtml(record.gameTitle || 'Untitled game');
    const status = escapeHtml(statusLabels[record.playStatus] || 'Status unknown');
    const price = escapeHtml(formattedPrice(record));
    const stars = Number.isInteger(record.ratingStars) && record.ratingStars >= 1 && record.ratingStars <= 5
      ? `<span class="aby-pill is-star" aria-label="${record.ratingStars} out of 5 stars">${'★'.repeat(record.ratingStars)}${'☆'.repeat(5 - record.ratingStars)}</span>`
      : '<span class="aby-pill">Not rated yet</span>';
    const worth = record.worthIt && worthLabels[record.worthIt]
      ? `<span class="aby-pill is-worth">${escapeHtml(worthLabels[record.worthIt])}</span>`
      : '';
    const teaser = record.reflection || record.expectation || record.purchaseReason || 'No notes yet. You can come back and reflect anytime.';
    const detailLine = (label, text) => `<div class="aby-detail-field"><strong>${label}</strong>${escapeHtml(text || 'Not recorded yet.')}</div>`;
    return `<article class="aby-card" data-record-id="${id}">
      <div class="aby-card-top">
        <div class="aby-card-main"><span class="aby-card-icon" aria-hidden="true">✦</span><div>
          <h3 class="aby-card-title">${title}</h3><p class="aby-card-meta">${escapeHtml(dateLabel(record.createdAt))}${record.isRetrospective ? ' · Past purchase' : ''}</p>
        </div></div>
        <span class="aby-price">${price}</span>
      </div>
      <div class="aby-card-pills"><span class="aby-pill">${status}</span>${stars}${worth}</div>
      <p class="aby-card-quote">${escapeHtml(teaser.length > 155 ? teaser.slice(0, 152) + '…' : teaser)}</p>
      <details class="aby-card-details"><summary>Read the purchase story</summary>
        ${detailLine('Why I bought it', record.purchaseReason)}
        ${detailLine('What I expected', record.expectation)}
        ${detailLine('What happened afterward', record.reflection)}
      </details>
      <div class="aby-card-footer"><div class="aby-card-actions">
        <button type="button" data-action="edit" data-id="${id}" aria-label="Edit ${title}">✎ Edit &amp; reflect</button>
        <button type="button" class="aby-delete" data-action="delete" data-id="${id}" aria-label="Delete ${title}">Delete</button>
      </div><span class="aby-when">${state.storageMode === 'mongodb' ? 'MongoDB record' : 'Local demo record'}</span></div>
    </article>`;
  }

  function renderList() {
    const query = elements.search.value.trim().toLowerCase();
    const status = elements.statusFilter.value;
    const filtered = state.records.filter(record =>
      (status === 'all' || record.playStatus === status) &&
      (!query || [record.gameTitle, record.purchaseReason, record.expectation, record.reflection]
        .some(value => String(value ?? '').toLowerCase().includes(query)))
    );
    const total = state.records.length;
    elements.resultCount.textContent = `Showing ${filtered.length} of ${total} record${total === 1 ? '' : 's'}`;
    if (!filtered.length) {
      elements.list.innerHTML = total === 0
        ? '<div class="aby-empty"><span class="aby-empty-icon" aria-hidden="true">♡</span><strong>No purchases yet</strong><p>Begin with just a game title. The rest of the story can wait.</p><a class="button button-outline" href="#add-purchase">Add my first purchase →</a></div>'
        : '<div class="aby-empty"><span class="aby-empty-icon" aria-hidden="true">⌕</span><strong>No matching purchases</strong><p>Try another search or change the play status filter.</p><button type="button" id="reset-filters">Clear filters</button></div>';
      return;
    }
    elements.list.innerHTML = filtered.map(cardMarkup).join('');
  }

  async function checkStorageMode() {
    // Keep accurate data-mode labeling on each record and in /api/health,
    // but omit the large on-page data-source banner per the approved design.
    try {
      const health = await apiRequest('/api/health');
      state.storageMode = health.storage === 'mongodb' ? 'mongodb' : 'local-demo';
    } catch {
      state.storageMode = 'unknown';
    }
  }

  async function loadPurchases() {
    state.loading = true;
    elements.list.setAttribute('aria-busy', 'true');
    elements.list.innerHTML = '<div class="aby-empty">Loading your journal…</div>';
    elements.resultCount.textContent = 'Connecting to your journal…';
    elements.refresh.disabled = true;
    try {
      const data = await apiRequest(API);
      if (!Array.isArray(data)) throw new Error('The API returned an unexpected response instead of a list.');
      state.records = data.filter(item => item && typeof item === 'object' && isObjectId(item._id))
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      updateStats();
      renderList();
    } catch (error) {
      elements.resultCount.textContent = 'Unable to load records';
      elements.list.replaceChildren();
      const holder = document.createElement('div');
      holder.className = 'aby-empty';
      const title = document.createElement('strong');
      title.textContent = 'Could not connect to your journal';
      const note = document.createElement('p');
      note.textContent = error.message;
      const retry = document.createElement('button');
      retry.type = 'button'; retry.textContent = 'Try again';
      retry.addEventListener('click', loadPurchases);
      holder.append(title, note, retry); elements.list.append(holder);
      elements.statCount.textContent = '—';
      elements.statPlaying.textContent = '—';
      elements.statRated.textContent = '—';
    } finally {
      elements.list.setAttribute('aria-busy', 'false');
      elements.refresh.disabled = false;
      state.loading = false;
    }
  }

  function payloadFromForm(form, prefix = '') {
    const value = key => form.elements.namedItem(key)?.value || '';
    const name = value('gameTitle').trim();
    if (!name) throw new Error('Please enter a game title.');
    if (name.length > 120) throw new Error('Game title is too long.');
    const currency = value('currency') || 'CAD';
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Choose a valid 3-letter currency code.');
    const purchaseReason = value('purchaseReason').trim();
    const expectation = value('expectation').trim();
    if (purchaseReason.length > 1200 || expectation.length > 1200) throw new Error('Please shorten your notes.');
    return {
      gameTitle: name,
      amountMinor: toMinorUnit(value('amount'), currency),
      currency,
      purchaseReason,
      expectation,
      isRetrospective: form.elements.namedItem('isRetrospective').checked
    };
  }

  elements.createForm.addEventListener('submit', async event => {
    event.preventDefault();
    feedback(elements.createError); feedback(elements.createSuccess);
    let payload;
    try { payload = { ...payloadFromForm(elements.createForm), playStatus: 'not_started' }; }
    catch (error) { feedback(elements.createError, error.message); return; }
    elements.saveButton.disabled = true;
    elements.saveButton.textContent = 'Saving…';
    try {
      await apiRequest(API, { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(payload) });
      elements.createForm.reset();
      $('#currency').value = 'CAD';
      feedback(elements.createSuccess, 'Saved! Your game is now in the journal.');
      announce('Purchase saved successfully.');
      await loadPurchases();
      $('#journal').scrollIntoView({ behavior:'smooth', block:'start' });
    } catch (error) { feedback(elements.createError, error.message); }
    finally { elements.saveButton.disabled = false; elements.saveButton.innerHTML = 'Save purchase <span aria-hidden="true">→</span>'; }
  });

  function findRecord(id) { return state.records.find(record => String(record._id) === String(id)); }

  function openEdit(id) {
    const record = findRecord(id);
    if (!record) { announce('Record no longer available. Please refresh.'); return; }
    feedback(elements.editError);
    const form = elements.editForm;
    form.elements.namedItem('id').value = record._id;
    form.elements.namedItem('gameTitle').value = record.gameTitle || '';
    const code = record.currency || 'CAD';
    populateCurrencySelect(form.elements.namedItem('currency'), code);
    form.elements.namedItem('amount').value = minorUnitToInput(record.amountMinor, code);
    form.elements.namedItem('purchaseReason').value = record.purchaseReason || '';
    form.elements.namedItem('expectation').value = record.expectation || '';
    form.elements.namedItem('playStatus').value = statusLabels[record.playStatus] ? record.playStatus : 'not_started';
    form.elements.namedItem('ratingStars').value = record.ratingStars == null ? '' : String(record.ratingStars);
    form.elements.namedItem('worthIt').value = worthLabels[record.worthIt] ? record.worthIt : '';
    form.elements.namedItem('reflection').value = record.reflection || '';
    form.elements.namedItem('isRetrospective').checked = Boolean(record.isRetrospective);
    elements.editDialog.showModal();
    form.elements.namedItem('gameTitle').focus();
  }

  elements.editForm.addEventListener('submit', async event => {
    event.preventDefault();
    feedback(elements.editError);
    const form = elements.editForm;
    let payload;
    try {
      payload = payloadFromForm(form);
      payload.playStatus = form.elements.namedItem('playStatus').value;
      payload.ratingStars = form.elements.namedItem('ratingStars').value ? Number(form.elements.namedItem('ratingStars').value) : null;
      payload.worthIt = form.elements.namedItem('worthIt').value || null;
      payload.reflection = form.elements.namedItem('reflection').value.trim();
      if (payload.reflection.length > 2400) throw new Error('Please shorten your reflection.');
    } catch (error) { feedback(elements.editError, error.message); return; }
    const id = form.elements.namedItem('id').value;
    if (!isObjectId(id)) { feedback(elements.editError, 'Invalid record ID.'); return; }
    elements.editSave.disabled = true;
    elements.editSave.textContent = 'Saving…';
    try {
      await apiRequest(`${API}/${id}`, {method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
      elements.editDialog.close();
      announce('Your purchase story was updated.');
      await loadPurchases();
    } catch (error) { feedback(elements.editError, error.message); }
    finally { elements.editSave.disabled = false; elements.editSave.innerHTML = 'Save changes <span aria-hidden="true">→</span>'; }
  });

  function openDelete(id) {
    const record = findRecord(id);
    if (!record) { announce('Record no longer available.'); return; }
    feedback(elements.deleteError);
    state.deleteId = id;
    elements.deleteDescription.textContent = `“${record.gameTitle || 'This game'}” will be permanently deleted from this MongoDB classroom database. This action cannot be undone.`;
    elements.deleteDialog.showModal();
  }

  elements.deleteConfirm.addEventListener('click', async () => {
    const id = state.deleteId;
    if (!isObjectId(id)) return;
    elements.deleteConfirm.disabled = true;
    elements.deleteConfirm.textContent = 'Deleting…';
    feedback(elements.deleteError);
    try {
      await apiRequest(`${API}/${id}`, {method:'DELETE'});
      elements.deleteDialog.close();
      state.deleteId = null;
      announce('Purchase deleted.');
      await loadPurchases();
    } catch (error) { feedback(elements.deleteError, error.message); }
    finally { elements.deleteConfirm.disabled = false; elements.deleteConfirm.textContent = 'Yes, delete it'; }
  });

  elements.list.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    if (!isObjectId(id)) return;
    if (action === 'edit') openEdit(id);
    else if (action === 'delete') openDelete(id);
  });
  elements.list.addEventListener('click', event => {
    if (event.target.id === 'reset-filters') {
      elements.search.value = '';
      elements.statusFilter.value = 'all';
      renderList();
    }
  });
  elements.search.addEventListener('input', renderList);
  elements.statusFilter.addEventListener('change', renderList);
  elements.refresh.addEventListener('click', loadPurchases);
  $('#edit-close').addEventListener('click', () => elements.editDialog.close());
  $('#edit-cancel').addEventListener('click', () => elements.editDialog.close());
  $('#delete-close').addEventListener('click', () => elements.deleteDialog.close());
  $('#delete-cancel').addEventListener('click', () => elements.deleteDialog.close());
  for (const dialog of [elements.editDialog, elements.deleteDialog]) {
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  }
  elements.deleteDialog.addEventListener('close', () => { state.deleteId = null; });

  populateCurrencySelect($('#currency'), 'CAD');
  populateCurrencySelect($('#edit-currency'), 'CAD');
  void checkStorageMode().then(loadPurchases);
})();
