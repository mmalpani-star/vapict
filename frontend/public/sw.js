/* Vapict service worker: shows server-sent Web Push notifications (laptop browsers and
 * the iPhone Home Screen app), even when Vapict isn't open.
 * A tap or button opens Vapict and hands it what to do (the same intents the iPhone
 * app's notification buttons produce). */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const ACTIONS = {
  VAPE_CHECKIN: [
    { action: "NO_PUFF", title: "No" },
    { action: "LIGHT_PUFF", title: "Yes, a little" },
  ],
  CRAVING_ALERT: [{ action: "COMPLETE_TODO", title: "Task done ✓" }],
};

self.addEventListener("push", (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { title: "Vapict", body: event.data ? event.data.text() : "" };
  }
  const data = Object.assign({}, msg.data || {}, { title: msg.title, body: msg.body });
  const alert = data.category === "CRAVING_ALERT";
  event.waitUntil(
    self.registration.showNotification(msg.title || "Vapict", {
      body: msg.body || "",
      tag: msg.tag || "vapict",
      renotify: true,
      requireInteraction: alert, // a craving alert stays on screen until dealt with
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data,
      actions: ACTIONS[data.category] || [],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const message = { type: "vapict-notification", action: event.action || "tap", data: event.notification.data || {} };
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (win) {
        await win.focus().catch(() => undefined);
        win.postMessage(message);
        return;
      }
      const url = "/?n=" + encodeURIComponent(JSON.stringify(message));
      await self.clients.openWindow(url);
    })(),
  );
});
