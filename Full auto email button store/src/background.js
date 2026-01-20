// ====================== background.js (UNIVERSAL AUTH + SIGNATURES) ======================

// Константы
const GOOGLE_CLIENT_ID_WEB = '1056426121160-egr0hmqt43ep61f9oiikjivb2hih73el.apps.googleusercontent.com';
const AUTH_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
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

  if (!interactive) throw new Error('Auth required');

  const redirectUrl = chrome.identity.getRedirectURL();
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', GOOGLE_CLIENT_ID_WEB);
  authUrl.searchParams.set('redirect_uri', redirectUrl);
  authUrl.searchParams.set('response_type', 'token');
  authUrl.searchParams.set('scope', AUTH_SCOPES.join(' '));
  
  const finalUrl = await launchWebAuthFlow(authUrl.toString(), true);
  
  const params = new URLSearchParams(new URL(finalUrl).hash.slice(1));
  const newToken = params.get('access_token');
  const expiresIn = parseInt(params.get('expires_in') || '3600', 10);

  if (!newToken) throw new Error('OAuth failed: No token in response');

  await chrome.storage.local.set({ 
    webAccessToken: newToken, 
    webTokenExpiresAt: Date.now() + (expiresIn * 1000) 
  });

  return { token: newToken, source: 'web' };
}

function launchWebAuthFlow(url, interactive) {
  return new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow({ url, interactive }, (responseUrl) => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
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
    // Получаем профиль и настройки отправки (SendAs)
    const [profile, sendAs] = await Promise.all([
      fetchJsonOrAuthEmpty('https://www.googleapis.com/gmail/v1/users/me/profile'),
      fetchJsonOrAuthEmpty('https://www.googleapis.com/gmail/v1/users/me/settings/sendAs')
    ]);

    if (profile.__auth_error || sendAs.__auth_error) {
      console.warn('DAT Ext: Auth error fetching signature.');
      return { fromAddr: 'me', signatureHtml: '', __auth_error: true };
    }

    let fromAddr = profile?.emailAddress || 'me';
    let signatureHtml = '';

    // Ищем правильный "Отправить как" (псевдоним) и его подпись
    if (sendAs?.sendAs && Array.isArray(sendAs.sendAs)) {
      const preferred = sendAs.sendAs.find(s => s.isDefault) 
                     || sendAs.sendAs.find(s => s.sendAsEmail === fromAddr) 
                     || sendAs.sendAs[0];
      
      if (preferred) {
        signatureHtml = preferred.signature || '';
        fromAddr = preferred.sendAsEmail;
      }
    }

    console.log('DAT Ext: Found signature. Length:', signatureHtml.length);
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
  if (msg.type === 'AUTH_CONNECT') {
    const isInteractive = msg.interactive !== false; // Default to true if not specified
    (async () => {
        try {
            await getAccessToken(isInteractive);
            if (isInteractive) {
                await getGmailProfileAndSignature(); // Pre-warm cache on interactive connect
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