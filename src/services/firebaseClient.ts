/**
 * Zero-dependency native Firebase client for EvoModel Calder Park Raceway.
 * Uses official Firebase REST APIs:
 *  - Identity Toolkit (Firebase Anonymous Auth + Secure Token refresh)
 *  - Firebase App Check (reCAPTCHA v3 token exchange)
 *  - Cloud Firestore v1 REST API (enforced by firestore.rules with server REQUEST_TIME)
 */

export interface FirebaseRuntimeConfig {
  apiKey: string;
  projectId: string;
  appId: string;
  appCheckSiteKey: string;
}

export interface FirebaseAuthSession {
  uid: string;
  idToken: string;
  refreshToken: string;
  expiresAtMs: number;
}

const AUTH_STORAGE_KEY = 'evomodel_fb_anon_session_v1';

interface GrecaptchaV3 {
  ready(cb: () => void): void;
  execute(siteKey: string, options: { action: string }): Promise<string>;
}

declare global {
  interface Window {
    grecaptcha?: GrecaptchaV3;
  }
}

export function readFirebaseConfig(): FirebaseRuntimeConfig | null {
  const apiKey = String(import.meta.env.VITE_FIREBASE_API_KEY ?? '').trim();
  const projectId = String(import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '').trim();
  const appId = String(import.meta.env.VITE_FIREBASE_APP_ID ?? '').trim();
  const appCheckSiteKey = String(import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY ?? '').trim();

  if (!apiKey || !projectId) {
    return null;
  }
  return { apiKey, projectId, appId, appCheckSiteKey };
}

export class NativeFirebaseClient {
  public readonly config: FirebaseRuntimeConfig | null;
  private session: FirebaseAuthSession | null = null;
  private appCheckToken: { token: string; expiresAtMs: number } | null = null;
  private recaptchaLoadPromise: Promise<void> | null = null;

  constructor(config: FirebaseRuntimeConfig | null = readFirebaseConfig()) {
    this.config = config;
    this.session = this.loadStoredSession();
  }

  public get isConfigured(): boolean {
    return this.config !== null;
  }

  public get currentUid(): string | null {
    return this.session?.uid ?? null;
  }

  private loadStoredSession(): FirebaseAuthSession | null {
    try {
      const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<FirebaseAuthSession>;
      if (
        typeof parsed.uid === 'string' &&
        typeof parsed.idToken === 'string' &&
        typeof parsed.refreshToken === 'string' &&
        typeof parsed.expiresAtMs === 'number'
      ) {
        return parsed as FirebaseAuthSession;
      }
    } catch {
      // Ignore storage errors (private browsing / SSR)
    }
    return null;
  }

  private saveStoredSession(session: FirebaseAuthSession): void {
    this.session = session;
    try {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage quota errors
    }
  }

