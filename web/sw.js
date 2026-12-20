// Shows the alert for a redirected load, also when the page is closed. The push carries no data by design.
self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('Your drop may have changed', { body: 'Open Relief Ledger before you go on.', tag: 'redirect', renotify: true, requireInteraction: true }));
});
// The page registers this worker with the address to come back to: the same drive, as the same volunteer.
const home = new URL(self.location.href).searchParams.get('open') || '/';
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const want = new URL(home, self.location.origin);
  const same = (w) => new URL(w.url).searchParams.get('drive') === want.searchParams.get('drive');
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then((open) => open.find(same)?.focus() || self.clients.openWindow(want.href)));
});
