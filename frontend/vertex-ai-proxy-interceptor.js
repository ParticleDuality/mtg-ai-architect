/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 *
 * Intercepts fetch requests to Google Cloud Vertex AI APIs and
 * proxies them to the local/production Node.js backend (/api-proxy).
 */
(function () {
  const originalFetch = window.fetch;
  const isDev = Boolean(import.meta.env?.DEV);
  const proxyHeaderValue =
    import.meta.env?.VITE_PROXY_HEADER || 'flgLX4Qco7_1BjNgEQqlVEBiWHOt8jVa';

  function isValidUrl(url) {
    try {
      const HOST_NAME = 'aiplatform.googleapis.com';
      const MODEL_METHODS = ['generateContent', 'predict', 'streamGenerateContent'];
      const isSafePathSegment = (val) =>
        val &&
        val !== '.' &&
        val !== '..' &&
        encodeURIComponent(val).replace(/%3A/g, ':').replace(/%40/g, '@') === val;

      const urlObj = new URL(url);
      if (urlObj.hostname !== HOST_NAME) {
        return false;
      }

      const pathSegments = urlObj.pathname.split('/');
      // Expected structure: ['', '{version}', 'publishers', 'google', 'models', '{model}:{method}']
      if (
        pathSegments.length === 6 &&
        pathSegments[0] === '' &&
        pathSegments[2] === 'publishers' &&
        pathSegments[3] === 'google' &&
        pathSegments[4] === 'models'
      ) {
        if (!isSafePathSegment(pathSegments[1])) {
          return false;
        }
        const modelAndMethod = pathSegments[5].split(':');
        return (
          modelAndMethod.length === 2 &&
          isSafePathSegment(modelAndMethod[0]) &&
          MODEL_METHODS.includes(modelAndMethod[1])
        );
      }

      return false;
    } catch {
      return false;
    }
  }

  if (isDev) {
    console.log('[Vertex AI Proxy Shim] Initialized. Intercepting Vertex AI API URLs');
  }

  window.fetch = async function (url, options) {
    const inputUrl =
      typeof url === 'string' ? url : url instanceof Request ? url.url : null;
    const normalizedUrl = typeof inputUrl === 'string' ? inputUrl.split('?')[0] : null;

    if (normalizedUrl && isValidUrl(normalizedUrl)) {
      if (isDev) {
        console.log('[Vertex AI Proxy Shim] Intercepted Vertex API request:', normalizedUrl);
      }
      const requestDetails = {
        originalUrl: normalizedUrl,
        headers: options?.headers
          ? Object.fromEntries(new Headers(options.headers).entries())
          : {},
        method: options?.method || 'POST',
        body: options?.body
      };

      try {
        let inviteCode = '';
        try {
          inviteCode = localStorage.getItem('mtg_invite_code') || '';
        } catch {
          // Ignore storage errors
        }

        const proxyHeaders = {
          'Content-Type': 'application/json',
          'X-App-Proxy': proxyHeaderValue
        };
        if (inviteCode) {
          proxyHeaders['X-Invite-Code'] = inviteCode;
        }

        const proxyFetchOptions = {
          method: 'POST',
          headers: proxyHeaders,
          body: JSON.stringify(requestDetails)
        };

        const proxyResponse = await originalFetch('/api-proxy', proxyFetchOptions);

        // Broadcast updated quota headers to the UI if present
        const qLimit = proxyResponse.headers.get('x-quota-limit');
        const qRemaining = proxyResponse.headers.get('x-quota-remaining');
        const qReset = proxyResponse.headers.get('x-quota-reset');
        const qGlobal = proxyResponse.headers.get('x-quota-global-remaining');
        const qUnlimited = proxyResponse.headers.get('x-quota-unlimited') === 'true';
        if (qLimit !== null && qRemaining !== null) {
          window.dispatchEvent(
            new CustomEvent('mtg-quota-update', {
              detail: {
                limit: parseInt(qLimit, 10),
                remaining: parseInt(qRemaining, 10),
                resetAt: qReset || undefined,
                globalRemaining: qGlobal !== null ? parseInt(qGlobal, 10) : undefined,
                unlimited: qUnlimited
              }
            })
          );
        }

        return proxyResponse;
      } catch (error) {
        if (isDev) {
          console.error('[Vertex AI Proxy Shim] Error fetching from backend:', error);
        }
        return new Response(
          JSON.stringify({
            error: 'Proxying failed',
            details: error?.message || 'Backend unavailable'
          }),
          {
            status: 503,
            statusText: 'Proxy Unavailable',
            headers: { 'Content-Type': 'application/json' }
          }
        );
      }
    }

    return originalFetch.apply(this, arguments);
  };
})();
