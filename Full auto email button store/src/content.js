// =============== datone content.js (MERGED: AUTO-SEND + SIDEBAR UI + NAV) ===============

const q = (r, s) => r?.querySelector(s) || null;
const txt = (el) => el?.innerText?.trim().replace(/\s+/g, ' ') || '';

function waitForElement(selector, timeout = 2000, parent = document) {
    return new Promise((resolve) => {
        const interval = 50;
        let elapsed = 0;

        const timer = setInterval(() => {
            const element = q(parent, selector);
            if (element) {
                clearInterval(timer);
                resolve(element);
            }
            elapsed += interval;
            if (elapsed >= timeout) {
                clearInterval(timer);
                resolve(null);
            }
        }, interval);
    });
}

console.log('DAT Power Tools: READY');

// ---- 1. CONFIG ----
const DEFAULTS = {
  tmplSubject: '{{origin}} to {{destination}} for ({{pickupDate}}{{#if referenceId}} | Ref {{referenceId}}{{/if}})',
  tmplBody: `Hello,\n\nCould you please share more information about this load?\nThanks!`,
  autoSendEnabled: false,
  blockAiEmails: true,
  staticButtons: false,
  sidebarCloserEnabled: false, // New feature default
  autoSendLimit: 3,
  autoSendDelaySec: 3,
  blockedEmails: [],
  buttonsEnabled: true,
  dragTabsEnabled: true,
  disableRealTimeByDefault: false,
};

