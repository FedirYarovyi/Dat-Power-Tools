// feature_config.js

export const DEFAULTS = {
  tmplSubject: '{{origin}} to {{destination}} for ({{pickupDate}}{{#if referenceId}} | Ref {{referenceId}}{{/if}})',
  tmplBody: `Hello,

Could you please share more information about this load?
Thanks!`,
  autoSendEnabled: false,
  blockAiEmails: true,
  staticButtons: false,
  sidebarCloserEnabled: false,
  autoSendLimit: 3,
  autoSendDelaySec: 3,
  blockedEmails: [],
  buttonsEnabled: true,
  dragTabsEnabled: true,
  disableRealTimeByDefault: false,
};

export const ICONS = {
    send: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>`, 
    block: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11H7v-2h10v2z"/></svg>`, 
    unblock: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>`, 
    ai: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 3c3.31 0 6 2.69 6 6 0 2.29-1.29 4.29-3.18 5.33l1.82 5.08c.19.53-.2 1.09-.77 1.09H14v2h-4v-2H7.13c-.56 0-.96-.56-.77-1.09l1.82-5.08C6.29 13.29 5 11.29 5 9c0-3.31 2.69-6 6-6m0-2C7.58 1 3.13 5.39 3 10.74c-.01 2.62 1.05 5.01 2.81 6.78L4.38 21.6c-.39 1.09.41 2.4 1.57 2.4h12.11c1.16 0 1.96-1.31 1.57-2.4l-1.44-4.08C19.95 15.75 21.01 13.36 21 10.74 20.87 5.39 16.42 1 11 1zM9 9v2h2V9H9zm4 0v2h2V9h-2z"/></svg>`, 
    menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`, 
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`
};
