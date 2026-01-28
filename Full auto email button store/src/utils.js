// utils.js

export const q = (r, s) => r?.querySelector(s) || null;
export const txt = (el) => el?.innerText?.trim().replace(/\s+/g, ' ') || '';

export function waitForElement(selector, timeout = 2000, parent = document) {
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

export function render(str, data) {
  if (!str) return '';
  str = str.replace(/\{\{#if\s+([\w]+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, key, block) => (data[key] ? block : ''));
  return str.replace(/\{\{\s*([\w]+)\s*\}\}/g, (_, key) => (data[key] ?? ''));
}

export function showToast(message, ok = true) {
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