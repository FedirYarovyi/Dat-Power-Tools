const DEFAULTS = {
  tmplSubject: 'Interested: {{origin}} → {{destination}} ({{pickupDate}} {{#if trailer}}| {{trailer}}{{/if}} {{#if referenceId}}| Ref {{referenceId}}{{/if}})',
  tmplBody: `Hello,\n\nI'm interested in the load {{origin}} → {{destination}} on {{pickupDate}}.\n{{#if referenceId}}Reference: {{referenceId}}{{/if}}\nPlease share details.\n\n{{#if phone}}You can also call me at {{phone}}.{{/if}}\nThanks!`,
  autoSendEnabled: false,
  blockAiEmails: true,
  staticButtons: false,
  sidebarCloserEnabled: false,
  autoSendLimit: 3,
  autoSendDelaySec: 3,
  blockedEmails: [],
  buttonsEnabled: true,
  dragTabsEnabled: true,
};

const elements = {
    // UI
    sidebarCloserEnabled: document.getElementById('sidebarCloserEnabled'),
    dragTabsEnabled: document.getElementById('dragTabsEnabled'),
    // Auto-Send
    autoSendEnabled: document.getElementById('autoSendEnabled'),
    autoSendLimit: document.getElementById('autoSendLimit'),
    autoSendDelaySec: document.getElementById('autoSendDelaySec'),
    // Buttons
    buttonsEnabled: document.getElementById('buttonsEnabled'),
    staticButtons: document.getElementById('staticButtons'),
    blockAiEmails: document.getElementById('blockAiEmails'),
    // Templates
    tmplSubject: document.getElementById('tmplSubject'),
    tmplBody: document.getElementById('tmplBody'),
    // Blocklist
    newBlockedEmail: document.getElementById('newBlockedEmail'),
    addBlockedEmail: document.getElementById('addBlockedEmail'),
    blockedList: document.getElementById('blockedList'),
    // Gmail
    gmailStatusContainer: document.getElementById('gmail-status-container'),
};

let blockedEmails = [];

// --- Tab Logic ---
function initializeTabs() {
    const tabLinks = document.querySelectorAll('.tab-link');
    const tabContents = document.querySelectorAll('.tab-content');

    tabLinks.forEach(link => {
        link.addEventListener('click', () => {
            const tabId = link.getAttribute('data-tab');
            
            tabLinks.forEach(l => l.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));

            link.classList.add('active');
            document.getElementById(tabId).classList.add('active');
        });
    });
}

// --- Settings Logic ---
async function saveSettings() {
  const settingsToSave = {
    sidebarCloserEnabled: elements.sidebarCloserEnabled.checked,
    dragTabsEnabled: elements.dragTabsEnabled.checked,
    staticButtons: elements.staticButtons.checked,
    autoSendEnabled: elements.autoSendEnabled.checked,
    autoSendLimit: parseInt(elements.autoSendLimit.value, 10) || DEFAULTS.autoSendLimit,
    autoSendDelaySec: parseInt(elements.autoSendDelaySec.value, 10) || DEFAULTS.autoSendDelaySec,
    buttonsEnabled: elements.buttonsEnabled.checked,
    blockAiEmails: elements.blockAiEmails.checked,
    tmplSubject: elements.tmplSubject.value,
    tmplBody: elements.tmplBody.value,
    blockedEmails: blockedEmails,
  };

  return chrome.storage.local.set(settingsToSave);
}

function loadSettings() {
  chrome.storage.local.get(DEFAULTS, (items) => {
    elements.sidebarCloserEnabled.checked = items.sidebarCloserEnabled;
    elements.dragTabsEnabled.checked = items.dragTabsEnabled;
    elements.staticButtons.checked = items.staticButtons;
    elements.autoSendEnabled.checked = items.autoSendEnabled;
    elements.autoSendLimit.value = items.autoSendLimit;
    elements.autoSendDelaySec.value = items.autoSendDelaySec;
    elements.buttonsEnabled.checked = items.buttonsEnabled;
    elements.blockAiEmails.checked = items.blockAiEmails;
    elements.tmplSubject.value = items.tmplSubject;
    elements.tmplBody.value = items.tmplBody;
    blockedEmails = Array.isArray(items.blockedEmails) ? items.blockedEmails : [];
    renderBlocklist();
  });
}

