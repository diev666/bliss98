const AQUA_LAUNCHPAD_STORAGE_KEY = 'bliss98_aqua_launchpad_v1';
const AQUA_LAUNCHPAD_GAME_ICONS = {
  snake: './assets/icons/snake.png',
  doom: './assets/games/doom/doom.png',
  'vice-city': './assets/games/vc/vc.png',
  'nz-portable': './assets/games/nzp.png',
  'dope-skate': './assets/icons/dope-skate.png',
  'sewer-skater': './assets/flashgames/sewer-skater/skatesewer.jpg',
  antbuster: './assets/flashgames/Antbuster/Antbuster.png',
  'bowman-2': './assets/flashgames/Bowman 2/Bowman 2.png',
  'alien-hominid': './assets/flashgames/Alien Hominid/Alien Hominid.png',
  'happy-wheels-demo': './assets/flashgames/Happy Wheels Demo/Happy Wheels Demo.png',
  'line-rider-beta-2': './assets/flashgames/Line Rider Beta 2/Line Rider Beta 2.png',
  minesweeper: './assets/icons/minesaqua.png',
};
let aquaLaunchpadLayout = null;
let aquaLaunchpadCatalog = [];
let aquaLaunchpadRoot = null;
let aquaLaunchpadPreviousFocus = null;
let aquaLaunchpadCloseTimer = null;
let aquaLaunchpadDrag = null;
let aquaLaunchpadSwipe = null;
let aquaLaunchpadSuppressClickUntil = 0;
let aquaLaunchpadSuppressBackgroundClickUntil = 0;
let aquaLaunchpadFolderClosePointerId = null;
let aquaLaunchpadSuppressClickIds = new Set();
let aquaLaunchpadSuppressClickFolderIds = new Set();
let aquaLaunchpadEdgeTimer = null;
let aquaLaunchpadEdgeDirection = 0;
let aquaLaunchpadFolderLeaveTimer = null;
let aquaLaunchpadEditingFolderId = '';
let aquaLaunchpadFolderCounter = 0;
let aquaLaunchpadDockResizeObserver = null;
let aquaLaunchpadDockMutationObserver = null;

function isAquaLaunchpadThemeActive(){
  return typeof getCurrentOsThemeChoice === 'function' && getCurrentOsThemeChoice() === 'blissaqua';
}

function getAquaLaunchpadText(key){
  const portuguese = state.lang === 'pt';
  const labels = {
    folder: portuguese ? 'Pasta' : 'Folder',
    renameFolder: portuguese ? 'Renomear pasta' : 'Rename folder',
    empty: portuguese ? 'Nenhum app disponível.' : 'No apps available.',
    page: portuguese ? 'Página' : 'Page',
    of: portuguese ? 'de' : 'of',
  };
  return labels[key] || key;
}

function getAquaLaunchpadGameIconFile(id){
  if(id === 'minesweeper') return './assets/icons/minesaqua.png';
  try{
    const desktopItem = typeof getFsItem === 'function' ? (getFsItem(id) || getFsItem(`game-shortcut-${id}`)) : null;
    const app = typeof getAppById === 'function' ? getAppById(id) : null;
    const registeredIcon = desktopItem?.iconFile || app?.iconFile;
    const resolvedIcon = typeof registeredIcon === 'function' ? registeredIcon() : registeredIcon;
    return resolvedIcon || AQUA_LAUNCHPAD_GAME_ICONS[id] || './assets/icons/Games.png';
  } catch {
    return AQUA_LAUNCHPAD_GAME_ICONS[id] || './assets/icons/Games.png';
  }
}

function getAquaLaunchpadCatalog(){
  const entries = [];
  const seen = new Set();
  APPS.forEach(app => {
    if(!app || !app.id || app.id === 'trash' || app.launchpad === false || seen.has(app.id)) return;
    const label = getIconLabel(app);
    entries.push({ id:app.id, kind:'app', label, app });
    seen.add(app.id);
  });
  getGamesHubIds().forEach(id => {
    if(!id || seen.has(id)) return;
    entries.push({ id, kind:'game', label:getGameNameForSort(id), iconFile:getAquaLaunchpadGameIconFile(id) });
    seen.add(id);
  });
  const locale = state.lang === 'pt' ? 'pt-BR' : 'en';
  return entries.sort((a, b)=>
    a.label.localeCompare(b.label, locale, { sensitivity:'base', numeric:true }) || a.id.localeCompare(b.id)
  );
}

