# Madipro Backend

Node + Express API for Madipro (medicine / pharmacy store).
**MongoDB** stores users, products, categories, reviews, wishlists and notifications.
**MySQL** stores orders, order items and payments. **Razorpay** takes the payments.

## Setup

1. `npm install`
2. Create a file named `.env` in this folder and fill in the variables listed under **Environment variables** below (never share or commit `.env`).
3. Make sure MongoDB and MySQL are reachable. The MySQL tables are created and updated automatically on start.
4. `npm run dev` (nodemon) or `npm start`

Runs at `http://localhost:5000`. Health checks: `GET /` (server is up) and `GET /health` (200 only when MongoDB **and** MySQL answer, 503 otherwise).

Useful scripts: `npm run seed` (demo data, **wipes users, categories and products**), `npm run create-admin`, `npm run migrate`.

Demo accounts after `npm run seed` (**development only**): `admin@madipro.com / admin123`, `seller@madipro.com / seller123`, `rahul@test.com / test1234`.

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `PORT` | no | default 5000 |
| `NODE_ENV` | yes (prod) | `production` hides error details, forces secure cookies, trusts 1 proxy hop, and turns on the startup checks below |
| `CLIENT_URL` | yes | frontend URL, no trailing slash (CORS + email links). Local: `http://localhost:5173` |
| `MONGO_URI` | yes | local or Atlas connection string |
| `MYSQL_HOST` `MYSQL_USER` `MYSQL_PASSWORD` `MYSQL_DATABASE` | yes | orders, items, payments |
| `MYSQL_SSL` / `MYSQL_SSL_CA` | managed MySQL | `MYSQL_SSL=true` turns on TLS; `MYSQL_SSL_CA` = provider CA certificate (PEM text, `\n` for new lines) if needed |
| `JWT_SECRET` | yes | at least 32 random characters: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_EXPIRES_IN`, `COOKIE_EXPIRES_DAYS` | no | defaults `7d` / `7` |
| `COOKIE_SAMESITE` | no | `strict` (default) when frontend and backend share a site; **`none`** when they are on different domains (needs https) |
| `TRUST_PROXY` | no | proxy hops in front of the app. Default: `1` in production, off otherwise. `false` to disable |
| `GOOGLE_CLIENT_ID` | for Google login | same ID as the frontend |
| `CLOUDINARY_CLOUD_NAME` `CLOUDINARY_API_KEY` `CLOUDINARY_API_SECRET` | yes (prod) | image uploads. Seller licences are stored as **private** files and only served through signed links |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS` `EMAIL_FROM` | for email | without `SMTP_HOST`, emails are printed in the terminal |
| `RAZORPAY_KEY_ID` `RAZORPAY_KEY_SECRET` | yes | `rzp_test_` keys while testing |
| `RAZORPAY_WEBHOOK_SECRET` | yes | Razorpay dashboard > Webhooks > URL `https://<backend>/api/webhooks/razorpay`, event `payment.captured` |

In production the server **refuses to start** if a required value is missing, `JWT_SECRET` is shorter than 32 characters, `CLIENT_URL` is localhost, or Cloudinary is not configured.

## Deploy

1. **Databases**: MongoDB Atlas, plus a managed MySQL (tables are created on first start).
2. **Backend** (Render / Railway / any Node host): build `npm ci`, start `npm start`, health check path `/health`, then set every variable above.
3. **First admin**: run `npm run create-admin` once. Never run `npm run seed` in production (it wipes users and creates demo accounts with known passwords).
4. **Razorpay**: add the webhook (see table), then switch to `rzp_live_` keys.
5. **Frontend**: deploy separately (see the frontend README) and put its URL in `CLIENT_URL`. If it is on another domain set `COOKIE_SAMESITE=none`.

The server finishes running requests and closes both databases on `SIGTERM` (every redeploy).

## Roles

- **buyer**: signs up publicly. Browses, buys, reviews, scans product photos with AI.
- **seller**: created by an admin. Manages own products and ships own orders.
- **admin**: bans users, creates sellers, manages all orders.

## API

| Area | Routes |
|---|---|
| Auth `/api/auth` | `POST register, login, google, logout, forgot-password, resend-verification, reset-password/:token, verify-email/:token`, `GET me`, `PUT profile, password` |
| Products `/api/products` | `GET /`, `GET /:id`, `GET /mine`, `POST /`, `PUT /:id`, `DELETE /:id` |
| Categories `/api/categories` | `GET /`, `GET /:id`, admin: `POST`, `PUT /:id`, `DELETE /:id` |
| Wishlist `/api/wishlist` | `GET /`, `POST /:productId`, `DELETE /:productId` (buyer) |
| Reviews `/api/reviews` | `GET /product/:id`, `POST /product/:id`, `DELETE /:id` |
| AI product scan `/api/scan` | buyer: `POST /` (multipart field `image`). Returns the AI details of the product plus matching products from the database |
| Orders `/api/orders` | buyer: `POST /`, `POST /verify`, `GET /mine`, `GET /:id`, `POST /:id/cancel`. seller/admin: `PATCH /:id/status`. admin: `POST /:id/cancel` |
| Seller `/api/seller` | `GET /stats`, `GET /dashboard`, `GET /orders` |
| Admin `/api/admin` | `GET /stats, /users, /dashboard, /products, /orders`, `POST /sellers`, `PATCH /users/:id/ban`, `DELETE /users/:id` |
| Contact `/api/contact` | public `POST /`. admin: `GET /`, `PATCH /:id/read`, `DELETE /:id` |
| Notifications `/api/notifications` | `GET /`, `GET /unread-count`, `PATCH /read-all`, `PATCH /:id/read`, `DELETE /:id` |
| Webhook | `POST /api/webhooks/razorpay` (called by Razorpay, signature checked) |

## Orders and payments

1. Buyer calls `POST /api/orders`. The server takes prices from the database, and checks stock.
2. The browser pays with Razorpay, then calls `POST /api/orders/verify`.
3. If the browser never calls verify, the **webhook** finishes the order.
4. Stock is taken when the order is paid. If an item sold out in the meantime, the order is cancelled and refunded automatically.
5. Order flow: `pending` > `paid` > `shipped` > `delivered`. A `pending` or `paid` order can be cancelled (paid orders are refunded in full).

### Razorpay webhook setup

Dashboard > Settings > Webhooks > Add: URL `https://YOUR-DOMAIN/api/webhooks/razorpay`, your own secret, event `payment.captured`. Put the same secret in `RAZORPAY_WEBHOOK_SECRET`. For local testing use `ngrok http 5000`.

## Deploying behind a proxy (Render, Nginx...)

In `src/app.js` uncomment `app.set("trust proxy", 1)` so rate limits see the real visitor IP. Set `NODE_ENV=production`, use https, and set `CLIENT_URL` to your real frontend address. Use Cloudinary for uploads, because files saved in `uploads/` disappear on most hosts.