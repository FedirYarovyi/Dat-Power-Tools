// ====================== background.js (UNIVERSAL AUTH + SIGNATURES) ======================
import { GOOGLE_CLIENT_ID_WEB } from './config.js';

// Константы
const AUTH_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic'
];

// ==================== AUTH LOGIC (CHROME & EDGE) ====================

/**
 * Главная функция получения токена.
 */
async function getAccessToken(interactive = false) {
  // 1. Попытка через Native Chrome Identity (Chrome)
  try {
    return await getChromeIdentityToken(interactive);
  } catch (chromeErr) {
    // Игнорируем ошибки в Edge/Brave
  }

  // 2. Попытка через Web Auth Flow (Edge/Firefox)
  return await getWebFlowToken(interactive);
}

function getChromeIdentityToken(interactive) {
  return new Promise((resolve, reject) => {
    if (!chrome.identity?.getAuthToken) return reject(new Error('API not supported'));
    
    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError || !token) {
        return reject(new Error(chrome.runtime.lastError?.message || 'No token'));
      }
      resolve({ token, source: 'chrome' });
    });
  });
}

async function getWebFlowToken(interactive) {
    const { webAccessToken, webTokenExpiresAt } = await chrome.storage.local.get(['webAccessToken', 'webTokenExpiresAt']);
    const now = Date.now();

    if (webAccessToken && webTokenExpiresAt && now < webTokenExpiresAt - 60000) {
        return { token: webAccessToken, source: 'web' };
    }

    // Helper to perform the auth flow, either silently or interactively
    const doAuthFlow = async (isInteractive) => {
        const redirectUrl = chrome.identity.getRedirectURL();
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', GOOGLE_CLIENT_ID_WEB);
        authUrl.searchParams.set('redirect_uri', redirectUrl);
        authUrl.searchParams.set('response_type', 'token');
        authUrl.searchParams.set('scope', AUTH_SCOPES.join(' '));

        if (!isInteractive) {
            authUrl.searchParams.set('prompt', 'none');
        }

        const finalUrl = await launchWebAuthFlow(authUrl.toString(), isInteractive);
        const params = new URLSearchParams(new URL(finalUrl).hash.slice(1));
        const newToken = params.get('access_token');
        const expiresIn = parseInt(params.get('expires_in') || '3600', 10);

        if (!newToken) throw new Error('OAuth failed: No token in response from ' + (isInteractive ? 'interactive' : 'silent') + ' flow.');

        await chrome.storage.local.set({
            webAccessToken: newToken,
            webTokenExpiresAt: Date.now() + (expiresIn * 1000)
        });
        return newToken;
    };

    try {
        const token = await doAuthFlow(false); // 1. Try silent refresh
        console.log('DAT Ext: Silently refreshed web auth token.');
        return { token, source: 'web' };
    } catch (silentErr) {
        if (interactive) { // 2. If silent fails, try interactive
            console.log('DAT Ext: Silent refresh failed, starting interactive login.');
            const token = await doAuthFlow(true);
            return { token, source: 'web' };
        }
        throw new Error('Auth required and silent refresh failed.'); // 3. If non-interactive, fail
    }
}

function launchWebAuthFlow(url, interactive) {
  return new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow({ url, interactive }, (responseUrl) => { // The 'interactive' flag is passed here
      if (chrome.runtime.lastError || !responseUrl) {
        return reject(new Error(chrome.runtime.lastError?.message || 'Web Auth Flow failed or was cancelled.'));
      }
      resolve(responseUrl);
    });
  });
}

// ==================== UTILS: FETCH & CLEANUP ====================

async function invalidateToken(token, source) {
  if (source === 'chrome') {
    return new Promise(resolve => chrome.identity.removeCachedAuthToken({ token }, resolve));
  } else {
    return chrome.storage.local.remove(['webAccessToken', 'webTokenExpiresAt']);
  }
}

