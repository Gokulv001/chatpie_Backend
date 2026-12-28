const fs = require('fs');
const path = require('path');
const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');

let isInitialized = false;

const initFirebase = () => {
  if (isInitialized || getApps().length > 0) {
    isInitialized = true;
    return getMessaging();
  }

  try {
    let serviceAccount = null;

    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } else if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
      const resolvedPath = path.resolve(
        process.cwd(),
        process.env.FIREBASE_SERVICE_ACCOUNT_PATH
      );
      if (fs.existsSync(resolvedPath)) {
        serviceAccount = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
      }
    }

    if (!serviceAccount) {
      console.warn(
        '[Firebase FCM] Service account not configured yet. Add FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON in Backend/.env to enable push notifications.'
      );
      return null;
    }

    initializeApp({
      credential: cert(serviceAccount),
    });

    isInitialized = true;
    console.log('[Firebase FCM] Admin SDK initialized successfully.');
    return getMessaging();
  } catch (err) {
    console.error('[Firebase FCM] Initialization error:', err.message);
    return null;
  }
};

const getFirebaseMessaging = () => {
  if (getApps().length > 0) return getMessaging();
  return initFirebase();
};

module.exports = {
  initFirebase,
  getFirebaseMessaging,
};
