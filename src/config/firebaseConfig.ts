import type { FirebaseConfigInput } from '../types/medical';

const STORAGE_KEY = 'smms_firebase_web_config_v1';

/**
 * Placeholder configuration used only until the user supplies their real Firebase credentials
 * directly through the in-app Settings page.
 */
export const PLACEHOLDER_FIREBASE_CONFIG: FirebaseConfigInput = {
  apiKey: 'YOUR_FIREBASE_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  databaseURL: 'https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.appspot.com',
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:0000000000000000',
};

export function isRealFirebaseConfig(cfg: Partial<FirebaseConfigInput> | null | undefined): cfg is FirebaseConfigInput {
  if (!cfg) return false;
  const required: Array<keyof FirebaseConfigInput> = ['apiKey', 'databaseURL', 'projectId', 'appId'];
  return required.every((k) => {
    const val = (cfg[k] || '').trim();
    return (
      val.length > 8 &&
      !val.includes('YOUR_') &&
      !val.includes('000000000000') &&
      (k !== 'databaseURL' || val.startsWith('https://'))
    );
  });
}

export function loadFirebaseConfig(): { config: FirebaseConfigInput; configured: boolean; source: 'settings' | 'placeholder' } {
  // Read user-entered Firebase web config saved directly from the in-app Settings page
  try {
    const savedRaw = localStorage.getItem(STORAGE_KEY);
    if (savedRaw) {
      const parsed = JSON.parse(savedRaw) as Partial<FirebaseConfigInput>;
      if (isRealFirebaseConfig(parsed)) {
        return { config: parsed, configured: true, source: 'settings' };
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return { config: PLACEHOLDER_FIREBASE_CONFIG, configured: false, source: 'placeholder' };
}

export function saveFirebaseConfig(config: FirebaseConfigInput): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

export function clearSavedFirebaseConfig(): void {
  localStorage.removeItem(STORAGE_KEY);
}