async function authorizedFetch(url, options = {}) {
  let authData;
  try {
    authData = await getAccessToken(false);
  } catch (e) {
    authData = await getAccessToken(true);
  }

  const doRequest = async (t) => {
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${t}`);
    return fetch(url, { ...options, headers });
  };

  let response = await doRequest(authData.token);

  if (response.status === 401) {
    await invalidateToken(authData.token, authData.source);
    authData = await getAccessToken(true);
    response = await doRequest(authData.token);
  }

  return response;
}

// Помощник для безопасного получения JSON (чтобы не падать при ошибках прав доступа)
async function fetchJsonOrAuthEmpty(url) {
    const res = await authorizedFetch(url).catch(err => ({ __error: err }));
    if (res?.__error || res.status === 401 || res.status === 403) return { __auth_error: true };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

// ==================== SIGNATURE & EMAIL LOGIC ====================

const SIGNATURE_CACHE_KEY = 'gmailSignatureCache';
const SIGNATURE_CACHE_TTL_MS = 3600 * 1000; // 1 час

/**
 * Получает подпись и адрес отправителя, используя кэш.
 * @returns {Promise<{fromAddr: string, signatureHtml: string}>}
 */
async function getGmailProfileAndSignature() {
  // 1. Пытаемся получить данные из кэша
  const cache = await chrome.storage.local.get(SIGNATURE_CACHE_KEY);
  const cachedItem = cache[SIGNATURE_CACHE_KEY];

  if (cachedItem && (Date.now() - cachedItem.timestamp < SIGNATURE_CACHE_TTL_MS)) {
    console.log('DAT Ext: Используем подпись из кэша.');
    return cachedItem.data;
  }

  // 2. Если в кэше нет данных или они устарели, запрашиваем новые
  console.log('DAT Ext: Запрашиваем новую подпись из API.');
  const freshData = await _fetchGmailProfileAndSignature();

  // 3. Не кэшируем результат, если была ошибка авторизации
  if (freshData.__auth_error) {
    console.warn('DAT Ext: Не кэшируем подпись из-за ошибки авторизации.');
    await chrome.storage.local.remove(SIGNATURE_CACHE_KEY); // Очищаем старый кэш
    return { fromAddr: freshData.fromAddr, signatureHtml: freshData.signatureHtml };
  }

  // 4. Сохраняем свежие данные в кэш
  const { __auth_error, ...dataToCache } = freshData;
  await chrome.storage.local.set({
    [SIGNATURE_CACHE_KEY]: {
      data: dataToCache,
      timestamp: Date.now()
    }
  });

  return dataToCache;
}

async function _fetchGmailProfileAndSignature() {
  try {
    // Получаем настройки отправки (SendAs), которые содержат и email, и подпись
    const sendAs = await fetchJsonOrAuthEmpty('https://www.googleapis.com/gmail/v1/users/me/settings/sendAs');

    if (sendAs.__auth_error) {
      console.warn('DAT Ext: Auth error fetching signature.');
      return { fromAddr: 'me', signatureHtml: '', __auth_error: true };
    }

    let fromAddr = 'me';
    let signatureHtml = '';

    // Ищем основной или стандартный псевдоним для отправки
    if (sendAs?.sendAs && Array.isArray(sendAs.sendAs) && sendAs.sendAs.length > 0) {
      const preferred = sendAs.sendAs.find(s => s.isDefault) 
                     || sendAs.sendAs.find(s => s.isPrimary) // isPrimary - хороший фоллбэк
                     || sendAs.sendAs[0];
      
      if (preferred) {
        signatureHtml = preferred.signature || '';
        fromAddr = preferred.sendAsEmail || 'me';
      }
    }

    console.log(`DAT Ext: Found signature for ${fromAddr}. Length:`, signatureHtml.length);
    return { fromAddr, signatureHtml };

  } catch (e) {
    console.error('DAT Ext: Error getting signature', e);
    return { fromAddr: 'me', signatureHtml: '', __auth_error: true };
  }
}

function toBase64Url(str) {
  return btoa(unescape(encodeURIComponent(str)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function buildMimeMessage({ from, to, subject, bodyHtml }) {
  const boundary = 'foo_bar_baz';
  const headers = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`
  ].join('\r\n');

  // Убираем HTML теги для текстовой версии
  const plainText = bodyHtml.replace(/<style([\s\S]*?)<\/style>/gi, '')
                            .replace(/<script([\s\S]*?)<\/script>/gi, '')
                            .replace(/<\/div>/ig, '\n')
                            .replace(/<\/li>/ig, '\n')
                            .replace(/<li>/ig, '  * ')
                            .replace(/<\/ul>/ig, '\n')
                            .replace(/<\/p>/ig, '\n')
                            .replace(/<br\s*[\/]?>/gi, "\n")
                            .replace(/<[^>]+>/g, '');

  const msg = [
    headers,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    plainText,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    '',
    bodyHtml,
    '',
    `--${boundary}--`
  ].join('\r\n');

  return toBase64Url(msg);
}

