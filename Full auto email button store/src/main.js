// main.js - Main Entry Point for DAT Power Tools

import { DEFAULTS } from './feature_config.js';
import { q } from './utils.js';
import { SidebarManager } from './sidebar.js';
import { TabDragManager } from './tabDrag.js';
import { AutoSendManager } from './autoSend.js';
import { 
    updateConfig as updateUiConfig,
    injectButtons,
    registerGlobalClickListener,
    handleRealTimeToggle 
} from './ui.js';

console.log('DAT Power Tools: READY');

// ---- 1. CONFIG & INITIALIZATION ----
let CONFIG = { ...DEFAULTS };

(async function init() {
  const st = await chrome.storage.local.get(null);
  Object.assign(CONFIG, DEFAULTS, st);
  updateUiConfig(CONFIG); // Pass the initial config to the UI module

  // If the entire extension is disabled, do nothing.
  if (!CONFIG.buttonsEnabled) {
    console.log('DAT Power Tools: Main switch is OFF.');
    return;
  }

  if (!Array.isArray(CONFIG.blockedEmails)) CONFIG.blockedEmails = [];
  
  updateGlobalStyle();
  SidebarManager.init(CONFIG);
  AutoSendManager.init(CONFIG, st);
  // TabDragManager is initialized via the observer to ensure elements exist.
  
  registerGlobalClickListener();
  scanFullPage();
  startSmartObserver();
  registerKeyboardNav();
})();

// ---- 2. STORAGE CHANGES ----
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;

  // Handle the master switch separately. A reload is the cleanest way.
  if (changes.buttonsEnabled) {
    window.location.reload();
    return;
  }

  // Update local CONFIG object
  for (const k of Object.keys(DEFAULTS)) { 
      if (changes[k]) CONFIG[k] = changes[k].newValue; 
  }
  updateUiConfig(CONFIG); // Pass updated config to UI module

  if (!CONFIG.buttonsEnabled) return; // Don't process other changes if disabled.
  
  if (changes.staticButtons) updateGlobalStyle();
  if (changes.sidebarCloserEnabled) SidebarManager.update();
  
  AutoSendManager.handleStorageChange(changes);
});

function updateGlobalStyle() {
    if (CONFIG.staticButtons) document.body.classList.add('dat-mode-always-visible');
    else document.body.classList.remove('dat-mode-always-visible');
}

// ---- 3. DOM OBSERVER & HANDLERS ----
function handleAddedNode(node) {
    if (node.nodeType !== 1) return;

    if (node.matches && (node.matches('.row-container') || q(node, '.row-container'))) {
        handleRealTimeToggle();
    }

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

    if (node.matches && (node.matches('dat-results-header') || q(node, 'dat-results-header'))) {
        const activeTabBody = node.closest('mat-tab-body.mat-tab-body-active');
        if (activeTabBody) {
            delete activeTabBody.dataset.datRealtimeHandled;
        }
    }
}

function startSmartObserver() {
  const obs = new MutationObserver((mutations) => {
      SidebarManager.checkDOM();
      TabDragManager.checkDOM(CONFIG);
      
      for (const m of mutations) {
          if (m.type === 'childList' && m.addedNodes.length > 0) {
              m.addedNodes.forEach(handleAddedNode);
          }
      }
  });
  obs.observe(document.body, { childList: true, subtree: true });
}

function scanFullPage() {
    document.querySelectorAll('.row-container, .contacts__email').forEach(injectButtons);
    document.querySelectorAll('dat-company a[href^="mailto:"]').forEach(link => injectButtons(link.parentNode));
    document.querySelectorAll('.row-container').forEach(row => AutoSendManager.processRow(row));

    if (q(document, '.row-container')) {
        handleRealTimeToggle();
    }
}

// ---- 4. KEYBOARD NAVIGATION ----
function registerKeyboardNav() {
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
                index = (index + 1) % tabs.length;
            } else {
                index = (index - 1 + tabs.length) % tabs.length;
            }

            e.preventDefault();
            tabs[index].click();
        }
    });
}