  /**
   * Ensures an active Firebase Anonymous Auth session (silently refreshing expired ID tokens).
   */
  public async ensureAnonymousSession(): Promise<FirebaseAuthSession> {
    if (!this.config) {
      throw new Error('Firebase is not configured');
    }
    const now = Date.now();
    if (this.session && this.session.expiresAtMs - now > 120_000) {
      return this.session;
    }

    // Attempt refresh if we already have an anonymous UID + refresh token
    if (this.session?.refreshToken) {
      try {
        const refreshed = await this.refreshIdToken(this.session.refreshToken);
        this.saveStoredSession(refreshed);
        return refreshed;
      } catch {
        // Fall through to mint a new anonymous session
      }
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const appCheck = await this.getAppCheckToken();
    if (appCheck) {
      headers['X-Firebase-AppCheck'] = appCheck;
    }

    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(this.config.apiKey)}`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ returnSecureToken: true }),
      },
    );
    if (!res.ok) {
      throw new Error(`Firebase Anonymous Auth failed (${res.status})`);
    }
    const data = (await res.json()) as {
      localId: string;
      idToken: string;
      refreshToken: string;
      expiresIn: string;
    };
    const nextSession: FirebaseAuthSession = {
      uid: data.localId,
      idToken: data.idToken,
      refreshToken: data.refreshToken,
      expiresAtMs: Date.now() + Number(data.expiresIn || 3600) * 1000,
    };
    this.saveStoredSession(nextSession);
    return nextSession;
  }

  private async refreshIdToken(refreshToken: string): Promise<FirebaseAuthSession> {
    if (!this.config) throw new Error('Firebase is not configured');
    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    const appCheck = await this.getAppCheckToken();
    if (appCheck) {
      headers['X-Firebase-AppCheck'] = appCheck;
    }

    const res = await fetch(
      `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(this.config.apiKey)}`,
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        }),
      },
    );
    if (!res.ok) {
      throw new Error(`Firebase token refresh failed (${res.status})`);
    }
    const data = (await res.json()) as {
      user_id: string;
      id_token: string;
      refresh_token: string;
      expires_in: string;
    };
    return {
      uid: data.user_id,
      idToken: data.id_token,
      refreshToken: data.refresh_token,
      expiresAtMs: Date.now() + Number(data.expires_in || 3600) * 1000,
    };
  }

  /**
   * Obtains a Firebase App Check token via reCAPTCHA v3 when VITE_FIREBASE_APP_CHECK_SITE_KEY is configured.
   */
  public async getAppCheckToken(): Promise<string | null> {
    if (!this.config?.appCheckSiteKey || !this.config.appId) {
      return null;
    }
    if (this.appCheckToken && this.appCheckToken.expiresAtMs - Date.now() > 60_000) {
      return this.appCheckToken.token;
    }

    try {
      await this.loadRecaptchaScript(this.config.appCheckSiteKey);
      const grecaptcha = window.grecaptcha;
      if (!grecaptcha) return null;

      const recaptchaToken = await new Promise<string>((resolve, reject) => {
        grecaptcha.ready(() => {
          grecaptcha
            .execute(this.config!.appCheckSiteKey, { action: 'calder_leaderboard' })
            .then(resolve)
            .catch(reject);
        });
      });

      const url =
        `https://firebaseappcheck.googleapis.com/v1/projects/${encodeURIComponent(this.config.projectId)}` +
        `/apps/${encodeURIComponent(this.config.appId)}:exchangeRecaptchaV3Token` +
        `?key=${encodeURIComponent(this.config.apiKey)}`;

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recaptchaV3Token: recaptchaToken }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { token?: string; ttl?: string };
      if (!data.token) return null;

      const ttlSec = parseFloat((data.ttl ?? '3600s').replace(/s$/, '')) || 3600;
      this.appCheckToken = {
        token: data.token,
        expiresAtMs: Date.now() + ttlSec * 1000,
      };
      return data.token;
    } catch {
      return null;
    }
  }

  private loadRecaptchaScript(siteKey: string): Promise<void> {
    if (typeof document === 'undefined') return Promise.resolve();
    if (window.grecaptcha) return Promise.resolve();
    if (this.recaptchaLoadPromise) return this.recaptchaLoadPromise;

    this.recaptchaLoadPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Failed to load reCAPTCHA v3 script'));
      document.head.appendChild(script);
    });
    return this.recaptchaLoadPromise;
  }

  public get firestoreBaseUrl(): string {
    if (!this.config) throw new Error('Firebase is not configured');
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.config.projectId)}/databases/(default)/documents`;
  }

  public async buildRequestHeaders(requireAuth: boolean): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (requireAuth) {
      const session = await this.ensureAnonymousSession();
      headers.Authorization = `Bearer ${session.idToken}`;
    }
    const appCheck = await this.getAppCheckToken();
    if (appCheck) {
      headers['X-Firebase-AppCheck'] = appCheck;
    }
    return headers;
  }
}
