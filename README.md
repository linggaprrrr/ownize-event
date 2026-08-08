# ownize-event-web

The public page guests land on after scanning an event QR. Mobile-first Vue 3 + Vite.

```
QR → /event/{uuid} → face scan → matching photos → free download
```

Events are **free** collections (a wedding, a company gathering). There is no price,
no checkout and no payment step anywhere in this app — if you find yourself adding one,
it belongs in the kiosk flow, not here.

## Run

```bash
npm install && npm run dev
```

Then open `http://localhost:5180/event/<event-uuid>`. The bare `/` shows a
"gallery not found" card on purpose — the id **is** the route.

`npm run dev` proxies `/api` to `http://localhost:8001` (override with
`DEV_API_TARGET`), so no CORS setup is needed locally.

## Deploy

Build once:

```bash
npm run build
```

Serve `dist/` behind the host set as `EVENT_PUBLIC_BASE_URL` in the backend —
that is what the QR encodes, so the two must agree or every printed QR 404s.

Two things the host must do:

1. **SPA fallback** — `/event/<uuid>` is not a file on disk.
2. **Proxy `/api`** to the backend, so the app and API share an origin.

```nginx
server {
  server_name downloadmyphoto.com;
  root /var/www/ownize-event-web/dist;

  location / { try_files $uri $uri/ /index.html; }

  location /api/ {
    proxy_pass http://127.0.0.1:8001;
    proxy_set_header Host $host;
    # Selfies and ZIPs both pass through here.
    client_max_body_size 25m;
  }
}
```

If you must serve this from a host that can't proxy the API, set `VITE_API_BASE`
to the API origin and add this app's origin to the backend's `CORS_ORIGINS`.

## API it uses

All no-auth, all scoped to one event id (`app/routers/event.py` in the `fr` repo):

| Endpoint | Purpose |
|---|---|
| `GET /api/public/events/{id}` | name, `state`, window, photo count |
| `POST /api/public/events/{id}/search-by-face` | selfie → matches in this event only |
| `GET /api/public/events/{id}/photo/{photo_id}` | one photo, as an attachment |
| `GET /api/public/events/{id}/zip?photo_ids=…` | the guest's matches, zipped |

`state` is `live` / `upcoming` / `expired` / `inactive`. Only `live` allows
searching and downloading — the other three render a message and no scan button,
and the API enforces the same thing (410/403), so a stale tab can't slip past it.

## Notes

- **No camera library.** `<input type="file" accept="image/*" capture="user">` opens the
  front camera on phones and a file picker on desktop. That is the whole capture story.
- **No router.** One route; the id is read from `location.pathname`.
- Photo thumbnails come straight from object storage; the full-size download is proxied
  by the API so storage keys never reach the browser.
