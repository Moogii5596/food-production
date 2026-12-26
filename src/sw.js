// Апп сүлжээгүй нээгдэнэ, яаралтай мэдэгдэл хүлээж авна. Өгөгдөл, серверийн хариуг энд хадгалахгүй.
const cacheName = 'app-__VERSION__', files = __FILES__
self.addEventListener('install', (e) => e.waitUntil(caches.open(cacheName).then((c) => c.addAll(files.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())))
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== cacheName).map((k) => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  // Хуудас: эхлээд шинийг нь; сүлжээгүй, хэт удаан бол хадгалсныг
  if (e.request.mode === 'navigate') {
    const saved = () => caches.match('./index.html')
    e.respondWith(fetch(e.request, { signal: AbortSignal.timeout(5000) }).catch(async () => (await saved()) ?? Response.error()))
  } else e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(e.request)))
})
self.addEventListener('push', (e) => {
  let m = {}
  try { m = e.data.json() } catch { /* агуулгагүй */ }
  const href = /^#[a-z0-9-]*$/i.test(m.href) ? m.href : '#home'
  e.waitUntil(self.registration.showNotification(m.title || 'Яаралтай', { body: m.body || '', icon: './icon-192.png', badge: './icon-192.png', data: href, tag: href }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(`./${e.notification.data}`, self.registration.scope).href
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (list) => {
    const open = list[0]
    if (!open) return self.clients.openWindow(url)
    await open.focus()
    return open.navigate(url)
  }))
})