function getAquaLaunchpadEntryIcon(entry, size=96){
  if(!entry) return iconSVG('game', state.settings.theme);
  const label = escapeHTML(entry.label || entry.id);
  const html = entry.kind === 'app'
    ? getThemedIconHtml(entry.app, label, size)
    : getThemedIconHtml({ icon:'game', id:entry.id, iconFile:entry.iconFile }, label, size);
  return typeof html === 'string' ? html.replace(/<img\b[^>]*>/gi, image=>{
    const withoutDraggable = image.replace(/\sdraggable(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/i, '');
    return withoutDraggable.replace(/\s*\/?\s*>$/, ' draggable="false">');
  }) : html;
}

function getAquaLaunchpadFolderToken(id){
  return `folder:${id}`;
}

function getAquaLaunchpadFolderIdFromToken(token){
  return typeof token === 'string' && token.startsWith('folder:') ? token.slice(7) : '';
}

function readAquaLaunchpadRaw(){
  try{
    const value = safeStorage.getItem(AQUA_LAUNCHPAD_STORAGE_KEY);
    if(!value) return null;
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { return null; }
}

function normalizeAquaLaunchpadLayout(raw, catalog){
  const catalogIds = new Set(catalog.map(entry => entry.id));
  const defaultOrder = catalog.map(entry => entry.id);
  if(!raw || !Array.isArray(raw.order)){
    return { version:1, order:defaultOrder, folders:[], page:0, openFolderId:'' };
  }

  const folders = [];
  const folderIds = new Set();
  const nestedIds = new Set();
  (Array.isArray(raw.folders) ? raw.folders : []).forEach(folder => {
    if(!folder || typeof folder.id !== 'string' || !folder.id || folderIds.has(folder.id)) return;
    const items = Array.from(new Set((Array.isArray(folder.items) ? folder.items : [])
      .filter(id => typeof id === 'string' && catalogIds.has(id) && !nestedIds.has(id))));
    if(items.length < 2) return;
    items.forEach(id => nestedIds.add(id));
    folderIds.add(folder.id);
    folders.push({
      id:folder.id,
      name:typeof folder.name === 'string' && folder.name.trim() ? folder.name.trim().slice(0, 32) : getAquaLaunchpadText('folder'),
      items,
    });
  });

  const validTokens = new Set(folders.map(folder => getAquaLaunchpadFolderToken(folder.id)));
  const order = [];
  const seenRoot = new Set();
  raw.order.forEach(token => {
    if(typeof token !== 'string') return;
    const folderId = getAquaLaunchpadFolderIdFromToken(token);
    const isValidFolder = folderId && validTokens.has(token);
    if(isValidFolder){
      if(!seenRoot.has(token)){
        order.push(token);
        seenRoot.add(token);
      }
      return;
    }
    if(catalogIds.has(token) && !nestedIds.has(token) && !seenRoot.has(token)){
      order.push(token);
      seenRoot.add(token);
    }
  });

  folders.forEach(folder => {
    const token = getAquaLaunchpadFolderToken(folder.id);
    if(!seenRoot.has(token)){
      order.push(token);
      seenRoot.add(token);
    }
  });

  const additions = catalog.filter(entry => !nestedIds.has(entry.id) && !seenRoot.has(entry.id));
  additions.forEach(entry => {
    order.push(entry.id);
    seenRoot.add(entry.id);
  });

  const validOpenFolderId = folders.some(folder => folder.id === raw.openFolderId) ? raw.openFolderId : '';
  return {
    version:1,
    order,
    folders,
    page:Number.isInteger(raw.page) && raw.page >= 0 ? raw.page : 0,
    openFolderId:validOpenFolderId,
  };
}

function saveAquaLaunchpadLayout(){
  if(!aquaLaunchpadLayout) return;
  try{
    safeStorage.setItem(AQUA_LAUNCHPAD_STORAGE_KEY, JSON.stringify({
      version:1,
      order:aquaLaunchpadLayout.order,
      folders:aquaLaunchpadLayout.folders,
      page:aquaLaunchpadLayout.page,
      openFolderId:aquaLaunchpadLayout.openFolderId || '',
    }));
  } catch {}
}

function ensureAquaLaunchpadLayout(){
  aquaLaunchpadCatalog = getAquaLaunchpadCatalog();
  const raw = readAquaLaunchpadRaw();
  const before = raw ? JSON.stringify(raw) : '';
  aquaLaunchpadLayout = normalizeAquaLaunchpadLayout(raw, aquaLaunchpadCatalog);
  const after = JSON.stringify({
    version:aquaLaunchpadLayout.version,
    order:aquaLaunchpadLayout.order,
    folders:aquaLaunchpadLayout.folders,
    page:aquaLaunchpadLayout.page,
    openFolderId:aquaLaunchpadLayout.openFolderId,
  });
  if(raw && before !== after) saveAquaLaunchpadLayout();
}

function getAquaLaunchpadFolder(id){
  return aquaLaunchpadLayout && aquaLaunchpadLayout.folders.find(folder => folder.id === id) || null;
}

function getAquaLaunchpadEntry(id){
  return aquaLaunchpadCatalog.find(entry => entry.id === id) || null;
}

function getAquaLaunchpadColumns(){
  if(window.innerWidth <= 680) return 4;
  if(window.innerWidth <= 1120) return 6;
  return 8;
}

function getAquaLaunchpadPageCapacity(){
  const columns = getAquaLaunchpadColumns();
  const mobile = window.innerWidth <= 680;
  const usableHeight = Math.max(260, window.innerHeight - (mobile ? 190 : 170));
  const rowHeight = mobile ? 140 : (window.innerWidth <= 1120 ? 174 : 188);
  const rows = Math.max(2, Math.min(4, Math.floor(usableHeight / rowHeight)));
  return columns * rows;
}

function getAquaLaunchpadItemMarkup(id, parentFolderId='', dimmed=false){
  const entry = getAquaLaunchpadEntry(id);
  if(!entry) return '';
  const label = escapeHTML(entry.label);
  const parentAttr = parentFolderId ? ` data-lp-folder-parent="${escapeHTML(parentFolderId)}"` : '';
  const dimmedClass = dimmed ? ' is-dimmed' : '';
  return `
    <button class="aqua-launchpad-tile${dimmedClass}" type="button" data-lp-id="${escapeHTML(id)}"${parentAttr} aria-label="${label}">
      <span class="aqua-launchpad-icon">${getAquaLaunchpadEntryIcon(entry)}</span>
      <span class="aqua-launchpad-label">${label}</span>
    </button>
  `;
}

function getAquaLaunchpadFolderMarkup(folder, dimmed=false){
  const label = escapeHTML(folder.name || getAquaLaunchpadText('folder'));
  const previews = folder.items.slice(0, 9).map(id => {
    const entry = getAquaLaunchpadEntry(id);
    return entry ? `<span class="aqua-launchpad-folder-preview-item">${getAquaLaunchpadEntryIcon(entry, 30)}</span>` : '';
  }).join('');
  const dimmedClass = dimmed ? ' is-dimmed' : '';
  return `
    <button class="aqua-launchpad-tile aqua-launchpad-folder-tile${dimmedClass}" type="button" data-lp-folder="${escapeHTML(folder.id)}" aria-label="${label}" aria-expanded="${aquaLaunchpadLayout.openFolderId === folder.id ? 'true' : 'false'}">
      <span class="aqua-launchpad-folder-preview">${previews}</span>
      <span class="aqua-launchpad-label">${label}</span>
    </button>
  `;
}

function getAquaLaunchpadFolderDrawerMarkup(folder, items=folder.items){
  const label = escapeHTML(folder.name || getAquaLaunchpadText('folder'));
  const editing = aquaLaunchpadEditingFolderId === folder.id;
  const heading = editing
    ? `<input class="aqua-launchpad-folder-name-input" type="text" maxlength="32" value="${label}" data-lp-folder-name="${escapeHTML(folder.id)}" aria-label="${escapeHTML(getAquaLaunchpadText('renameFolder'))}" />`
    : `<button class="aqua-launchpad-folder-name" type="button" data-lp-folder-edit="${escapeHTML(folder.id)}" aria-label="${escapeHTML(getAquaLaunchpadText('renameFolder'))}">${label}</button>`;
  return `
    <section class="aqua-launchpad-folder-drawer" data-lp-folder-drawer="${escapeHTML(folder.id)}" aria-label="${label}">
      <span class="aqua-launchpad-folder-arrow" aria-hidden="true"></span>
      <div class="aqua-launchpad-folder-drawer-body">
        <div class="aqua-launchpad-folder-heading">${heading}</div>
        <div class="aqua-launchpad-folder-items">${items.map(id => getAquaLaunchpadItemMarkup(id, folder.id)).join('')}</div>
      </div>
    </section>
  `;
}

function getAquaLaunchpadRootTokenMarkup(token){
  const folderId = getAquaLaunchpadFolderIdFromToken(token);
  const dimmed = !!aquaLaunchpadLayout.openFolderId && token !== getAquaLaunchpadFolderToken(aquaLaunchpadLayout.openFolderId);
  if(folderId){
    const folder = getAquaLaunchpadFolder(folderId);
    return folder ? getAquaLaunchpadFolderMarkup(folder, dimmed) : '';
  }
  return getAquaLaunchpadItemMarkup(token, '', dimmed);
}

function ensureAquaLaunchpadRoot(){
  if(aquaLaunchpadRoot) return aquaLaunchpadRoot;
  const root = document.createElement('div');
  root.id = 'aquaLaunchpad';
  root.className = 'aqua-launchpad';
  root.hidden = true;
  root.setAttribute('role', 'presentation');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <section class="aqua-launchpad-panel" role="dialog" aria-modal="true" aria-label="Launchpad" tabindex="-1">
      <div class="aqua-launchpad-stage" data-lp-stage>
        <div class="aqua-launchpad-track" data-lp-track></div>
      </div>
      <nav class="aqua-launchpad-pages" data-lp-pages aria-label="${escapeHTML(getAquaLaunchpadText('page'))}"></nav>
      <div class="aqua-launchpad-page-status" data-lp-page-status aria-live="polite"></div>
    </section>
  `;
  const desktop = document.getElementById('desktop');
  (desktop || document.body).appendChild(root);
  bindAquaLaunchpadEvents(root);
  aquaLaunchpadRoot = root;
  const dock = document.getElementById('blissosDock');
  if(dock && typeof ResizeObserver === 'function'){
    aquaLaunchpadDockResizeObserver = new ResizeObserver(()=>updateAquaLaunchpadPageIndicatorPosition());
    aquaLaunchpadDockResizeObserver.observe(dock);
  }
  if(dock && typeof MutationObserver === 'function'){
    aquaLaunchpadDockMutationObserver = new MutationObserver(()=>updateAquaLaunchpadPageIndicatorPosition());
    aquaLaunchpadDockMutationObserver.observe(dock, { attributes:true, childList:true, subtree:true, attributeFilter:['class','style'] });
  }
  return root;
}

function renderAquaLaunchpad(animateReflow=false){
  if(!aquaLaunchpadRoot || !aquaLaunchpadLayout || !isAquaLaunchpadThemeActive()) return;
  const previousRects = new Map();
  const previousScrollTops = new Map();
  const previousTrack = aquaLaunchpadRoot.querySelector('[data-lp-track]');
  if(animateReflow && previousTrack && !window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    previousTrack.querySelectorAll('.aqua-launchpad-tile').forEach(tile=>{
      const key = getAquaLaunchpadTileMotionKey(tile);
      if(key) previousRects.set(key, tile.getBoundingClientRect());
    });
  }
  if(animateReflow && previousTrack){
    previousTrack.querySelectorAll('[data-lp-page]').forEach(page=>{
      previousScrollTops.set(page.dataset.lpPage, page.scrollTop);
    });
  }
  const displayOrder = aquaLaunchpadDrag?.active && Array.isArray(aquaLaunchpadDrag.previewRootOrder)
    ? aquaLaunchpadDrag.previewRootOrder
    : aquaLaunchpadLayout.order;
  const capacity = getAquaLaunchpadPageCapacity();
  const pageCount = Math.max(1, Math.ceil(displayOrder.length / capacity));
  aquaLaunchpadLayout.page = Math.min(Math.max(0, aquaLaunchpadLayout.page), pageCount - 1);
  const columns = getAquaLaunchpadColumns();
  const track = aquaLaunchpadRoot.querySelector('[data-lp-track]');
  const pages = aquaLaunchpadRoot.querySelector('[data-lp-pages]');
  const status = aquaLaunchpadRoot.querySelector('[data-lp-page-status]');
  if(!track || !pages || !status) return;

  track.style.transform = `translate3d(${-aquaLaunchpadLayout.page * 100}%, 0, 0)`;
  track.innerHTML = Array.from({ length:pageCount }, (_, pageIndex)=>{
    const pageTokens = displayOrder.slice(pageIndex * capacity, (pageIndex + 1) * capacity);
    let pageMarkup = '';
    for(let start = 0; start < pageTokens.length; start += columns){
      const rowTokens = pageTokens.slice(start, start + columns);
      pageMarkup += `<div class="aqua-launchpad-grid-row" style="--lp-columns:${columns}">${rowTokens.map(getAquaLaunchpadRootTokenMarkup).join('')}</div>`;
      const hasOpenFolder = rowTokens.some(token => getAquaLaunchpadFolderIdFromToken(token) === aquaLaunchpadLayout.openFolderId);
      if(hasOpenFolder){
        const folder = getAquaLaunchpadFolder(aquaLaunchpadLayout.openFolderId);
        if(folder){
          const drawerItems = aquaLaunchpadDrag?.active && aquaLaunchpadDrag.previewFolderParent === folder.id && Array.isArray(aquaLaunchpadDrag.previewFolderItems)
            ? aquaLaunchpadDrag.previewFolderItems
            : folder.items;
          pageMarkup += getAquaLaunchpadFolderDrawerMarkup(folder, drawerItems);
        }
      }
    }
    if(!pageTokens.length) pageMarkup = `<p class="aqua-launchpad-empty">${escapeHTML(getAquaLaunchpadText('empty'))}</p>`;
    return `<section class="aqua-launchpad-page" data-lp-page="${pageIndex}" aria-label="${escapeHTML(getAquaLaunchpadText('page'))} ${pageIndex + 1}"><div class="aqua-launchpad-page-main">${pageMarkup}</div></section>`;
  }).join('');

  previousScrollTops.forEach((scrollTop, pageIndex)=>{
    const page = track.querySelector(`[data-lp-page="${pageIndex}"]`);
    if(page) page.scrollTop = scrollTop;
  });

  if(previousRects.size){
    track.querySelectorAll('.aqua-launchpad-tile').forEach(tile=>{
      const oldRect = previousRects.get(getAquaLaunchpadTileMotionKey(tile));
      if(!oldRect || typeof tile.animate !== 'function') return;
      const nextRect = tile.getBoundingClientRect();
      const dx = oldRect.left - nextRect.left;
      const dy = oldRect.top - nextRect.top;
      if(Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      tile.animate([{ transform:`translate(${dx}px,${dy}px)` },{ transform:'translate(0,0)' }], {
        duration:180,
        easing:'cubic-bezier(.2,.7,.2,1)',
      });
    });
  }

  pages.innerHTML = Array.from({ length:pageCount }, (_, index)=>
    `<button type="button" class="aqua-launchpad-page-dot${index === aquaLaunchpadLayout.page ? ' active' : ''}" data-lp-page-go="${index}" aria-label="${escapeHTML(getAquaLaunchpadText('page'))} ${index + 1} ${escapeHTML(getAquaLaunchpadText('of'))} ${pageCount}" aria-current="${index === aquaLaunchpadLayout.page ? 'page' : 'false'}"></button>`
  ).join('');
  const openFolderId = aquaLaunchpadLayout.openFolderId;
  if(openFolderId){
    const drawer = Array.from(track.querySelectorAll('[data-lp-folder-drawer]')).find(element => element.dataset.lpFolderDrawer === openFolderId);
    const folderTile = Array.from(track.querySelectorAll('[data-lp-folder]')).find(element => element.dataset.lpFolder === openFolderId);
    if(drawer && folderTile){
      const tileRect = folderTile.getBoundingClientRect();
      const drawerRect = drawer.getBoundingClientRect();
      drawer.style.setProperty('--lp-folder-arrow-left', `${tileRect.left + tileRect.width / 2 - drawerRect.left}px`);
    }
  }
  if(aquaLaunchpadDrag?.active){
    const draggedTile = aquaLaunchpadDrag.folderId
      ? Array.from(track.querySelectorAll('[data-lp-folder]')).find(element => element.dataset.lpFolder === aquaLaunchpadDrag.folderId)
      : Array.from(track.querySelectorAll('[data-lp-id]')).find(element => element.dataset.lpId === aquaLaunchpadDrag.id && (element.dataset.lpFolderParent || '') === aquaLaunchpadDrag.folderParent);
    if(draggedTile){
      aquaLaunchpadDrag.sourceElement = draggedTile;
      draggedTile.classList.add('is-dragging', 'is-held');
    }
  }
  status.textContent = `${getAquaLaunchpadText('page')} ${aquaLaunchpadLayout.page + 1} ${getAquaLaunchpadText('of')} ${pageCount}`;
  updateAquaLaunchpadPageIndicatorPosition();
}

function getAquaLaunchpadTileMotionKey(tile){
  if(tile.hasAttribute('data-lp-folder')) return `folder:${tile.dataset.lpFolder}`;
  if(tile.hasAttribute('data-lp-id')) return `${tile.dataset.lpFolderParent ? `child:${tile.dataset.lpFolderParent}:` : 'app:'}${tile.dataset.lpId}`;
  return '';
}

function updateAquaLaunchpadPageIndicatorPosition(){
  if(!aquaLaunchpadRoot) return;
  const pages = aquaLaunchpadRoot.querySelector('[data-lp-pages]');
  const dock = document.getElementById('blissosDock');
  if(!pages || !dock || dock.classList.contains('hidden')) return;
  const dockRect = dock.getBoundingClientRect();
  if(!dockRect.height || dockRect.top >= window.innerHeight) return;
  pages.style.bottom = `${Math.max(8, window.innerHeight - dockRect.top + 8)}px`;
}

function openAquaLaunchpad(){
  if(!isAquaLaunchpadThemeActive()) return false;
  if(aquaLaunchpadCloseTimer){
    clearTimeout(aquaLaunchpadCloseTimer);
    aquaLaunchpadCloseTimer = null;
  }
  const root = ensureAquaLaunchpadRoot();
  if(root.classList.contains('is-open')) return true;
  aquaLaunchpadPreviousFocus = document.activeElement;
  ensureAquaLaunchpadLayout();
  document.body.classList.add('aqua-launchpad-open');
  root.hidden = false;
  root.inert = false;
  root.setAttribute('aria-hidden', 'false');
  root.classList.remove('is-closing');
  renderAquaLaunchpad();
  requestAnimationFrame(()=>{
    if(!root.hidden && isAquaLaunchpadThemeActive()){
      root.classList.add('is-open');
      root.querySelector('.aqua-launchpad-panel')?.focus({ preventScroll:true });
    }
  });
  return true;
}

function closeAquaLaunchpad(immediate=false){
  const root = aquaLaunchpadRoot;
  if(!root || root.hidden) return;
  clearAquaLaunchpadDragState();
  if(aquaLaunchpadLayout?.openFolderId){
    aquaLaunchpadLayout.openFolderId = '';
    saveAquaLaunchpadLayout();
  }
  aquaLaunchpadEditingFolderId = '';
  root.classList.remove('is-open');
  root.setAttribute('aria-hidden', 'true');
  root.inert = true;
  const finish = ()=>{
    aquaLaunchpadCloseTimer = null;
    root.hidden = true;
    root.classList.remove('is-closing');
    document.body.classList.remove('aqua-launchpad-open');
    if(aquaLaunchpadPreviousFocus && aquaLaunchpadPreviousFocus.isConnected){
      aquaLaunchpadPreviousFocus.focus({ preventScroll:true });
    }
    aquaLaunchpadPreviousFocus = null;
  };
  if(immediate || window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    finish();
    return;
  }
  root.classList.add('is-closing');
  aquaLaunchpadCloseTimer = window.setTimeout(finish, 260);
}

function setAquaLaunchpadPage(pageIndex, persist=true){
  if(!aquaLaunchpadLayout || !aquaLaunchpadRoot) return;
  const capacity = getAquaLaunchpadPageCapacity();
  const pageCount = Math.max(1, Math.ceil(aquaLaunchpadLayout.order.length / capacity));
  const next = Math.max(0, Math.min(pageCount - 1, Number(pageIndex) || 0));
  if(next === aquaLaunchpadLayout.page) return;
  aquaLaunchpadLayout.page = next;
  if(aquaLaunchpadLayout.openFolderId){
    aquaLaunchpadLayout.openFolderId = '';
    aquaLaunchpadEditingFolderId = '';
  }
  if(persist) saveAquaLaunchpadLayout();
  renderAquaLaunchpad();
}

function closeAquaLaunchpadFolder(folderId=aquaLaunchpadLayout?.openFolderId, render=true){
  if(!folderId || !aquaLaunchpadLayout || aquaLaunchpadLayout.openFolderId !== folderId) return false;
  aquaLaunchpadLayout.openFolderId = '';
  aquaLaunchpadEditingFolderId = '';
  saveAquaLaunchpadLayout();
  if(render){
    renderAquaLaunchpad();
  } else if(aquaLaunchpadRoot){
    const drawer = Array.from(aquaLaunchpadRoot.querySelectorAll('[data-lp-folder-drawer]'))
      .find(element => element.dataset.lpFolderDrawer === folderId);
    drawer?.remove();
    aquaLaunchpadRoot.querySelectorAll('.aqua-launchpad-tile.is-dimmed').forEach(tile=>tile.classList.remove('is-dimmed'));
    const folderTile = Array.from(aquaLaunchpadRoot.querySelectorAll('[data-lp-folder]'))
      .find(element => element.dataset.lpFolder === folderId);
    folderTile?.setAttribute('aria-expanded', 'false');
  }
  return true;
}

function getAquaLaunchpadDragGhostMarkup(drag){
  if(drag.folderId){
    const folder = getAquaLaunchpadFolder(drag.folderId);
    return folder ? `<span class="aqua-launchpad-folder-preview">${folder.items.slice(0, 9).map(id=>{
      const entry = getAquaLaunchpadEntry(id);
      return entry ? `<span class="aqua-launchpad-folder-preview-item">${getAquaLaunchpadEntryIcon(entry, 30)}</span>` : '';
    }).join('')}</span>` : '';
  }
  const entry = getAquaLaunchpadEntry(drag.id);
  return entry ? getAquaLaunchpadEntryIcon(entry) : '';
}

function startAquaLaunchpadDrag(x, y){
  if(!aquaLaunchpadDrag || aquaLaunchpadDrag.active) return;
  const drag = aquaLaunchpadDrag;
  drag.active = true;
  aquaLaunchpadSuppressClickUntil = Date.now() + 450;
  aquaLaunchpadSuppressBackgroundClickUntil = Date.now() + 180;
  const ghost = document.createElement('div');
  ghost.className = 'aqua-launchpad-drag-ghost is-held';
  ghost.innerHTML = getAquaLaunchpadDragGhostMarkup(drag);
  aquaLaunchpadRoot.appendChild(ghost);
  drag.ghost = ghost;
  updateAquaLaunchpadDragPosition(x, y);
  drag.sourceElement?.classList.add('is-dragging', 'is-held');
  if(drag.id) aquaLaunchpadSuppressClickIds.add(drag.id);
  if(drag.folderId) aquaLaunchpadSuppressClickFolderIds.add(drag.folderId);
}

function updateAquaLaunchpadDragPosition(x, y){
  if(!aquaLaunchpadDrag || !aquaLaunchpadDrag.active) return;
  const drag = aquaLaunchpadDrag;
  if(drag.ghost) drag.ghost.style.transform = `translate3d(${Math.round(x - 44)}px, ${Math.round(y - 44)}px, 0)`;
  let target = document.elementFromPoint(x, y);
  let targetTile = target && target.closest ? target.closest('[data-lp-id], [data-lp-folder]') : null;
  previewAquaLaunchpadDragOrder(drag, targetTile, x, y);
  if(drag.previewRendered){
    target = document.elementFromPoint(x, y);
    targetTile = target && target.closest ? target.closest('[data-lp-id], [data-lp-folder]') : null;
    drag.previewRendered = false;
  }
  aquaLaunchpadRoot?.querySelectorAll('.lp-drop-target').forEach(element => element.classList.remove('lp-drop-target'));
  if(targetTile && !(targetTile.hasAttribute('data-lp-id') && targetTile.dataset.lpId === drag.id) &&
    !(targetTile.hasAttribute('data-lp-folder') && targetTile.dataset.lpFolder === drag.folderId)) targetTile.classList.add('lp-drop-target');
}

function getAquaLaunchpadDropSide(tile, x, y){
  if(!tile) return null;
  const anchor = tile.querySelector('.aqua-launchpad-icon, .aqua-launchpad-folder-preview') || tile;
  const rect = anchor.getBoundingClientRect();
  if(!rect.width || !rect.height) return null;
  const horizontal = (x - rect.left) / rect.width;
  const vertical = (y - rect.top) / rect.height;
  if(horizontal < 0.24) return false;
  if(horizontal > 0.76) return true;
  if(vertical < 0.24) return false;
  if(vertical > 0.76) return true;
  return null;
}

function doesAquaLaunchpadDragOverlapTileIcon(drag, tile, x, y){
  if(!drag?.id || !tile?.hasAttribute('data-lp-id') || tile.dataset.lpId === drag.id) return false;
  const targetFolderParent = tile.dataset.lpFolderParent || '';
  if(targetFolderParent && targetFolderParent === drag.folderParent) return false;
  const targetIcon = tile.querySelector('.aqua-launchpad-icon');
  const rect = targetIcon?.getBoundingClientRect();
  if(!rect || !rect.width || !rect.height) return false;
  // The custom ghost is 88px wide with a centered 68px icon.
  const halfGhostIcon = 34;
  return x + halfGhostIcon > rect.left && x - halfGhostIcon < rect.right &&
    y + halfGhostIcon > rect.top && y - halfGhostIcon < rect.bottom;
}

function resetAquaLaunchpadDragPreview(drag, animateReflow=true){
  if(!drag) return;
  const rootOrder = drag.baseRootOrder || aquaLaunchpadLayout.order;
  const folderItems = drag.baseFolderItems || null;
  const changed = JSON.stringify(drag.previewRootOrder) !== JSON.stringify(rootOrder) ||
    JSON.stringify(drag.previewFolderItems) !== JSON.stringify(folderItems);
  drag.previewRootOrder = rootOrder.slice();
  drag.previewFolderItems = folderItems ? folderItems.slice() : null;
  drag.previewTargetKey = '';
  drag.previewTargetToken = '';
  drag.previewFolderParent = '';
  drag.previewAfter = false;
  if(changed && aquaLaunchpadDrag === drag && aquaLaunchpadRoot && !aquaLaunchpadRoot.hidden){
    drag.previewRendered = true;
    renderAquaLaunchpad(animateReflow);
  }
}

function previewAquaLaunchpadDragOrder(drag, targetTile, x, y){
  if(!drag?.sourceElement) return;
  if(!targetTile){
    const target = document.elementFromPoint(x, y);
    const pageIndex = Number(target?.closest?.('[data-lp-page]')?.dataset.lpPage);
    drag.previewPage = Number.isInteger(pageIndex) ? pageIndex : aquaLaunchpadLayout.page;
    resetAquaLaunchpadDragPreview(drag);
    return;
  }
  const targetIsFolder = targetTile.hasAttribute('data-lp-folder');
  const targetId = targetIsFolder ? targetTile.dataset.lpFolder : targetTile.dataset.lpId;
  const targetFolderParent = targetIsFolder ? '' : (targetTile.dataset.lpFolderParent || '');
  const sourceFolderParent = drag.folderParent || '';
  if((!targetIsFolder && targetId === drag.id) || (targetIsFolder && targetId === drag.folderId)) return;

  let group = '';
  let targetToken = '';
  let after = false;
  let nextRootOrder = null;
  let nextFolderItems = null;

  if(sourceFolderParent && sourceFolderParent === targetFolderParent && !targetIsFolder){
    group = `folder:${sourceFolderParent}`;
    targetToken = targetId;
    after = getAquaLaunchpadDropSide(targetTile, x, y) === true;
    nextFolderItems = (drag.baseFolderItems || []).filter(id => id !== drag.id);
    const targetIndex = nextFolderItems.indexOf(targetToken);
    nextFolderItems.splice(targetIndex < 0 ? nextFolderItems.length : targetIndex + (after ? 1 : 0), 0, drag.id);
  } else if(!sourceFolderParent && !targetFolderParent){
    if(!targetIsFolder && !drag.folderId){
      if(doesAquaLaunchpadDragOverlapTileIcon(drag, targetTile, x, y)){
        resetAquaLaunchpadDragPreview(drag);
        return;
      }
      const side = getAquaLaunchpadDropSide(targetTile, x, y);
      if(side === null){
        resetAquaLaunchpadDragPreview(drag);
        return;
      }
      after = side;
    } else {
      after = getAquaLaunchpadDropSide(targetTile, x, y) === true;
    }
    group = 'root';
    targetToken = targetIsFolder ? getAquaLaunchpadFolderToken(targetId) : targetId;
    if(!(targetIsFolder && !drag.folderId)){
      nextRootOrder = (drag.baseRootOrder || []).filter(token => token !== drag.sourceToken);
      const targetIndex = nextRootOrder.indexOf(targetToken);
      nextRootOrder.splice(targetIndex < 0 ? nextRootOrder.length : targetIndex + (after ? 1 : 0), 0, drag.sourceToken);
    }
  } else {
    resetAquaLaunchpadDragPreview(drag);
    return;
  }

  const targetKey = `${group}|${targetToken}|${after}`;
  const rootOrder = nextRootOrder || (drag.baseRootOrder || []).slice();
  const folderItems = nextFolderItems || (drag.baseFolderItems ? drag.baseFolderItems.slice() : null);
  const changed = JSON.stringify(drag.previewRootOrder) !== JSON.stringify(rootOrder) ||
    JSON.stringify(drag.previewFolderItems) !== JSON.stringify(folderItems);
  if(drag.previewTargetKey === targetKey && !changed) return;
  drag.previewRootOrder = rootOrder;
  drag.previewFolderItems = folderItems;
  drag.previewTargetKey = targetKey;
  drag.previewTargetToken = targetToken;
  drag.previewFolderParent = sourceFolderParent;
  drag.previewAfter = after;
  drag.previewPage = Number(targetTile.closest('[data-lp-page]')?.dataset.lpPage) || 0;
  if(changed){
    drag.previewRendered = true;
    renderAquaLaunchpad(true);
  }
}

function clearAquaLaunchpadDragState(){
  if(aquaLaunchpadEdgeTimer){
    clearTimeout(aquaLaunchpadEdgeTimer);
    aquaLaunchpadEdgeTimer = null;
  }
  if(aquaLaunchpadFolderLeaveTimer){
    clearTimeout(aquaLaunchpadFolderLeaveTimer);
    aquaLaunchpadFolderLeaveTimer = null;
  }
  aquaLaunchpadEdgeDirection = 0;
  if(aquaLaunchpadDrag && aquaLaunchpadDrag.holdTimer) clearTimeout(aquaLaunchpadDrag.holdTimer);
  if(aquaLaunchpadDrag){
    if(aquaLaunchpadDrag.ghost) aquaLaunchpadDrag.ghost.remove();
  }
  aquaLaunchpadRoot?.querySelectorAll('.lp-drop-target, .is-dragging, .is-held').forEach(element => element.classList.remove('lp-drop-target', 'is-dragging', 'is-held'));
  aquaLaunchpadDrag = null;
  aquaLaunchpadSwipe = null;
}

function removeAquaLaunchpadItemFromFolder(id, folderId){
  const folder = getAquaLaunchpadFolder(folderId);
  if(!folder) return;
  folder.items = folder.items.filter(itemId => itemId !== id);
  if(folder.items.length >= 2) return;
  const tokenIndex = aquaLaunchpadLayout.order.indexOf(getAquaLaunchpadFolderToken(folderId));
  aquaLaunchpadLayout.order.splice(tokenIndex < 0 ? aquaLaunchpadLayout.order.length : tokenIndex, tokenIndex < 0 ? 0 : 1, ...folder.items);
  aquaLaunchpadLayout.folders = aquaLaunchpadLayout.folders.filter(item => item.id !== folderId);
  if(aquaLaunchpadLayout.openFolderId === folderId) aquaLaunchpadLayout.openFolderId = '';
}

function removeAquaLaunchpadItemFromSource(drag){
  if(drag.folderParent){
    removeAquaLaunchpadItemFromFolder(drag.id, drag.folderParent);
    return;
  }
  aquaLaunchpadLayout.order = aquaLaunchpadLayout.order.filter(token => token !== drag.sourceToken);
}

function syncAquaLaunchpadDragPreviewToLayout(){
  const drag = aquaLaunchpadDrag;
  if(!drag?.active || !aquaLaunchpadLayout) return;
  drag.baseRootOrder = aquaLaunchpadLayout.order.slice();
  drag.previewRootOrder = aquaLaunchpadLayout.order.slice();
  const sourceFolder = drag.folderParent ? getAquaLaunchpadFolder(drag.folderParent) : null;
  drag.baseFolderItems = sourceFolder ? sourceFolder.items.slice() : null;
  drag.previewFolderItems = sourceFolder ? sourceFolder.items.slice() : null;
  drag.previewTargetKey = '';
  drag.previewTargetToken = '';
  drag.previewFolderParent = '';
  drag.previewAfter = false;
}

function moveAquaLaunchpadItemOutOfFolder(drag){
  if(!drag?.folderParent || !aquaLaunchpadLayout) return;
  const folderId = drag.folderParent;
  const folderToken = getAquaLaunchpadFolderToken(folderId);
  const originalIndex = aquaLaunchpadLayout.order.indexOf(folderToken);
  removeAquaLaunchpadItemFromSource(drag);
  const remainingFolderIndex = aquaLaunchpadLayout.order.indexOf(folderToken);
  const insertionIndex = remainingFolderIndex >= 0
    ? remainingFolderIndex + 1
    : Math.min(aquaLaunchpadLayout.order.length, originalIndex < 0 ? aquaLaunchpadLayout.order.length : originalIndex + 1);
  aquaLaunchpadLayout.order.splice(insertionIndex, 0, drag.id);
  aquaLaunchpadLayout.openFolderId = '';
  aquaLaunchpadEditingFolderId = '';
  drag.folderParent = '';
  drag.sourceToken = drag.id;
  drag.baseRootOrder = aquaLaunchpadLayout.order.slice();
  drag.baseFolderItems = null;
  drag.previewRootOrder = aquaLaunchpadLayout.order.slice();
  drag.previewFolderItems = null;
  drag.previewTargetKey = '';
  drag.previewTargetToken = '';
  drag.previewFolderParent = '';
  drag.lastDetachAt = Date.now();
  saveAquaLaunchpadLayout();
  renderAquaLaunchpad();
  drag.sourceElement = Array.from(aquaLaunchpadRoot.querySelectorAll('[data-lp-id]')).find(element => element.dataset.lpId === drag.id && !element.dataset.lpFolderParent) || null;
  drag.sourceElement?.classList.add('is-dragging');
  updateAquaLaunchpadDragPosition(drag.lastX, drag.lastY);
}

function updateAquaLaunchpadFolderLeaveTimer(drag){
  if(!drag?.active || !drag.folderParent) return;
  const drawer = Array.from(aquaLaunchpadRoot.querySelectorAll('[data-lp-folder-drawer]')).find(element => element.dataset.lpFolderDrawer === drag.folderParent);
  const rect = drawer?.getBoundingClientRect();
  const outsideVertical = !rect || drag.lastY < rect.top || drag.lastY > rect.bottom;
  if(!outsideVertical){
    if(aquaLaunchpadFolderLeaveTimer){
      clearTimeout(aquaLaunchpadFolderLeaveTimer);
      aquaLaunchpadFolderLeaveTimer = null;
    }
    return;
  }
  if(aquaLaunchpadFolderLeaveTimer) return;
  aquaLaunchpadFolderLeaveTimer = window.setTimeout(()=>{
    aquaLaunchpadFolderLeaveTimer = null;
    if(aquaLaunchpadDrag === drag && drag.active && drag.folderParent){
      const currentDrawer = Array.from(aquaLaunchpadRoot.querySelectorAll('[data-lp-folder-drawer]')).find(element => element.dataset.lpFolderDrawer === drag.folderParent);
      const currentRect = currentDrawer?.getBoundingClientRect();
      if(!currentRect || drag.lastY < currentRect.top || drag.lastY > currentRect.bottom) moveAquaLaunchpadItemOutOfFolder(drag);
    }
  }, 300);
}

function createAquaLaunchpadFolder(sourceId, targetId, sourceFolderId=''){
  if(!sourceId || !targetId || sourceId === targetId) return false;
  const targetToken = targetId;
  if(!aquaLaunchpadLayout.order.includes(targetToken)) return false;
  const folderId = `launchpad-folder-${Date.now().toString(36)}-${(++aquaLaunchpadFolderCounter).toString(36)}`;
  removeAquaLaunchpadItemFromSource({ id:sourceId, sourceToken:sourceId, folderParent:sourceFolderId });
  const targetIndex = aquaLaunchpadLayout.order.indexOf(targetToken);
  if(targetIndex < 0) return false;
  aquaLaunchpadLayout.order.splice(targetIndex, 1, getAquaLaunchpadFolderToken(folderId));
  aquaLaunchpadLayout.folders.push({ id:folderId, name:getAquaLaunchpadText('folder'), items:[targetId, sourceId] });
  aquaLaunchpadLayout.openFolderId = folderId;
  syncAquaLaunchpadDragPreviewToLayout();
  saveAquaLaunchpadLayout();
  renderAquaLaunchpad();
  return true;
}

function moveAquaLaunchpadItemToFolder(id, sourceFolderId, targetFolderId){
  const folder = getAquaLaunchpadFolder(targetFolderId);
  if(!folder || !id) return false;
  if(sourceFolderId === targetFolderId) return false;
  removeAquaLaunchpadItemFromSource({ id, sourceToken:id, folderParent:sourceFolderId || '' });
  const cleanTarget = getAquaLaunchpadFolder(targetFolderId);
  if(!cleanTarget) return false;
  if(!cleanTarget.items.includes(id)) cleanTarget.items.push(id);
  cleanTarget.items.sort((a, b)=>{
    const left = getAquaLaunchpadEntry(a)?.label || a;
    const right = getAquaLaunchpadEntry(b)?.label || b;
    return left.localeCompare(right, state.lang === 'pt' ? 'pt-BR' : 'en', { sensitivity:'base', numeric:true });
  });
  aquaLaunchpadLayout.openFolderId = targetFolderId;
  syncAquaLaunchpadDragPreviewToLayout();
  saveAquaLaunchpadLayout();
  renderAquaLaunchpad();
  return true;
}

function reorderAquaLaunchpadFolderItem(id, folderId, targetId, after=false){
  const folder = getAquaLaunchpadFolder(folderId);
  if(!folder || !id || !targetId || id === targetId) return false;
  folder.items = folder.items.filter(itemId => itemId !== id);
  const targetIndex = folder.items.indexOf(targetId);
  folder.items.splice(targetIndex < 0 ? folder.items.length : targetIndex + (after ? 1 : 0), 0, id);
  syncAquaLaunchpadDragPreviewToLayout();
  saveAquaLaunchpadLayout();
  renderAquaLaunchpad();
  return true;
}

function reorderAquaLaunchpadRootToken(sourceToken, targetToken, pageIndex, after=false){
  if(!sourceToken || sourceToken === targetToken) return false;
  if(!aquaLaunchpadLayout.order.includes(sourceToken)) return false;
  aquaLaunchpadLayout.order = aquaLaunchpadLayout.order.filter(token => token !== sourceToken);
  let targetIndex = targetToken ? aquaLaunchpadLayout.order.indexOf(targetToken) : -1;
  if(targetIndex >= 0 && after) targetIndex += 1;
  if(targetIndex < 0){
    const capacity = getAquaLaunchpadPageCapacity();
    targetIndex = Math.min(aquaLaunchpadLayout.order.length, (Math.max(0, pageIndex) + 1) * capacity);
  }
  aquaLaunchpadLayout.order.splice(targetIndex, 0, sourceToken);
  aquaLaunchpadLayout.page = Math.max(0, pageIndex);
  syncAquaLaunchpadDragPreviewToLayout();
  saveAquaLaunchpadLayout();
  renderAquaLaunchpad();
  return true;
}

function commitAquaLaunchpadPreview(drag){
  if(!drag?.previewTargetToken) return false;
  const nextOrder = drag.previewRootOrder;
  const nextFolderItems = drag.previewFolderItems;
  if(!Array.isArray(nextOrder)) return false;
  aquaLaunchpadLayout.order = nextOrder.slice();
  if(drag.previewFolderParent && Array.isArray(nextFolderItems)){
    const folder = getAquaLaunchpadFolder(drag.previewFolderParent);
    if(folder) folder.items = nextFolderItems.slice();
  }
  aquaLaunchpadLayout.page = Math.max(0, drag.previewPage || 0);
  saveAquaLaunchpadLayout();
  renderAquaLaunchpad();
  return true;
}

function commitAquaLaunchpadDrop(drag, target, x, y){
  const targetDrawer = target && target.closest ? target.closest('[data-lp-folder-drawer]') : null;
  const targetFolderTile = target && target.closest ? target.closest('[data-lp-folder]') : null;
  const targetItemTile = target && target.closest ? target.closest('[data-lp-id]') : null;
  const targetPage = target && target.closest ? target.closest('[data-lp-page]') : null;
  const pageIndex = targetPage ? Number(targetPage.dataset.lpPage) || 0 : aquaLaunchpadLayout.page;
  const sourceToken = drag.sourceToken;
  if(!targetDrawer && !targetFolderTile && (!targetItemTile || targetItemTile === drag.sourceElement) && drag.previewTargetToken){
    commitAquaLaunchpadPreview(drag);
    return;
  }

  if(targetDrawer){
    const folderId = targetDrawer.dataset.lpFolderDrawer;
    const targetChild = targetItemTile && targetItemTile.dataset.lpFolderParent === folderId ? targetItemTile.dataset.lpId : '';
    if(drag.folderParent === folderId){
      if(targetChild) reorderAquaLaunchpadFolderItem(drag.id, folderId, targetChild, getAquaLaunchpadDropSide(targetItemTile, x, y) === true);
      else commitAquaLaunchpadPreview(drag);
    } else {
      moveAquaLaunchpadItemToFolder(drag.id, drag.folderParent || '', folderId);
    }
    return;
  }

  if(targetFolderTile){
    const folderId = targetFolderTile.dataset.lpFolder;
    if(drag.folderParent || !sourceToken.startsWith('folder:')){
      moveAquaLaunchpadItemToFolder(drag.id, drag.folderParent || '', folderId);
    } else {
      reorderAquaLaunchpadRootToken(sourceToken, getAquaLaunchpadFolderToken(folderId), pageIndex, getAquaLaunchpadDropSide(targetFolderTile, x, y) === true);
    }
    return;
  }

  if(targetItemTile){
    const targetId = targetItemTile.dataset.lpId;
    if(targetItemTile.dataset.lpFolderParent){
      if(drag.folderParent === targetItemTile.dataset.lpFolderParent){
        reorderAquaLaunchpadFolderItem(drag.id, drag.folderParent, targetId, getAquaLaunchpadDropSide(targetItemTile, x, y) === true);
      } else {
        moveAquaLaunchpadItemToFolder(drag.id, drag.folderParent || '', targetItemTile.dataset.lpFolderParent);
      }
    } else if(drag.folderParent || !sourceToken.startsWith('folder:')){
      const side = getAquaLaunchpadDropSide(targetItemTile, x, y);
      const overlapsTargetIcon = doesAquaLaunchpadDragOverlapTileIcon(drag, targetItemTile, x, y);
      if(!drag.folderParent && !overlapsTargetIcon && side !== null){
        if(!commitAquaLaunchpadPreview(drag)) reorderAquaLaunchpadRootToken(sourceToken, targetId, pageIndex, side);
      } else {
        createAquaLaunchpadFolder(drag.id, targetId, drag.folderParent || '');
      }
    } else {
      reorderAquaLaunchpadRootToken(sourceToken, targetId, pageIndex, getAquaLaunchpadDropSide(targetItemTile, x, y) === true);
    }
    return;
  }

  const pageMain = target && target.closest ? target.closest('.aqua-launchpad-page-main') : null;
  if(pageMain){
    const token = drag.folderParent ? drag.id : sourceToken;
    if(drag.folderParent){
      removeAquaLaunchpadItemFromSource(drag);
      aquaLaunchpadLayout.order.splice(Math.min(aquaLaunchpadLayout.order.length, (pageIndex + 1) * getAquaLaunchpadPageCapacity()), 0, drag.id);
      aquaLaunchpadLayout.page = pageIndex;
      drag.folderParent = '';
      drag.sourceToken = drag.id;
      syncAquaLaunchpadDragPreviewToLayout();
      saveAquaLaunchpadLayout();
      renderAquaLaunchpad();
    } else if(drag.previewTargetToken){
      commitAquaLaunchpadPreview(drag);
    } else {
      reorderAquaLaunchpadRootToken(token, '', pageIndex);
    }
  }
}

function bindAquaLaunchpadEvents(root){
  root.addEventListener('click', event=>{
    if(Date.now() < aquaLaunchpadSuppressClickUntil){
      const clickedTile = event.target.closest('[data-lp-id]');
      const clickedFolder = event.target.closest('[data-lp-folder]');
      if((clickedTile && aquaLaunchpadSuppressClickIds.has(clickedTile.dataset.lpId)) ||
        (clickedFolder && aquaLaunchpadSuppressClickFolderIds.has(clickedFolder.dataset.lpFolder))){
        aquaLaunchpadSuppressClickIds.clear();
        aquaLaunchpadSuppressClickFolderIds.clear();
        aquaLaunchpadSuppressClickUntil = 0;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    } else {
      aquaLaunchpadSuppressClickIds.clear();
      aquaLaunchpadSuppressClickFolderIds.clear();
    }
    if(event.detail > 0 && Date.now() < aquaLaunchpadSuppressBackgroundClickUntil){
      aquaLaunchpadSuppressBackgroundClickUntil = 0;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const target = event.target;
    const pageButton = target.closest('[data-lp-page-go]');
    if(pageButton){
      setAquaLaunchpadPage(pageButton.dataset.lpPageGo);
      if(aquaLaunchpadLayout?.openFolderId) closeAquaLaunchpadFolder();
      aquaLaunchpadRoot.querySelector(`[data-lp-page-go="${aquaLaunchpadLayout.page}"]`)?.focus({ preventScroll:true });
      return;
    }
    if(aquaLaunchpadLayout?.openFolderId){
      const openFolderId = aquaLaunchpadLayout.openFolderId;
      const drawer = target.closest('[data-lp-folder-drawer]');
      const folderTrigger = target.closest('[data-lp-folder]');
      const clickedInsideDrawer = drawer?.dataset.lpFolderDrawer === openFolderId;
      const clickedOpenFolder = folderTrigger?.dataset.lpFolder === openFolderId;
      if(!clickedInsideDrawer && !clickedOpenFolder){
        closeAquaLaunchpadFolder(openFolderId);
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    const renameButton = target.closest('[data-lp-folder-edit]');
    if(renameButton){
      aquaLaunchpadEditingFolderId = renameButton.dataset.lpFolderEdit;
      renderAquaLaunchpad();
      const input = aquaLaunchpadRoot.querySelector(`[data-lp-folder-name="${aquaLaunchpadEditingFolderId}"]`);
      input?.focus({ preventScroll:true });
      input?.select();
      return;
    }
    const folderButton = target.closest('[data-lp-folder]');
    if(folderButton){
      const id = folderButton.dataset.lpFolder;
      if(aquaLaunchpadLayout.openFolderId === id) closeAquaLaunchpadFolder(id);
      else {
        aquaLaunchpadLayout.openFolderId = id;
        saveAquaLaunchpadLayout();
        renderAquaLaunchpad();
      }
      aquaLaunchpadEditingFolderId = '';
      return;
    }
    const itemButton = target.closest('[data-lp-id]');
    if(itemButton){
      const entry = getAquaLaunchpadEntry(itemButton.dataset.lpId);
      if(!entry) return;
      closeAquaLaunchpad();
      if(entry.kind === 'game'){
        if(entry.id !== 'dope-skate' && getAppById('games')) openApp('games', { sourceEl:itemButton });
        openGameFromHub(entry.id);
      }
      else openApp(entry.id, { sourceEl:itemButton });
      return;
    }
    if(!target.closest('button, input, textarea, [contenteditable="true"], .aqua-launchpad-folder-drawer, .aqua-launchpad-pages')){
      closeAquaLaunchpad();
    }
  });

  root.addEventListener('input', event=>{
    const input = event.target.closest('[data-lp-folder-name]');
    if(!input || !aquaLaunchpadLayout) return;
    const folder = getAquaLaunchpadFolder(input.dataset.lpFolderName);
    if(!folder) return;
    folder.name = input.value.trim().slice(0, 32) || getAquaLaunchpadText('folder');
    saveAquaLaunchpadLayout();
  });

  root.addEventListener('focusout', event=>{
    const input = event.target.closest('[data-lp-folder-name]');
    if(!input || !aquaLaunchpadLayout) return;
    const folder = getAquaLaunchpadFolder(input.dataset.lpFolderName);
    if(!folder) return;
    folder.name = input.value.trim().slice(0, 32) || getAquaLaunchpadText('folder');
    aquaLaunchpadEditingFolderId = '';
    saveAquaLaunchpadLayout();
    renderAquaLaunchpad();
  });

  root.addEventListener('keydown', event=>{
    if(event.key === 'Escape'){
      event.preventDefault();
      event.stopPropagation();
      if(aquaLaunchpadLayout?.openFolderId){
        closeAquaLaunchpadFolder();
        root.querySelector('.aqua-launchpad-panel')?.focus({ preventScroll:true });
        return;
      }
      closeAquaLaunchpad();
      return;
    }
    if(event.key === 'Enter' && event.target.matches('[data-lp-folder-name]')){
      event.preventDefault();
      event.target.blur();
      return;
    }
    if(event.target.matches('input, textarea, [contenteditable="true"]')) return;
    if(event.key === 'ArrowLeft' || event.key === 'ArrowRight'){
      event.preventDefault();
      event.stopPropagation();
      setAquaLaunchpadPage(aquaLaunchpadLayout.page + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });

  root.addEventListener('wheel', event=>{
    if(Math.abs(event.deltaX) < 18 || Math.abs(event.deltaX) < Math.abs(event.deltaY)) return;
    event.preventDefault();
    setAquaLaunchpadPage(aquaLaunchpadLayout.page + (event.deltaX > 0 ? 1 : -1));
  }, { passive:false });

  root.addEventListener('dragstart', event=>{
    event.preventDefault();
  });

  root.addEventListener('pointerdown', event=>{
    if(!isAquaLaunchpadThemeActive() || event.button !== 0) return;
    aquaLaunchpadSuppressClickUntil = 0;
    aquaLaunchpadSuppressBackgroundClickUntil = 0;
    aquaLaunchpadSuppressClickIds.clear();
    aquaLaunchpadSuppressClickFolderIds.clear();
    const tile = event.target.closest('[data-lp-id], [data-lp-folder]');
    if(tile){
      if(event.target.closest('input')) return;
      if(aquaLaunchpadLayout?.openFolderId && tile.dataset.lpFolderParent !== aquaLaunchpadLayout.openFolderId){
        const openFolderId = aquaLaunchpadLayout.openFolderId;
        aquaLaunchpadFolderClosePointerId = event.pointerId;
        aquaLaunchpadSuppressBackgroundClickUntil = Number.MAX_SAFE_INTEGER;
        event.preventDefault();
        closeAquaLaunchpadFolder(openFolderId, false);
        return;
      }
      event.preventDefault();
      const isFolder = tile.hasAttribute('data-lp-folder');
      const id = isFolder ? '' : tile.dataset.lpId;
      const folderId = isFolder ? tile.dataset.lpFolder : '';
      const folderParent = !isFolder ? tile.dataset.lpFolderParent || '' : '';
      const sourceToken = isFolder ? getAquaLaunchpadFolderToken(folderId) : id;
      tile.classList.add('is-held');
      aquaLaunchpadDrag = {
        pointerId:event.pointerId,
        pointerType:event.pointerType,
        startX:event.clientX,
        startY:event.clientY,
        lastX:event.clientX,
        lastY:event.clientY,
        id,
        folderId,
        folderParent,
        sourceToken,
        sourceElement:tile,
        baseRootOrder:aquaLaunchpadLayout.order.slice(),
        baseFolderItems:folderParent ? (getAquaLaunchpadFolder(folderParent)?.items || []).slice() : null,
        previewRootOrder:aquaLaunchpadLayout.order.slice(),
        previewFolderItems:folderParent ? (getAquaLaunchpadFolder(folderParent)?.items || []).slice() : null,
        active:false,
        holdTimer:null,
        previewTargetKey:'',
        previewTargetToken:'',
        previewFolderParent:'',
        previewAfter:false,
        previewPage:0,
      };
      if(event.pointerType === 'touch'){
        aquaLaunchpadDrag.holdTimer = window.setTimeout(()=>startAquaLaunchpadDrag(aquaLaunchpadDrag?.lastX ?? event.clientX, aquaLaunchpadDrag?.lastY ?? event.clientY), 300);
      }
      return;
    }
    const pageMain = event.target.closest('.aqua-launchpad-page-main');
    if(pageMain){
      aquaLaunchpadSwipe = { pointerId:event.pointerId, pointerType:event.pointerType, startX:event.clientX, startY:event.clientY, page: aquaLaunchpadLayout.page };
    }
  });

  document.addEventListener('pointermove', event=>{
    if(aquaLaunchpadDrag && event.pointerId === aquaLaunchpadDrag.pointerId){
      const drag = aquaLaunchpadDrag;
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if(!drag.active && drag.pointerType === 'touch' && Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 1.35){
        if(drag.holdTimer) clearTimeout(drag.holdTimer);
        event.preventDefault();
        setAquaLaunchpadPage(aquaLaunchpadLayout.page + (dx < 0 ? 1 : -1));
        aquaLaunchpadSuppressClickUntil = Date.now() + 450;
        aquaLaunchpadSuppressBackgroundClickUntil = Date.now() + 180;
        if(drag.id) aquaLaunchpadSuppressClickIds.add(drag.id);
        if(drag.folderId) aquaLaunchpadSuppressClickFolderIds.add(drag.folderId);
        drag.sourceElement?.classList.remove('is-held');
        aquaLaunchpadDrag = null;
        return;
      }
      if(!drag.active && drag.pointerType !== 'touch' && Math.hypot(dx, dy) > 8){
        if(drag.holdTimer) clearTimeout(drag.holdTimer);
        event.preventDefault();
        startAquaLaunchpadDrag(event.clientX, event.clientY);
      }
      if(drag.active){
        event.preventDefault();
        updateAquaLaunchpadDragPosition(event.clientX, event.clientY);
        updateAquaLaunchpadFolderLeaveTimer(drag);
        const direction = event.clientX < 48 ? -1 : (event.clientX > window.innerWidth - 48 ? 1 : 0);
        if(direction && direction !== aquaLaunchpadEdgeDirection){
          if(aquaLaunchpadEdgeTimer) clearTimeout(aquaLaunchpadEdgeTimer);
          aquaLaunchpadEdgeTimer = null;
          aquaLaunchpadEdgeDirection = direction;
        }
        if(direction && !aquaLaunchpadEdgeTimer){
          const activePage = aquaLaunchpadLayout.page;
          aquaLaunchpadEdgeTimer = window.setTimeout(()=>{
            aquaLaunchpadEdgeTimer = null;
            aquaLaunchpadEdgeDirection = 0;
            if(aquaLaunchpadDrag && aquaLaunchpadDrag.active && aquaLaunchpadLayout.page === activePage){
              setAquaLaunchpadPage(activePage + direction);
            }
          }, 450);
        } else if(!direction && aquaLaunchpadEdgeTimer){
          clearTimeout(aquaLaunchpadEdgeTimer);
          aquaLaunchpadEdgeTimer = null;
          aquaLaunchpadEdgeDirection = 0;
        }
      }
      return;
    }
    if(aquaLaunchpadSwipe && event.pointerId === aquaLaunchpadSwipe.pointerId){
      const dx = event.clientX - aquaLaunchpadSwipe.startX;
      const dy = event.clientY - aquaLaunchpadSwipe.startY;
      if(Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) event.preventDefault();
    }
  }, { passive:false });

  document.addEventListener('pointerup', event=>{
    if(aquaLaunchpadFolderClosePointerId === event.pointerId){
      aquaLaunchpadFolderClosePointerId = null;
      aquaLaunchpadSuppressBackgroundClickUntil = Date.now() + 500;
    }
    if(aquaLaunchpadDrag && event.pointerId === aquaLaunchpadDrag.pointerId){
      const drag = aquaLaunchpadDrag;
      if(drag.active){
        const target = document.elementFromPoint(event.clientX, event.clientY);
        const dropTile = target && target.closest ? target.closest('[data-lp-id]') : null;
        const dropFolder = target && target.closest ? target.closest('[data-lp-folder]') : null;
        commitAquaLaunchpadDrop(drag, target, event.clientX, event.clientY);
        renderAquaLaunchpad();
        aquaLaunchpadSuppressClickUntil = Date.now() + 450;
        if(drag.id) aquaLaunchpadSuppressClickIds.add(drag.id);
        if(drag.folderId) aquaLaunchpadSuppressClickFolderIds.add(drag.folderId);
        if(dropTile) aquaLaunchpadSuppressClickIds.add(dropTile.dataset.lpId);
        if(dropFolder) aquaLaunchpadSuppressClickFolderIds.add(dropFolder.dataset.lpFolder);
      }
      clearAquaLaunchpadDragState();
      return;
    }
    if(aquaLaunchpadSwipe && event.pointerId === aquaLaunchpadSwipe.pointerId){
      const swipe = aquaLaunchpadSwipe;
      const dx = event.clientX - swipe.startX;
      const dy = event.clientY - swipe.startY;
      if(Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2){
        setAquaLaunchpadPage(swipe.page + (dx < 0 ? 1 : -1));
        aquaLaunchpadSuppressClickUntil = Date.now() + 300;
        aquaLaunchpadSuppressBackgroundClickUntil = Date.now() + 180;
      }
      aquaLaunchpadSwipe = null;
    }
    if(aquaLaunchpadDrag && event.pointerId === aquaLaunchpadDrag.pointerId){
      if(aquaLaunchpadDrag.holdTimer) clearTimeout(aquaLaunchpadDrag.holdTimer);
      aquaLaunchpadDrag = null;
    }
  });

  document.addEventListener('pointercancel', event=>{
    if(aquaLaunchpadFolderClosePointerId === event.pointerId){
      aquaLaunchpadFolderClosePointerId = null;
      aquaLaunchpadSuppressBackgroundClickUntil = 0;
    }
    if((aquaLaunchpadDrag && event.pointerId === aquaLaunchpadDrag.pointerId) ||
      (aquaLaunchpadSwipe && event.pointerId === aquaLaunchpadSwipe.pointerId)){
      clearAquaLaunchpadDragState();
      if(aquaLaunchpadRoot && !aquaLaunchpadRoot.hidden) renderAquaLaunchpad();
    }
  });
}

window.addEventListener('resize', ()=>{
  if(aquaLaunchpadRoot && !aquaLaunchpadRoot.hidden) renderAquaLaunchpad();
}, { passive:true });
