# Extended license client (C++)

This folder is the loader side of the Extended key system. Keys come from paid
orders, so the store and the loader read the same license record.

## Files

- `extended_auth.hpp` — single-header Windows client (WinHTTP, no extra libraries).
- `main.cpp` — example loader. Put your cheat code in `open_cheat()`.

## Build (Windows)

Open **x64 Native Tools Command Prompt for VS** in this folder:

```bat
cl /std:c++17 /EHsc main.cpp winhttp.lib
main.exe
```

MinGW works too:

```bat
g++ -std=c++17 main.cpp -lwinhttp -o main.exe
```

## How a key is checked

1. `Auth auth(apiBase, productSlug)` takes the store URL and the product slug.
   Slugs: `fortnite-external`, `rust-external`, `minecraft-external`,
   `roblox-loader`. Admin → Keys puts the right slug in each key's C++ code.
2. `login(key)` sends `POST /api/auth/login` with the key, a device ID and the
   product slug. The server checks the paid order and that the key belongs to
   this product. A key for another product gets HTTP 403 `product_mismatch`.
3. On first login the server locks the key to that device. A different device
   gets "device locked" (HTTP 409).
4. On success the loader starts a background guard thread and runs
   `open_cheat()`. The guard calls `check()` every 5 minutes; `check()` returns
   `false` when the key is revoked, expired, reset, logged out, or the network
   fails. The example closes the loader on a failed check.
5. Staff can revoke, restore or reset the device in **Admin → Keys**.

## API

Base URL: `https://extended-store.netlify.app`

| Route | Body | Result |
| --- | --- | --- |
| `POST /api/auth/login` | `{ "key": "EXTD-...", "hwid": "device-id", "product": "fortnite-external" }` | `success`, `sessionToken`, `product`, `productSlug`, `plan`, `expiresAt`, `daysLeft` |
| `POST /api/auth/check` | `{ "sessionToken": "...", "hwid": "device-id" }` | `success`, `valid`, `sessionExpiresAt`, license info |
| `POST /api/auth/logout` | `{ "sessionToken": "..." }` | `success`, closes the session |

- `hwid`: 6–128 letters, numbers, `-`, `_`, `.` or `:`. `getHwid()` builds one for you.
- `product`: required on login. Must match the product on the paid order.
- `sessionToken`: valid for 24 hours after the last successful `check()`. Each
  successful check extends it by another 24 hours.
- `daysLeft`: `null` for lifetime and one-time keys. Expiry starts at payment.
- Failed logins are rate limited per IP after 12 bad tries in 10 minutes. A
  valid key is never blocked by the rate limit.
- `check()` returns `false` on network errors too. Retry logic is up to your loader.
- Never put tokens, Stripe keys or `.env.local` in the loader.
