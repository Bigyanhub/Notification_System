import api from '../api/client';

/**
 * Converts a URL-safe base64 VAPID key into a Uint8Array for PushManager.subscribe().
 */
export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Checks whether the current browser context supports Web Push.
 */
export function isWebPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/**
 * Returns the active PushSubscription for this device if already subscribed.
 */
export async function getExistingPushSubscription() {
  if (!isWebPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  if (!registration) return null;
  return registration.pushManager.getSubscription();
}

/**
 * Registers /sw.js, requests browser notification permission, subscribes via PushManager
 * with the backend's VAPID public key, and saves the real subscription to the API.
 */
export async function subscribeToWebPush() {
  if (!isWebPushSupported()) {
    throw new Error('Web Push is not supported by this browser.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Browser notification permission was denied.');
  }

  const vapidRes = await api.get('/notifications/push/vapid-key');
  const publicKey = vapidRes.data?.publicKey;

  if (!publicKey) {
    throw new Error(
      'Server VAPID keys are not configured in backend .env. Ask your admin to set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.',
    );
  }

  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const subJson = subscription.toJSON();
  await api.post('/notifications/push/subscribe', {
    endpoint: subJson.endpoint,
    keys: {
      p256dh: subJson.keys.p256dh,
      auth: subJson.keys.auth,
    },
    userAgent: navigator.userAgent.slice(0, 255),
  });

  return subscription;
}

/**
 * Unsubscribes the current browser device locally and removes it from the backend.
 */
export async function unsubscribeFromWebPush() {
  const subscription = await getExistingPushSubscription();
  if (!subscription) {
    return false;
  }

  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  await api.delete('/notifications/push/unsubscribe', {
    body: { endpoint },
  });

  return true;
}
