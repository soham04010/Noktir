import type { Session } from 'electron';

export interface BlockedEvent {
  url: string;
  domain: string;
  reason: 'tracker-domain' | 'tracking-param';
  timestamp: number;
}

const TRACKER_DOMAINS = new Set<string>([
  'doubleclick.net',
  'google-analytics.com',
  'googletagmanager.com',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'connect.facebook.net',
  'facebook.com/tr',
  'pixel.facebook.com',
  'analytics.twitter.com',
  'ads-twitter.com',
  'ads.linkedin.com',
  'snap.licdn.com',
  'scorecardresearch.com',
  'quantserve.com',
  'hotjar.com',
  'static.hotjar.com',
  'mixpanel.com',
  'api-js.mixpanel.com',
  'segment.io',
  'cdn.segment.com',
  'api.segment.io',
  'amplitude.com',
  'api.amplitude.com',
  'clarity.ms',
  'c.bing.com',
  'bat.bing.com',
  'taboola.com',
  'outbrain.com',
  'criteo.com',
  'pubmatic.com',
  'rubiconproject.com',
  'openx.net',
  'adnxs.com',
  'casalemedia.com',
  'sentry.io',
  'bugsnag.com',
  'newrelic.com',
  'nr-data.net',
  'branch.io',
  'app.link',
  'appsflyer.com',
  'adjust.com',
  'tiktok.com/i18n/pixel',
]);

const TRACKING_PARAMS = new Set<string>([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'igsh',
  'ref_src',
  'ref_url',
  'yclid',
  '_hsenc',
  '_hsmi',
  'vero_id',
]);

/**
 * Strips known ad/tracking query parameters from a URL while preserving
 * functional query parameters (such as search queries `q=` or video `v=`).
 */
export function cleanTrackingUrl(rawUrl: string): { cleanedUrl: string; strippedCount: number } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { cleanedUrl: rawUrl, strippedCount: 0 };
    }

    let strippedCount = 0;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
        parsed.searchParams.delete(key);
        strippedCount += 1;
      }
    }

    return {
      cleanedUrl: parsed.toString(),
      strippedCount,
    };
  } catch {
    return { cleanedUrl: rawUrl, strippedCount: 0 };
  }
}

export function isTrackerDomain(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (TRACKER_DOMAINS.has(host)) return true;

  const parts = host.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join('.');
    if (TRACKER_DOMAINS.has(parent)) {
      return true;
    }
  }
  return false;
}

const attachedSessions = new WeakSet<Session>();

/**
 * Attaches Noktir's network-level tracker blocker, URL parameter sanitizer,
 * and cross-origin referrer stripper to an Electron session.
 */
export function attachPrivacyFirewall(
  ses: Session,
  onBlocked: (event: BlockedEvent) => void
): void {
  if (attachedSessions.has(ses)) return;
  attachedSessions.add(ses);

  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      const parsed = new URL(details.url);
      if (isTrackerDomain(parsed.hostname)) {
        onBlocked({
          url: details.url,
          domain: parsed.hostname,
          reason: 'tracker-domain',
          timestamp: Date.now(),
        });
        callback({ cancel: true });
        return;
      }

      if (details.resourceType === 'mainFrame') {
        const { cleanedUrl, strippedCount } = cleanTrackingUrl(details.url);
        if (strippedCount > 0 && cleanedUrl !== details.url) {
          onBlocked({
            url: details.url,
            domain: parsed.hostname,
            reason: 'tracking-param',
            timestamp: Date.now(),
          });
          callback({ redirectURL: cleanedUrl });
          return;
        }
      }
    } catch {
      // Allow malformed non-standard URLs to pass through safely
    }

    callback({});
  });

  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const headers = { ...details.requestHeaders };
    delete headers['X-Client-Data'];

    // Strip Referer when crossing to a different domain to prevent cross-site profiling
    if (headers['Referer'] && details.url) {
      try {
        const reqHost = new URL(details.url).hostname;
        const refHost = new URL(headers['Referer']).hostname;
        if (reqHost !== refHost) {
          delete headers['Referer'];
        }
      } catch {
        delete headers['Referer'];
      }
    }

    callback({ requestHeaders: headers });
  });
}
