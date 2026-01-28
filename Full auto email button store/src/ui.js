// ui.js

import { ICONS, DEFAULTS } from './feature_config.js';
import { q, txt, render, showToast, waitForElement } from './utils.js';
import { isLandstar, isAiEmail, isUserBlocked, parseRowData } from './autoSend.js';

let CONFIG = { ...DEFAULTS };

export function updateConfig(newConfig) {
    Object.assign(CONFIG, newConfig);
}

// ---- UI Helpers ----
function getHighlightTarget(element) {
    const leftContact = element.closest('.contacts__email');
    if (leftContact) return leftContact;
    const companyCell = element.closest('.cell-company');
    if (companyCell) return companyCell;
    return element.closest('.dat-hover-wrapper');
}

// ---- Manual Actions ----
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

// ---- Button Injection ----
export function injectButtons(container) {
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

  const isBlocked = isUserBlocked(email, CONFIG) || isLandstar(dataToCheck);
  const target = getHighlightTarget(emailLink);
  if (isBlocked && target) target.classList.add('dat-blocked-state');

  const span = document.createElement('span');
  span.className = 'dat-action-container';

  if (isBlocked) {
      span.innerHTML = `<button class="dat-btn dat-btn-unblock" title="Unblock">${ICONS.unblock}</button>`;
  } else {
      const isAi = isAiEmail(email, CONFIG);
      span.innerHTML = `
        <button class="dat-btn dat-btn-send ${isAi ? 'dat-btn-warning' : ''}" title="Send Email">
            ${isAi ? ICONS.ai : ICONS.send}
        </button>
        <button class="dat-btn dat-btn-block" title="Block">${ICONS.block}</button>
      `;
  }
  parent.insertBefore(span, emailLink.nextSibling);
}

// ---- Global Click Handler ----
export function registerGlobalClickListener() {
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.dat-btn');
        if (!btn) return;
        e.preventDefault(); e.stopPropagation();
        if (btn.classList.contains('dat-btn-send')) performSend(btn);
        else if (btn.classList.contains('dat-btn-block')) performBlock(btn);
        else if (btn.classList.contains('dat-btn-unblock')) performUnblock(btn);
    }, true);
}


// ---- Real-Time Toggle Logic ----
export async function handleRealTimeToggle() {
    if (!CONFIG.disableRealTimeByDefault) return;

    const activeTabBody = q(document, 'mat-tab-body.mat-tab-body-active');
    if (!activeTabBody) return;

    if (activeTabBody.dataset.datRealtimeHandled === 'true') {
        return;
    }
    
    const menuTrigger = q(activeTabBody, '[data-test="search-options-button"]');
    if (!menuTrigger) {
        return;
    }

    activeTabBody.dataset.datRealtimeHandled = 'true';
    console.log('DAT Power Tools: A load row has appeared. Running Real-time Toggle Check.');

    const performToggle = async (targetSlider) => {
        if (targetSlider.classList.contains('mat-checked')) {
            const inputElement = q(targetSlider, 'input[type="checkbox"]');
            if (inputElement) {
                inputElement.checked = false;
                inputElement.dispatchEvent(new Event('change', { bubbles: true }));
                console.log('DAT Power Tools: Disabling "Real-time" toggle.');
                await new Promise(r => setTimeout(r, 400));
            }
        } else {
             console.log('DAT Power Tools: "Real-time" toggle is already off. No action needed.');
        }
    };

    let slider = q(document, '.real-time-slider mat-slide-toggle');
    if (slider && slider.offsetParent !== null) {
        await performToggle(slider);
        return;
    }

    menuTrigger.click();

    const menuPanel = await waitForElement('.mat-menu-panel[role="menu"]', 1000);
    if (!menuPanel) {
        if (q(document, '.cdk-overlay-backdrop')) menuTrigger.click();
        return;
    }

    menuPanel.style.opacity = '0';
    menuPanel.style.visibility = 'hidden';

    slider = await waitForElement('.real-time-slider mat-slide-toggle', 500, menuPanel);

    if (slider) {
        await performToggle(slider);
    }
    
    if (q(document, '.cdk-overlay-backdrop')) {
        menuTrigger.click();
    }

    menuPanel.style.opacity = '';
    menuPanel.style.visibility = '';
}