// SVG ICONS
const ICONS = {
    send: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>`,
    block: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11H7v-2h10v2z"/></svg>`,
    unblock: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>`,
    ai: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 3c3.31 0 6 2.69 6 6 0 2.29-1.29 4.29-3.18 5.33l1.82 5.08c.19.53-.2 1.09-.77 1.09H14v2h-4v-2H7.13c-.56 0-.96-.56-.77-1.09l1.82-5.08C6.29 13.29 5 11.29 5 9c0-3.31 2.69-6 6-6m0-2C7.58 1 3.13 5.39 3 10.74c-.01 2.62 1.05 5.01 2.81 6.78L4.38 21.6c-.39 1.09.41 2.4 1.57 2.4h12.11c1.16 0 1.96-1.31 1.57-2.4l-1.44-4.08C19.95 15.75 21.01 13.36 21 10.74 20.87 5.39 16.42 1 11 1zM9 9v2h2V9H9zm4 0v2h2V9h-2z"/></svg>`,
    // Sidebar icons
    menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>`
};

let CONFIG = { ...DEFAULTS };

// ---- 2. INIT ----
(async function init() {
  const st = await chrome.storage.local.get(null);
  Object.assign(CONFIG, DEFAULTS, st);

  // If the entire extension is disabled, do nothing.
  if (!CONFIG.buttonsEnabled) {
    console.log('DAT Power Tools: Main switch is OFF.');
    return;
  }

  if (!Array.isArray(CONFIG.blockedEmails)) CONFIG.blockedEmails = [];
  
  updateGlobalStyle();
  SidebarManager.init(); // Init Sidebar Logic
  AutoSendManager.init(st); // Init Auto-Send Logic
  // TabDragManager is initialized via the observer to ensure elements exist.
  
  
  scanFullPage();
  startSmartObserver();
})();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;

  // Handle the master switch separately. A reload is the cleanest way.
  if (changes.buttonsEnabled) {
    window.location.reload();
    return;
  }

  for (const k of Object.keys(DEFAULTS)) { if (changes[k]) CONFIG[k] = changes[k].newValue; }
  if (!CONFIG.buttonsEnabled) return; // Don't process other changes if disabled.
  
  if (changes.staticButtons) updateGlobalStyle();
  if (changes.sidebarCloserEnabled) SidebarManager.update(); // Update sidebar on toggle
  AutoSendManager.handleStorageChange(changes);
});

function updateGlobalStyle() {
    // 1. Static buttons
    if (CONFIG.staticButtons) document.body.classList.add('dat-mode-always-visible');
    else document.body.classList.remove('dat-mode-always-visible');
}

// =========================================================================
// ======================= REAL-TIME TOGGLE LOGIC ========================
// =========================================================================
async function handleRealTimeToggle() {
    if (!CONFIG.disableRealTimeByDefault) return;

    const activeTabBody = q(document, 'mat-tab-body.mat-tab-body-active');
    if (!activeTabBody) return;

    const menuTrigger = q(activeTabBody, '[data-test="search-options-button"]');
    // If no trigger or already handled for this tab view, exit.
    if (!menuTrigger || activeTabBody.dataset.datRealtimeHandled === 'true') {
        return;
    }

    // Mark this tab as handled for this view. It will be reset on a new search.
    activeTabBody.dataset.datRealtimeHandled = 'true';
    console.log('DAT Power Tools: Running Real-time Toggle Check.');

    // Function to actually toggle the slider state and dispatch event
    const performToggle = async (targetSlider, isMenuAlreadyOpen) => {
        if (targetSlider.classList.contains('mat-checked')) {
            const inputElement = q(targetSlider, 'input[type="checkbox"]');
            if (inputElement) {
                inputElement.checked = false;
                inputElement.dispatchEvent(new Event('change', { bubbles: true }));
                console.log('DAT Power Tools: Disabling "Real-time" toggle.');
                // A small delay to allow Angular to process the change and for visual feedback
                await new Promise(r => setTimeout(r, 400));
            }
        } else {
            console.log('DAT Power Tools: "Real-time" toggle is already off. No action needed.');
            menuTrigger.click();
        }
    };
    

    // First, check if the menu is already open and the slider is visible
    let slider = q(document, '.real-time-slider mat-slide-toggle');
    if (slider && slider.offsetParent !== null) { // offsetParent is a good check for visibility
        await performToggle(slider, true);
    }

    // If not visible, open the menu, perform the check, and then close it.
    menuTrigger.click();

    const menuPanel = await waitForElement('.mat-menu-panel[role="menu"]', 1000);
    if (!menuPanel) {
        console.log('DAT Power Tools: Menu panel did not appear. Aborting.');
        // If menu didn't appear, try to close any potential backdrop that might have opened.
        const backdrop = q(document, '.cdk-overlay-backdrop');
        if (backdrop) backdrop.click();
        return;
    }

    await performToggle(await waitForElement('.real-time-slider mat-slide-toggle', 500, menuPanel), false);
}

// =========================================================================
// ======================= PROGRESS BAR WAITER ===========================
// =========================================================================
function waitForProgressBarToFinish(tabBody) {
    const progressBar = q(tabBody, 'mat-progress-bar');

    // This function is the final step, ensuring the UI is ready for interaction.
    const runToggleCheckWhenReady = () => {
        // We wait for the first result row to appear as the definitive sign
        // that the data is loaded and rendered.
        waitForElement('.row-container', 8000, tabBody).then(firstRow => {
            if (firstRow) {
                console.log('DAT Power Tools: First result row detected. Running toggle check.');
                // A minimal delay can still help prevent ultra-fast race conditions with Angular's final updates.
                setTimeout(handleRealTimeToggle, 100);
            } else {
                console.log('DAT Power Tools: Timed out waiting for result row. Forcing toggle check.');
                handleRealTimeToggle(); // Run it anyway as a fallback.
            }
        });
    };

    // Case 1: No progress bar is visible. The content might be there already or loading without a bar.
    if (!progressBar || progressBar.style.display === 'none') {
        console.log('DAT Power Tools: Progress bar not active. Waiting for result rows.');
        runToggleCheckWhenReady();
        return;
    }

    // Case 2: Progress bar is active. We observe it until it disappears.
    console.log('DAT Power Tools: Progress bar detected. Waiting for it to finish.');
    let disconnected = false;
    const observer = new MutationObserver(() => {
        if (progressBar.style.display === 'none') {
            if (disconnected) return; // Prevent multiple triggers
            disconnected = true;
            observer.disconnect();
            console.log('DAT Power Tools: Progress bar finished. Now waiting for result rows.');
            runToggleCheckWhenReady(); // The next step is to wait for the content.
        }
    });

    observer.observe(progressBar, { attributes: true, attributeFilter: ['style'] });

    // Fallback timeout in case the observer gets stuck.
    setTimeout(() => {
        if (!disconnected) {
             observer.disconnect();
             console.log('DAT Power Tools: Progress bar observer timed out. Proceeding to wait for rows.');
             runToggleCheckWhenReady();
        }
    }, 500); // 8-second timeout
}
// =========================================================================
// ========================= SIDEBAR MANAGER LOGIC =========================
// =========================================================================
const SidebarManager = {
    sidebarHidden: true,
    sidebarWidth: 212,
    btnId: 'dat-toggle-btn',

    init() {
        this.createButton();
        this.update();
        // Слушаем изменения истории (SPA навигация)
        window.addEventListener('popstate', () => setTimeout(() => this.updateState(), 500));
    },

    createButton() {
        if (document.getElementById(this.btnId)) return;
        const btn = document.createElement('div');
        btn.id = this.btnId;
        btn.innerHTML = ICONS.menu;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggle();
        });
        document.body.appendChild(btn);
    },

    update() {
        if (CONFIG.sidebarCloserEnabled) {
            document.body.classList.add('dat-sidebar-enabled');
            this.sidebarHidden = true; // При включении всегда скрываем сначала
            this.updateState();
        } else {
            document.body.classList.remove('dat-sidebar-enabled');
            this.resetToNormal();
        }
    },

    toggle() {
        this.sidebarHidden = !this.sidebarHidden;
        this.updateState();
        setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
    },

    getElements() {
        return {
            sidebar: document.querySelector('.mat-drawer.nav-left-nav'),
            content: document.querySelector('.mat-drawer-content'),
            button: document.getElementById(this.btnId)
        };
    },

    updateState() {
        if (!CONFIG.sidebarCloserEnabled) return;

        const { sidebar, content, button } = this.getElements();
        if (!sidebar || !content || !button) return;

        if (this.sidebarHidden) {
            // МЕНЮ СКРЫТО
            sidebar.style.transform = 'translate3d(-100%, 0, 0)';
            sidebar.style.visibility = 'hidden';
            content.style.marginLeft = '0px';
            button.classList.remove('is-open');
            button.innerHTML = ICONS.menu;
        } else {
            // МЕНЮ ОТКРЫТО
            sidebar.style.transform = 'none';
            sidebar.style.visibility = 'visible';
            content.style.marginLeft = `${this.sidebarWidth}px`;
            button.classList.add('is-open');
            button.innerHTML = ICONS.close;
        }
    },

    resetToNormal() {
        // Возвращаем стандартный вид сайта
        const { sidebar, content } = this.getElements();
        if (sidebar) {
            sidebar.style.transform = '';
            sidebar.style.visibility = '';
        }
        if (content) {
            content.style.marginLeft = '';
        }
    },

    // Вызывается обсервером, чтобы держать состояние
    checkDOM() {
        if (!CONFIG.sidebarCloserEnabled) return;
        
        if (!document.getElementById(this.btnId)) {
            this.createButton();
            this.updateState();
        }
        
        const { sidebar } = this.getElements();
        // Если DAT сам решил показать меню, а мы хотим скрыть
        if (sidebar && this.sidebarHidden && sidebar.style.visibility !== 'hidden') {
            this.updateState();
        }
    }
};


// =========================================================================
// ========================== AUTO-SEND MANAGER ============================
// =========================================================================
const AutoSendManager = {
    sentCount: 0,
    sentCache: {},
    emailThrottleCache: {},
    activeProcessingKeys: new Set(),
    SENT_TTL: 12 * 3600 * 1000,
    THROTTLE_MS: 3600 * 1000,

    init(storageData) {
        this.sentCount = storageData.datAutoSentCount || 0;
        this.sentCache = storageData.datoneSentCache || {};
        this.emailThrottleCache = storageData.datEmailThrottleCache || {};
        this._updateCounterHUD();
    },

    handleStorageChange(changes) {
        if (changes.datAutoSentCount) {
            this.sentCount = changes.datAutoSentCount.newValue || 0;
            this._updateCounterHUD();
        }
        if (changes.autoSendEnabled) {
            this._updateCounterHUD();
            if (changes.autoSendEnabled.newValue === true) {
                document.querySelectorAll('.row-container').forEach(row => this.processRow(row));
            }
        }
    },

    async processRow(row) {
        if (!CONFIG.autoSendEnabled) return;

        if (!row || row.dataset.datAutoSent === '1') return;
        row.dataset.datAutoSent = '1';

        const data = parseRowData(row);
        if (!data.email) return;

        if (isLandstar(data)) return;
        if (isAiEmail(data.email)) return;
        if (isUserBlocked(data.email)) return;

        const emailLower = data.email.toLowerCase();
        const uniqueLoadKey = [emailLower, data.origin, data.destination, data.pickupDate].join('|').toLowerCase();

        if (this.activeProcessingKeys.has(uniqueLoadKey)) return;

        const lastSentTime = this.emailThrottleCache[emailLower] || 0;
        if (Date.now() - lastSentTime < this.THROTTLE_MS) return;
        if (this.sentCache[uniqueLoadKey] && (Date.now() - this.sentCache[uniqueLoadKey] < this.SENT_TTL)) return;

        // CRITICAL SECTION: Check limit and reserve a spot synchronously.
        if (this.sentCount >= (parseInt(CONFIG.autoSendLimit) || 3)) {
            this._updateCounterHUD();
            return;
        }
        this.sentCount++; // Reserve a spot

        this.activeProcessingKeys.add(uniqueLoadKey);

        const target = row;

        try {
            const payload = { ...data, today: new Date().toISOString().slice(0, 10) };
            const subject = render(CONFIG.tmplSubject, payload);
            const body = render(CONFIG.tmplBody, payload);
            const html = `<p>${body.replace(/\n/g, '<br/>')}</p>`;

            const resp = await chrome.runtime.sendMessage({ type: 'GMAIL_SEND', to: data.email, subject, text: body, html });
            if (!resp || !resp.ok) throw new Error(resp?.error || 'Auth Error');

            // SUCCESS: Persist the new count and update caches.
            showToast(`Auto-sent: ${data.email}`, true);
            chrome.storage.local.set({ datAutoSentCount: this.sentCount });

            this.sentCache[uniqueLoadKey] = Date.now();
            this.emailThrottleCache[emailLower] = Date.now();
            chrome.storage.local.set({
                datoneSentCache: this.sentCache,
                datEmailThrottleCache: this.emailThrottleCache
            });

            if (target) {
                target.classList.add('dat-sent-success');
                const sendBtn = row.querySelector('.dat-btn-send');
                if (sendBtn) {
                    sendBtn.innerHTML = ICONS.unblock;
                    sendBtn.classList.add('dat-btn-success');
                }
                setTimeout(() => target.classList.remove('dat-sent-success'), 1000);
            }

            await new Promise(r => setTimeout(r, (CONFIG.autoSendDelaySec || 3) * 1000));

        } catch (e) {
            this.sentCount--; // FAILURE: Roll back the reserved spot.
            console.error('Auto-send failed:', e);
            if (target) {
                target.classList.add('dat-sent-error');
                setTimeout(() => target.classList.remove('dat-sent-error'), 1000);
            }
        } finally {
            this.activeProcessingKeys.delete(uniqueLoadKey);
            this._updateCounterHUD(); // Always update the HUD
        }
    },

    _updateCounterHUD() {
        let el = document.getElementById('dat-auto-counter');
        if (!CONFIG.autoSendEnabled) { if (el) el.remove(); return; }
        if (!el) {
            el = document.createElement('div');
            el.id = 'dat-auto-counter';
            Object.assign(el.style, {
                position: 'fixed', bottom: '16px', left: '16px', zIndex: 999999,
                background: '#202124', color: '#e8eaed', padding: '8px 12px',
                borderRadius: '8px', fontSize: '13px', fontFamily: 'sans-serif',
                cursor: 'pointer', border: '1px solid #555'
            });
            el.onclick = () => {
                if (confirm('Reset Counter?')) {
                    this.sentCount = 0;
                    chrome.storage.local.set({ datAutoSentCount: 0 });
                    this._updateCounterHUD();
                }
            };
            document.body.appendChild(el);
        }
        const limit = parseInt(CONFIG.autoSendLimit) || 0;
        el.innerHTML = `🤖 Sent: <b>${this.sentCount}</b> / ${limit}`;
    }
};

// =========================================================================
// ========================== TAB DRAG MANAGER =============================
// =========================================================================
const TabDragManager = {
    TAB_ORDER_KEY: 'datTabOrder',
    tabContainerSelector: '.mat-tab-header .mat-tab-labels',
    tabSelector: '.mat-tab-label:not(.mat-tab-disabled)',

    init() {
        this.applyDraggability();
        this.restoreTabOrder();
    },

    checkDOM() {
        const container = document.querySelector(this.tabContainerSelector);
        if (container && !container.dataset.datTabsDraggable) {
            console.log('DAT Power Tools: Initializing tab drag and drop.');
            container.dataset.datTabsDraggable = 'true';
            this.init();
        }
    },

    getTabs() {
        return Array.from(document.querySelectorAll(this.tabSelector));
    },

    applyDraggability() {
        const tabs = this.getTabs();
        tabs.forEach((tab, index) => {
            // Используем aria-controls для стабильного ID, так как он привязан к панели контента
            const stableId = tab.getAttribute('aria-controls');
            if (stableId) {
                tab.dataset.datTabId = stableId;
            } else if (!tab.dataset.datTabId) {
                // Фоллбэк на случай, если aria-controls отсутствует
                tab.dataset.datTabId = `dat-tab-fallback-${Date.now()}-${index}`;
            }

            if (tab.dataset.datDraggableApplied) return; // Предотвращаем повторное навешивание слушателей
            tab.dataset.datDraggableApplied = 'true';

            tab.setAttribute('draggable', 'true');

            tab.addEventListener('dragstart', this.handleDragStart.bind(this));
            tab.addEventListener('dragend', this.handleDragEnd.bind(this));
            tab.addEventListener('dragover', this.handleDragOver.bind(this));
            tab.addEventListener('drop', this.handleDrop.bind(this));
        });
    },

    handleDragStart(e) {
        e.target.classList.add('dat-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', e.target.dataset.datTabId);
    },

    handleDragEnd(e) {
        e.target.classList.remove('dat-dragging');
    },

    handleDragOver(e) {
        e.preventDefault();
        const draggingTab = document.querySelector('.dat-dragging');
        if (!draggingTab) return;
        
        const overTab = e.target.closest(this.tabSelector);
        if (!overTab || draggingTab === overTab) return;

        const container = overTab.parentNode;
        const afterElement = this._getDragAfterElement(container, e.clientX);
        
        if (afterElement === null) {
            container.appendChild(draggingTab);
        } else {
            container.insertBefore(draggingTab, afterElement);
        }
    },

    _getDragAfterElement(container, x) {
        const draggableElements = [...container.querySelectorAll(`${this.tabSelector}:not(.dat-dragging)`)];
        return draggableElements.reduce((closest, child) => {
            const box = child.getBoundingClientRect();
            const offset = x - box.left - box.width / 2;
            if (offset < 0 && offset > closest.offset) {
                return { offset: offset, element: child };
            } else {
                return closest;
            }
        }, { offset: Number.NEGATIVE_INFINITY }).element;
    },

    handleDrop(e) {
        e.preventDefault();
        this.saveTabOrder();
    },

    async saveTabOrder() {
        const tabs = this.getTabs();
        const newOrder = tabs.map(tab => tab.dataset.datTabId).filter(Boolean);
        if (newOrder.length > 0) {
            await chrome.storage.local.set({ [this.TAB_ORDER_KEY]: newOrder });
        }
    },

    async restoreTabOrder() {
        const result = await chrome.storage.local.get(this.TAB_ORDER_KEY);
        const savedOrder = result[this.TAB_ORDER_KEY];

        const container = document.querySelector(this.tabContainerSelector);
        if (!container) return;

        // Убедимся, что у всех вкладок есть ID перед восстановлением порядка
        this.getTabs().forEach((tab, index) => {
            if (!tab.dataset.datTabId) {
                const stableId = tab.getAttribute('aria-controls');
                if (stableId) {
                    tab.dataset.datTabId = stableId;
                } else {
                    tab.dataset.datTabId = `dat-tab-fallback-${Date.now()}-${index}`;
                }
            }
        });

        if (!savedOrder || !Array.isArray(savedOrder)) {
            this.saveTabOrder(); // Сохраняем начальный порядок, если его нет
            return;
        }

        const tabsMap = new Map(this.getTabs().map(tab => [tab.dataset.datTabId, tab]));
        const orderedTabs = [];

        // Собираем вкладки в сохраненном порядке
        savedOrder.forEach(tabId => {
            if (tabsMap.has(tabId)) {
                orderedTabs.push(tabsMap.get(tabId));
                tabsMap.delete(tabId);
            }
        });
        // Добавляем новые вкладки (которых не было в сохраненном порядке) в конец
        tabsMap.forEach(tabElement => orderedTabs.push(tabElement));
        // Перемещаем вкладки в контейнере в соответствии с новым порядком
        orderedTabs.forEach(tabElement => container.appendChild(tabElement));

        // ИСПРАВЛЕНИЕ: Перемещаем кнопки управления ("Add", "Close All") обратно в конец контейнера
        const controlElements = Array.from(container.children).filter(el => !el.matches(this.tabSelector));
        controlElements.forEach(el => container.appendChild(el));

        if (tabsMap.size > 0) this.saveTabOrder(); // Сохраняем порядок, если были добавлены новые вкладки
    }
};

// =========================================================================
// ========================== AUTO-SEND LOGIC ==============================
// =========================================================================

// ---- HELPERS ----
function render(str, data) {
  if (!str) return '';
  str = str.replace(/\{\{#if\s+([\w]+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, key, block) => (data[key] ? block : ''));
  return str.replace(/\{\{\s*([\w]+)\s*\}\}/g, (_, key) => (data[key] ?? ''));
}
function showToast(message, ok = true) {
  const bg = ok ? '#0f6f28' : '#a01e1e';
  const t = document.createElement('div');
  t.textContent = message;
  Object.assign(t.style, {
    position: 'fixed', zIndex: 999999, right: '16px', bottom: '16px',
    padding: '8px 12px', borderRadius: '6px', background: bg,
    color: '#fff', fontSize: '12px', boxShadow: '0 4px 10px rgba(0,0,0,.3)',
    pointerEvents: 'none', transition: 'opacity .3s', opacity: '0', transform: 'translateY(10px)'
  });
  document.body.appendChild(t);
  requestAnimationFrame(() => { t.style.opacity = '1'; t.style.transform = 'translateY(0)'; });
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3000);
}

// ---- PARSING ----
function isLandstar(data) { return (data.company||'').toLowerCase().includes('landstar') || (data.email||'').toLowerCase().includes('@landstar'); }
function isAiEmail(email) { return CONFIG.blockAiEmails && email && (/@.*\.ai\b/.test(email.toLowerCase()) || /^ai@/.test(email.toLowerCase())); }
function isUserBlocked(email) { return email && CONFIG.blockedEmails.includes(email.toLowerCase()); }

function parseRowData(row) {
  const find = (sel, root = row) => txt(q(root, sel));
  const mainContext = row.closest('.row-container') || row.closest('dat-load-details') || row;

  let origin = '', destination = '';
  const cities = mainContext.querySelectorAll('.city-state-container, .trip-place [data-original]');
  if(cities.length >= 2) { 
      origin = cities[0].getAttribute('data-original') || txt(cities[0]); 
      destination = cities[1].getAttribute('data-original') || txt(cities[1]); 
  }

  const pickupDate = find('.cell-timing .timing-container, .date, .pickup-date', mainContext);
  const company = find('[data-test="load-company-cell"], .company-name, .company-details', mainContext);
  
  const emailLink = q(row, 'a[href^="mailto:"]') || row.closest('a[href^="mailto:"]');
  const email = emailLink ? txt(emailLink).replace(/^mailto:/i, '').trim() : '';
  
  let referenceId = '';
  const eqData = mainContext.querySelector('.equipment-data');
  if (eqData) {
      const items = eqData.querySelectorAll('.data-item');
      if (items.length) referenceId = txt(items[items.length - 1]).replace(/^[-–—\s]+$/, '') || '';
  }

  return { origin, destination, pickupDate, company, email, trailer: '', referenceId, phone: '' };
}

function getHighlightTarget(element) {
    const leftContact = element.closest('.contacts__email');
    if (leftContact) return leftContact;
    const companyCell = element.closest('.cell-company');
    if (companyCell) return companyCell;
    return element.closest('.dat-hover-wrapper');
}

// ---- ACTIONS (Manual) ----
async function performSend(btn) {
  const wrapper = btn.closest('.dat-hover-wrapper');
  if (!wrapper) return;
  const data = parseRowData(wrapper);
  
  if (isLandstar(data)) { 
      showToast('Landstar Blocked 🛑', false); 
      return; 
  }

  if (!data.email) { showToast('No email', false); return; }
  
  const row = btn.closest('.row-container');
  const target = row || getHighlightTarget(btn);
  const originalHTML = btn.innerHTML;
  btn.innerHTML = '<span style="font-size:18px">...</span>';
  
  const container = btn.closest('.dat-action-container');
  if(container) container.style.opacity = '1';

  try {
    const payload = { ...data, today: new Date().toISOString().slice(0, 10) };
    const body = render(CONFIG.tmplBody, payload);
    const subject = render(CONFIG.tmplSubject, payload);
    const html = `<p>${body.replace(/\n/g, '<br/>')}</p>`;
    const resp = await chrome.runtime.sendMessage({ type: 'GMAIL_SEND', to: data.email, subject, text: body, html });
    if (!resp || !resp.ok) throw new Error(resp?.error || 'Error');

    showToast('Sent ✅', true);
    btn.innerHTML = ICONS.unblock; 
    btn.classList.add('dat-btn-success');
    
    if (target) {
        target.classList.add('dat-sent-success');
        target.classList.remove('dat-sent-error');
        setTimeout(() => target.classList.remove('dat-sent-success'), 1000);
    }
  } catch (e) {
    showToast('Failed ❌', false);
    btn.innerHTML = '<span style="color:white; font-weight:bold">✕</span>';
    btn.classList.add('dat-btn-error');
    if (target) {
        target.classList.add('dat-sent-error');
        target.classList.remove('dat-sent-success');
    }
    setTimeout(() => { btn.innerHTML = originalHTML; btn.classList.remove('dat-btn-error'); if(target) target.classList.remove('dat-sent-error'); }, 1000);
  } finally {
    setTimeout(() => { if(container) container.style.opacity = ''; }, 1000);
  }
}

async function performBlock(btn) {
    const wrapper = btn.closest('.dat-hover-wrapper');
    const data = parseRowData(wrapper);
    if (!data.email || !confirm(`Block ${data.email}?`)) return;
    const lower = data.email.toLowerCase();
    if (!CONFIG.blockedEmails.includes(lower)) {
        CONFIG.blockedEmails.push(lower);
        await chrome.storage.local.set({ blockedEmails: CONFIG.blockedEmails });
    }
    showToast('Blocked 🛑', true);
    refreshAllButtonsForEmail(lower);
}

async function performUnblock(btn) {
    const wrapper = btn.closest('.dat-hover-wrapper');
    const data = parseRowData(wrapper);
    if (!data.email || !confirm(`Unblock ${data.email}?`)) return;
    CONFIG.blockedEmails = CONFIG.blockedEmails.filter(x => x !== data.email.toLowerCase());
    await chrome.storage.local.set({ blockedEmails: CONFIG.blockedEmails });
    showToast('Unblocked', true);
    refreshAllButtonsForEmail(data.email.toLowerCase());
}

function refreshAllButtonsForEmail(email) {
    const containersToRefresh = new Set();
    document.querySelectorAll(`a[href*="${email}"]`).forEach(link => {
        const injectedContainer = link.closest('[data-dat-btn-injected]');
        if (injectedContainer) {
            injectedContainer.removeAttribute('data-dat-btn-injected');
            const btns = injectedContainer.querySelector('.dat-action-container');
            if(btns) btns.remove();
            const row = link.closest('.row-container');
            if (row) row.classList.remove('dat-sent-success', 'dat-sent-error');

            const target = getHighlightTarget(link);
            if (target) target.classList.remove('dat-sent-success', 'dat-sent-error', 'dat-blocked-state');

            containersToRefresh.add(injectedContainer);
        }
    });
    containersToRefresh.forEach(container => injectButtons(container));
}

// ---- INJECTION ----
function injectButtons(container) {
  if (!container || container.nodeType !== 1) return;
  const emailLink = container.tagName === 'A' ? container : q(container, 'a[href^="mailto:"]');
  if (!emailLink) return;

  // Per user request, do not inject buttons into the right-side company details panel.
  if (emailLink.closest('.company-data-container')) {
    return;
  }

  const email = txt(emailLink).replace(/^mailto:/i, '').trim();
  if (!email) return;

  const parent = emailLink.parentNode;
  if (parent.classList.contains('dat-hover-wrapper') && parent.querySelector('.dat-action-container')) {
      return; 
  }
  
  if (container.dataset.datBtnInjected === '1') return;
  container.dataset.datBtnInjected = '1';

  parent.classList.add('dat-hover-wrapper');

  const isLeftContact = emailLink.closest('.contacts__email');
  const isDetailsView = emailLink.closest('dat-load-details');

  if (isDetailsView || isLeftContact) {
      parent.classList.add('dat-static-view');
  }
  
  const fullRow = container.closest('.row-container') || container.closest('dat-load-details') || container;
  const dataToCheck = parseRowData(fullRow);

  const isBlocked = isUserBlocked(email) || isLandstar(dataToCheck);
  const target = getHighlightTarget(emailLink);
  if (isBlocked && target) target.classList.add('dat-blocked-state');

  const span = document.createElement('span');
  span.className = 'dat-action-container';

  if (isBlocked) {
      span.innerHTML = `<button class="dat-btn dat-btn-unblock" title="Unblock">${ICONS.unblock}</button>`;
  } else {
      const isAi = isAiEmail(email);
      span.innerHTML = `
        <button class="dat-btn dat-btn-send ${isAi ? 'dat-btn-warning' : ''}" title="Send Email">
            ${isAi ? ICONS.ai : ICONS.send}
        </button>
        <button class="dat-btn dat-btn-block" title="Block">${ICONS.block}</button>
      `;
  }
  parent.insertBefore(span, emailLink.nextSibling);
}

// ---- LISTENER & OBSERVER ----
document.addEventListener('click', (e) => {
    const btn = e.target.closest('.dat-btn');
    if (!btn) return;
    e.preventDefault(); e.stopPropagation();
    if (btn.classList.contains('dat-btn-send')) performSend(btn);
    else if (btn.classList.contains('dat-btn-block')) performBlock(btn);
    else if (btn.classList.contains('dat-btn-unblock')) performUnblock(btn);
}, true);

function handleAddedNode(node) {
    if (node.nodeType !== 1) return;

    if (node.matches && (node.matches('.row-container') || node.matches('.contacts__email'))) {
        injectButtons(node);
    }
    const nestedRows = node.querySelectorAll('.row-container, .contacts__email');
    nestedRows.forEach(injectButtons);
    const companyLinks = node.querySelectorAll('dat-company a[href^="mailto:"]');
    companyLinks.forEach(link => injectButtons(link.parentNode));

    if (node.matches && node.matches('.row-container')) {
        AutoSendManager.processRow(node);
    }
    const newAutoRows = node.querySelectorAll('.row-container');
    newAutoRows.forEach(row => AutoSendManager.processRow(row));

    // When new search results are loaded, the results header is re-added.
    // This is our cue to reset the automation flag for the real-time toggle.
    if (node.matches && (node.matches('dat-results-header') || q(node, 'dat-results-header'))) {
        const activeTabBody = node.closest('mat-tab-body.mat-tab-body-active');
        if (activeTabBody) {
            // This is a new search, so we reset the flag for this tab.
            delete activeTabBody.dataset.datRealtimeHandled;
            console.log('DAT Power Tools: New search detected, waiting for results to load...');
            waitForProgressBarToFinish(activeTabBody);
        }
    }
}

function startSmartObserver() {
  const obs = new MutationObserver((mutations) => {
      // Sidebar Check
      SidebarManager.checkDOM();

      // Tab Drag Check
      if (CONFIG.dragTabsEnabled) {
        TabDragManager.checkDOM();
      }
      
      // Rows Check
      for (const m of mutations) {
          if (m.type === 'childList' && m.addedNodes.length > 0) {
              m.addedNodes.forEach(handleAddedNode);
          }
      }
  });
  obs.observe(document.body, { childList: true, subtree: true });
}

function scanFullPage() {
    document.querySelectorAll('.row-container').forEach(injectButtons);
    document.querySelectorAll('.contacts__email').forEach(injectButtons);
    document.querySelectorAll('dat-company a[href^="mailto:"]').forEach(link => injectButtons(link.parentNode));
    document.querySelectorAll('.row-container').forEach(row => AutoSendManager.processRow(row));

    const activeTabBody = q(document, 'mat-tab-body.mat-tab-body-active');
    if (activeTabBody) {
        waitForProgressBarToFinish(activeTabBody);
    } else {
        setTimeout(() => {
            const tabBody = q(document, 'mat-tab-body.mat-tab-body-active');
            if (tabBody) waitForProgressBarToFinish(tabBody);
        }, 500);
    }
}

// ---- KEYBOARD NAVIGATION (TABS ONLY) ----
document.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName) || 
        document.activeElement.isContentEditable) {
        return;
    }

    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const tabs = Array.from(document.querySelectorAll('.mat-tab-label:not(.mat-tab-disabled)'));
        const activeTab = document.querySelector('.mat-tab-label.mat-tab-label-active');
        
        if (!tabs.length || !activeTab) return;

        let index = tabs.indexOf(activeTab);
        if (index === -1) return;

        if (e.key === 'ArrowRight') {
            index++;
            if (index >= tabs.length) index = 0;
        } else {
            index--;
            if (index < 0) index = tabs.length - 1; 
        }

        e.preventDefault();
        tabs[index].click();
    }
});