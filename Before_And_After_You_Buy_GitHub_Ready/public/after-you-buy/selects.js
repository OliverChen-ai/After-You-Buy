"use strict";
/* Custom dropdowns for all selectors. The original <select> elements stay in
   the form, so existing CRUD operations and form names work unchanged. */
(() => {
  const selectors = [...document.querySelectorAll('.aby-page select')];
  let active = null;
  const controls = [];

  function close({ restore = true } = {}) {
    if (!active) return;
    const { trigger, menu } = active;
    trigger.setAttribute('aria-expanded', 'false');
    menu.remove();
    if (restore) trigger.focus({ preventScroll: true });
    active = null;
  }
  function sync(control) {
    const { select, text } = control;
    const option = select.selectedOptions[0];
    text.textContent = option ? option.textContent : 'Select an option';
  }
  function syncAll() { controls.forEach(sync); }
  function place(control) {
    const r = control.trigger.getBoundingClientRect();
    const width = Math.min(Math.max(r.width, 245), window.innerWidth - 24);
    const left = Math.min(Math.max(12, r.left), window.innerWidth - width - 12);
    const below = window.innerHeight - r.bottom - 14;
    const above = r.top - 14;
    const maxH = Math.max(120, Math.min(350, Math.max(below, above) - 8));
    const goUp = below < 210 && above > below;
    const maxTop = Math.max(12, window.innerHeight - maxH - 12);
    const top = goUp ? Math.max(12, r.top - maxH - 6) : Math.min(maxTop, r.bottom + 6);
    Object.assign(control.menu.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, maxHeight: `${maxH}px` });
    control.list.style.maxHeight = `${maxH - (control.search ? 70 : 18)}px`;
  }
  function renderOptions(control, query = '') {
    const q = query.trim().toLocaleLowerCase();
    control.list.replaceChildren();
    const visible = [...control.select.options].filter(opt => !q || `${opt.textContent} ${opt.value}`.toLocaleLowerCase().includes(q));
    if (!visible.length) {
      const no = document.createElement('div'); no.className = 'aby-choice-empty'; no.textContent = 'No matching options';
      control.list.append(no); return;
    }
    for (const opt of visible) {
      const item = document.createElement('button');
      item.type = 'button'; item.className = 'aby-choice-option'; item.role = 'option';
      item.id = `choice-${control.select.id}-${opt.value.replace(/[^a-z0-9_-]/ig, '-') || 'blank'}`;
      item.setAttribute('aria-selected', String(opt.value === control.select.value));
      const label = document.createElement('span'); label.textContent = opt.textContent;
      const tick = document.createElement('span'); tick.className = 'aby-choice-check'; tick.setAttribute('aria-hidden','true');
      tick.textContent = opt.value === control.select.value ? '✓' : '';
      item.append(label, tick);
      item.addEventListener('click', () => {
        control.select.value = opt.value;
        control.select.dispatchEvent(new Event('input', { bubbles:true }));
        control.select.dispatchEvent(new Event('change', { bubbles:true }));
        sync(control);
        close();
      });
      control.list.append(item);
    }
  }
  function open(control) {
    close({ restore:false });
    const isCurrency = control.select.id.toLocaleLowerCase().includes('currency');
    const menu = document.createElement('div'); menu.className = 'aby-choice-menu';
    menu.setAttribute('role', 'group');
    const label = document.querySelector(`label[for="${CSS.escape(control.select.id)}"]`);
    menu.setAttribute('aria-label', label ? label.textContent.trim() : 'Options');
    const list = document.createElement('div'); list.className = 'aby-choice-list';
    list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', menu.getAttribute('aria-label'));
    let search = null;
    if (isCurrency) {
      search = document.createElement('input'); search.type='search'; search.className='aby-choice-search';
      search.placeholder = 'Search currencies…'; search.setAttribute('aria-label', 'Search currencies');
      search.addEventListener('input', () => renderOptions(control, search.value));
      menu.append(search);
    }
    menu.append(list);
    const host = control.select.closest('dialog') || document.body;
    host.append(menu);
    control.menu = menu; control.list = list; control.search = search;
    control.trigger.setAttribute('aria-expanded','true');
    active = control;
    place(control); renderOptions(control);
    if (search) search.focus({ preventScroll:true });
    else {
      const chosen = [...list.querySelectorAll('.aby-choice-option')].find(el => el.getAttribute('aria-selected') === 'true');
      (chosen || list.querySelector('.aby-choice-option'))?.focus({ preventScroll:true });
    }
  }
  selectors.forEach(select => {
    if (!select.id) return;
    const shell = document.createElement('div'); shell.className='aby-select-shell';
    const trigger = document.createElement('button'); trigger.className='aby-select-trigger'; trigger.type='button';
    trigger.setAttribute('aria-haspopup','listbox'); trigger.setAttribute('aria-expanded','false');
    const lab = document.querySelector(`label[for="${CSS.escape(select.id)}"]`);
    trigger.setAttribute('aria-label',lab?.textContent.trim() || select.getAttribute('aria-label') || 'Choose option');
    const text = document.createElement('span'); text.className='aby-select-trigger-text';
    const arrow = document.createElement('span'); arrow.className='aby-select-chevron'; arrow.setAttribute('aria-hidden','true');
    trigger.append(text,arrow);
    select.before(shell); shell.append(select,trigger);
    select.classList.add('aby-native-select'); select.tabIndex=-1; select.setAttribute('aria-hidden','true');
    const control={select,trigger,text}; controls.push(control);
    sync(control);
    trigger.addEventListener('click', () => active === control ? close() : open(control));
    trigger.addEventListener('keydown', event => {
      if (['ArrowDown','ArrowUp','Enter',' '].includes(event.key)) {
        event.preventDefault(); if (active !== control) open(control);
      }
    });
    select.addEventListener('change',()=>sync(control));
    new MutationObserver(() => sync(control)).observe(select,{childList:true,subtree:true});
    if(lab) lab.addEventListener('click', event => { event.preventDefault(); trigger.focus(); });
  });
  document.addEventListener('keydown', event => {
    if(!active) return;
    if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
    const options=[...active.list.querySelectorAll('.aby-choice-option')];
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key) && document.activeElement !== active.search){
      event.preventDefault();
      const idx=options.indexOf(document.activeElement);
      let dest=idx;
      if(event.key==='ArrowDown') dest=Math.min(options.length-1,idx+1);
      if(event.key==='ArrowUp') dest=Math.max(0,idx-1);
      if(event.key==='Home') dest=0;
      if(event.key==='End') dest=options.length-1;
      options[dest]?.focus(); options[dest]?.scrollIntoView({block:'nearest'});
    }
  },true);
  document.addEventListener('pointerdown', event => {
    if(active && !active.menu.contains(event.target) && !active.trigger.contains(event.target)) close({restore:false});
  },true);
  for (const form of document.querySelectorAll('.aby-page form')) {
    form.addEventListener('reset',()=>requestAnimationFrame(syncAll));
  }
  // CRUD app sets .value programmatically when opening dialogs or clearing filters.
  document.addEventListener('click',()=>requestAnimationFrame(syncAll),true);
  window.addEventListener('resize',()=> { if(active) place(active); });
  window.addEventListener('scroll',event => {
    if (active && !active.menu.contains(event.target)) place(active);
  },true);
})();
