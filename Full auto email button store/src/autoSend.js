// autoSend.js

import { ICONS } from './feature_config.js';
import { q, txt, render, showToast } from './utils.js';

// ---- Parsing Helpers (specific to AutoSend) ----
export function isLandstar(data) { return (data.company||'').toLowerCase().includes('landstar') || (data.email||'').toLowerCase().includes('@landstar'); }
export function isAiEmail(email, config) { return config.blockAiEmails && email && (/@.*\.ai\b/.test(email.toLowerCase()) || /^ai@/.test(email.toLowerCase())); }
export function isUserBlocked(email, config) { return email && config.blockedEmails.includes(email.toLowerCase()); }

export function parseRowData(row) {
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


// ---- AutoSend Manager ----
export const AutoSendManager = {
    sentCount: 0,
    sentCache: {},
    emailThrottleCache: {},
    activeProcessingKeys: new Set(),
    SENT_TTL: 12 * 3600 * 1000,
    THROTTLE_MS: 3600 * 1000,
    _config: null,

    init(config, storageData) {
        this._config = config;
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
        if (!this._config.autoSendEnabled) return;

        if (!row || row.dataset.datAutoSent === '1') return;
        row.dataset.datAutoSent = '1';

        const data = parseRowData(row);
        if (!data.email) return;

        if (isLandstar(data)) return;
        if (isAiEmail(data.email, this._config)) return;
        if (isUserBlocked(data.email, this._config)) return;

        const emailLower = data.email.toLowerCase();
        const uniqueLoadKey = [emailLower, data.origin, data.destination, data.pickupDate].join('|').toLowerCase();

        if (this.activeProcessingKeys.has(uniqueLoadKey)) return;

        const lastSentTime = this.emailThrottleCache[emailLower] || 0;
        if (Date.now() - lastSentTime < this.THROTTLE_MS) return;
        if (this.sentCache[uniqueLoadKey] && (Date.now() - this.sentCache[uniqueLoadKey] < this.SENT_TTL)) return;

        // CRITICAL SECTION: Check limit and reserve a spot synchronously.
        if (this.sentCount >= (parseInt(this._config.autoSendLimit) || 3)) {
            this._updateCounterHUD();
            return;
        }
        this.sentCount++; // Reserve a spot

        this.activeProcessingKeys.add(uniqueLoadKey);

        const target = row;

        try {
            const payload = { ...data, today: new Date().toISOString().slice(0, 10) };
            const subject = render(this._config.tmplSubject, payload);
            const body = render(this._config.tmplBody, payload);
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

            await new Promise(r => setTimeout(r, (this._config.autoSendDelaySec || 3) * 1000));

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
        if (!this._config.autoSendEnabled) { if (el) el.remove(); return; }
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
        const limit = parseInt(this._config.autoSendLimit) || 0;
        el.innerHTML = `🤖 Sent: <b>${this.sentCount}</b> / ${limit}`;
    }
};