// ==================== MAIN LISTENERS ====================

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'GET_AUTH_STATUS') {
    (async () => {
        try {
            // Эта функция проверяет silent auth и возвращает email
            let { fromAddr } = await getGmailProfileAndSignature();

            // Если fromAddr 'me', пробуем получить email напрямую из профиля
            if (fromAddr === 'me') {
                 const profileRes = await authorizedFetch('https://www.googleapis.com/gmail/v1/users/me/profile');
                 if (!profileRes.ok) throw new Error('Auth OK, but profile fetch failed.');
                 const profile = await profileRes.json();
                 fromAddr = profile.emailAddress;
            }

            if (!fromAddr || fromAddr === 'me') throw new Error("Could not determine user's email address.");

            sendResponse({ ok: true, email: fromAddr });
        } catch (err) {
            // getGmailProfileAndSignature выбросит ошибку, если silent auth не удался
            sendResponse({ ok: false, error: err.message });
        }
    })();
    return true;
  }

  if (msg.type === 'AUTH_DISCONNECT') {
    (async () => {
        try {
            const authData = await getAccessToken(false);
            await invalidateToken(authData.token, authData.source);
        } catch (e) {
            // Если токен не получен, мы скорее всего не авторизованы.
            // На всякий случай чистим хранилище web-токена.
            await chrome.storage.local.remove(['webAccessToken', 'webTokenExpiresAt']);
        }
        // Также очищаем кэш подписи, т.к. он привязан к пользователю.
        await chrome.storage.local.remove(SIGNATURE_CACHE_KEY);
        sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'AUTH_CONNECT') {
    const isInteractive = msg.interactive !== false; // Default to true if not specified
    (async () => {
        try {
            await getAccessToken(isInteractive);
            if (isInteractive) {
                // При интерактивном подключении (особенно при смене аккаунта)
                // очищаем старый кэш и создаем новый.
                await chrome.storage.local.remove(SIGNATURE_CACHE_KEY);
                await getGmailProfileAndSignature();
            }
            sendResponse({ ok: true });
        } catch (err) {
            sendResponse({ ok: false, error: err.message });
        }
    })();
    return true;
  }

  if (msg.type === 'GMAIL_SEND') {
    (async () => {
      try {
        // 1. Получаем подпись (из кэша или свежую)
        const { fromAddr, signatureHtml } = await getGmailProfileAndSignature();

        // 2. Формируем тело письма
        let finalHtml = msg.html || `<p>${msg.text}</p>`;
        
        // 3. Добавляем подпись (если она есть)
        if (signatureHtml) {
            finalHtml += `<br><br>${signatureHtml}`;
        }

        // 4. Строим MIME
        const raw = buildMimeMessage({
          from: fromAddr,
          to: msg.to,
          subject: msg.subject,
          bodyHtml: finalHtml
        });

        // 5. Отправляем
        const sendRes = await authorizedFetch('https://www.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ raw })
        });

        if (!sendRes.ok) throw new Error(await sendRes.text());
        sendResponse({ ok: true, result: await sendRes.json() });

      } catch (e) {
        console.error('Send Error:', e);
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }
});