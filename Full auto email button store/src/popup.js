document.addEventListener('DOMContentLoaded', () => {

  const DEFAULTS = {
    tmplSubject: 'Interested: {{origin}} → {{destination}} ({{pickupDate}} {{#if referenceId}}| Ref {{referenceId}}{{/if}})',
    tmplBody: `Hello,\n\nI'm interested in the load {{origin}} → {{destination}} on {{pickupDate}}.\n{{#if referenceId}}Reference: {{referenceId}}{{/if}}\nPlease share details.\n\n{{#if phone}}Call me at {{phone}}.{{/if}}\nThanks!`,
    autoSendEnabled: false,
    blockAiEmails: true,
    staticButtons: false,
    sidebarCloserEnabled: false, // Новая настройка
    autoSendLimit: 3,
    autoSendDelaySec: 3,
    blockedEmails: []
  };

  const UI = {
    elements: {
      subject: document.getElementById('tmplSubject'),
      body: document.getElementById('tmplBody'),
      autoEnable: document.getElementById('autoSendEnabled'),
      staticBtns: document.getElementById('staticButtons'),
      sidebarEnable: document.getElementById('sidebarCloserEnabled'), // Новый элемент
      aiBlock: document.getElementById('blockAiEmails'),
      limit: document.getElementById('autoSendLimit'),
      delay: document.getElementById('autoSendDelaySec'),
      blockList: document.getElementById('blockedListContainer'),
      newBlockInput: document.getElementById('newBlockEmail'),
      statusMsg: document.getElementById('statusMsg'),
      connectBtn: document.getElementById('connectBtn'),
      testBtn: document.getElementById('sendTestBtn'),
      addBlockBtn: document.getElementById('addBlockBtn')
    },
    
    state: { ...DEFAULTS },
    saveTimer: null,

    async init() {
      const data = await chrome.storage.local.get(null);
      this.state = { ...DEFAULTS, ...data };
      
      if (!this.state.tmplSubject) this.state.tmplSubject = DEFAULTS.tmplSubject;
      if (!this.state.tmplBody) this.state.tmplBody = DEFAULTS.tmplBody;

      this.render();
      this.bindEvents();
    },

    render() {
      const { elements, state } = this;
      elements.subject.value = state.tmplSubject;
      elements.body.value = state.tmplBody;
      elements.autoEnable.checked = state.autoSendEnabled;
      elements.staticBtns.checked = state.staticButtons;
      elements.sidebarEnable.checked = state.sidebarCloserEnabled; // Рендер чекбокса
      elements.aiBlock.checked = state.blockAiEmails;
      elements.limit.value = state.autoSendLimit;
      elements.delay.value = state.autoSendDelaySec;
      
      this.renderBlockList();
    },

    renderBlockList() {
      const list = this.state.blockedEmails || [];
      const container = this.elements.blockList;
      container.innerHTML = '';

      if (list.length === 0) {
        container.innerHTML = '<div style="padding:10px; color:#666; text-align:center;">No blocked emails</div>';
        return;
      }

      list.forEach(email => {
        const div = document.createElement('div');
        div.className = 'block-item';
        div.innerHTML = `<span>${email}</span><button class="del-btn" data-email="${email}">✕</button>`;
        container.appendChild(div);
      });
    },

    triggerAutoSave(immediate = false) {
        const { elements } = this;
        
        elements.statusMsg.textContent = 'Saving...';
        elements.statusMsg.style.color = '#fbab18';
        elements.statusMsg.style.opacity = '1';

        const newState = {
            tmplSubject: elements.subject.value.trim(),
            tmplBody: elements.body.value.trim(),
            autoSendEnabled: elements.autoEnable.checked,
            staticButtons: elements.staticBtns.checked,
            sidebarCloserEnabled: elements.sidebarEnable.checked, // Сохранение настройки
            blockAiEmails: elements.aiBlock.checked,
            autoSendLimit: parseInt(elements.limit.value, 10),
            autoSendDelaySec: parseInt(elements.delay.value, 10),
            blockedEmails: this.state.blockedEmails
        };

        const doSave = async () => {
            await chrome.storage.local.set(newState);
            this.state = newState;
            elements.statusMsg.textContent = 'All changes saved';
            elements.statusMsg.style.color = '#8ab4f8';
            setTimeout(() => { elements.statusMsg.style.opacity = '0'; }, 2000);
        };

        if (immediate) {
            if (this.saveTimer) clearTimeout(this.saveTimer);
            doSave();
        } else {
            if (this.saveTimer) clearTimeout(this.saveTimer);
            this.saveTimer = setTimeout(doSave, 500);
        }
    },

    addBlock() {
      const email = this.elements.newBlockInput.value.trim().toLowerCase();
      if (email && email.includes('@') && !this.state.blockedEmails.includes(email)) {
        this.state.blockedEmails.push(email);
        this.renderBlockList();
        this.elements.newBlockInput.value = '';
        this.triggerAutoSave(true);
      }
    },

    removeBlock(email) {
      this.state.blockedEmails = this.state.blockedEmails.filter(e => e !== email);
      this.renderBlockList();
      this.triggerAutoSave(true);
    },

    bindEvents() {
      const el = this.elements;

      el.autoEnable.onchange = () => this.triggerAutoSave(true);
      el.staticBtns.onchange = () => this.triggerAutoSave(true);
      el.sidebarEnable.onchange = () => this.triggerAutoSave(true); // Слушатель чекбокса
      el.aiBlock.onchange = () => this.triggerAutoSave(true);

      el.subject.oninput = () => this.triggerAutoSave(false);
      el.body.oninput = () => this.triggerAutoSave(false);
      el.limit.oninput = () => this.triggerAutoSave(false);
      el.delay.oninput = () => this.triggerAutoSave(false);

      el.addBlockBtn.onclick = () => this.addBlock();
      el.newBlockInput.onkeypress = (e) => e.key === 'Enter' && this.addBlock();
      
      el.blockList.onclick = (e) => {
        if (e.target.classList.contains('del-btn')) {
          this.removeBlock(e.target.dataset.email);
        }
      };

      el.connectBtn.onclick = async () => {
        try {
          const res = await chrome.runtime.sendMessage({ type: 'AUTH_CONNECT' });
          alert(res.ok ? 'Connected!' : 'Error: ' + res.error);
        } catch (e) { alert('Error: ' + e.message); }
      };

      el.testBtn.onclick = async () => {
        const prev = el.testBtn.textContent;
        el.testBtn.textContent = '...';
        const res = await chrome.runtime.sendMessage({
          type: 'GMAIL_SEND',
          subject: '[TEST] ' + el.subject.value,
          text: el.body.value
        });
        el.testBtn.textContent = res.ok ? 'Sent!' : 'Failed';
        setTimeout(() => el.testBtn.textContent = prev, 2000);
      };
    }
  };

  UI.init();
});