// --- Blocklist Logic ---
function renderBlocklist() {
  elements.blockedList.innerHTML = '';
  if (blockedEmails.length === 0) {
    elements.blockedList.innerHTML = '<div class="block-item" style="justify-content: center; color: var(--text-muted);">No emails blocked.</div>';
    return;
  }
  blockedEmails.forEach((email, index) => {
    const item = document.createElement('div');
    item.className = 'block-item';
    item.innerHTML = `<span>${email}</span><button class="del-btn" data-index="${index}">×</button>`;
    elements.blockedList.appendChild(item);
  });
}

function addBlockedEmail() {
  const email = elements.newBlockedEmail.value.trim().toLowerCase();
  if (email && !blockedEmails.includes(email)) {
    blockedEmails.push(email);
    blockedEmails.sort();
    elements.newBlockedEmail.value = '';
    renderBlocklist();
  }
}

function handleBlocklistClick(e) {
  if (e.target.classList.contains('del-btn')) {
    const index = parseInt(e.target.dataset.index, 10);
    blockedEmails.splice(index, 1);
    renderBlocklist();
  }
}

// --- Gmail Auth Logic ---
async function checkAuthStatus() {
    try {
        const response = await chrome.runtime.sendMessage({ type: 'AUTH_CONNECT', interactive: false });
        if (!response || !response.ok) {
            throw new Error(response?.error || 'Silent auth failed');
        }
        elements.gmailStatusContainer.innerHTML = '<span class="gmail-connected"> Connected to Gmail</span>';
    } catch (error) {
        // If silent fails, show the connect button
        elements.gmailStatusContainer.innerHTML = '<button id="connectGmail" class="btn-connect">Connect Gmail Account</button>';
        document.getElementById('connectGmail').addEventListener('click', connectGmail);
    }
}

async function connectGmail() {
    const btn = document.getElementById('connectGmail');
    if (btn) {
        btn.textContent = 'Connecting...';
        btn.disabled = true;
    }

    try {
        const response = await chrome.runtime.sendMessage({ type: 'AUTH_CONNECT', interactive: true });
        if (!response || !response.ok) {
            throw new Error(response?.error || 'Interactive auth failed');
        }
        elements.gmailStatusContainer.innerHTML = '<span class="gmail-connected"> Connected to Gmail</span>';
    } catch (err) {
        elements.gmailStatusContainer.innerHTML = '<span class="gmail-error"> Connection failed. Please try again.</span>';
        // Re-add the button after a delay
        setTimeout(checkAuthStatus, 2000);
    }
}

// --- Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
    initializeTabs();
    loadSettings();
    checkAuthStatus();
    
    // --- Auto-saving listeners ---
    const simpleChangeElements = [
        elements.sidebarCloserEnabled, elements.staticButtons, elements.autoSendEnabled,
        elements.autoSendLimit, elements.autoSendDelaySec, elements.blockAiEmails
    ];
    simpleChangeElements.forEach(el => el.addEventListener('change', saveSettings));

    elements.tmplSubject.addEventListener('input', saveSettings);
    elements.tmplBody.addEventListener('input', saveSettings);

    // Switches that require a reload
    [elements.buttonsEnabled, elements.dragTabsEnabled].forEach(el => el.addEventListener('change', () => {
        saveSettings().then(() => {
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (tabs[0]?.url?.includes('one.dat.com')) {
                    chrome.tabs.reload(tabs[0].id);
                }
            });
        });
    }));

    // --- Blocklist listeners ---
    elements.addBlockedEmail.addEventListener('click', addBlockedEmail);
    elements.newBlockedEmail.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            addBlockedEmail();
        }
    });
    elements.blockedList.addEventListener('click', handleBlocklistClick);
});
