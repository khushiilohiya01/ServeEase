# ServeEase

A booking site for home services in India: AC repair, cleaning, plumbing, electrical work, pest control and so on. The frontend is React. It can run on its own with a mock store in the browser, or with the Node, Express and MySQL API in `server/`.

**Live site:** https://servee-easee.vercel.app/

**Demo login:** `rahul.sharma@example.com` / `demopassword`

The live site uses the in-browser mock, so everything you do there stays in your own browser. The API is not deployed; you can run it on your own computer. Payments are simulated everywhere: no money moves, and no technician will come.

## Features

- Search services by name or by the problem you have ("ac not cooling", "tap leaking"), filter by category or room, sort by price, "Most Popular" or duration
- A 2BHK flat cutaway on the home page where you click a room to see the services for it
- Finds your area, or fills in your address, from your location when you click a location button (reverse geocoding with OpenStreetMap)
- Cart, with per-BHK pricing for things like cleaning and painting
- 3-step booking: pick a date and a 2-hour slot, choose an address (saved, new, or from your location), then review
- Checkout with a simulated card payment, or pay after the service
- Dashboard, bookings list, reschedule and cancel (a confirmed visit only until its slot starts), saved addresses, payment history
- Protected pages that send you back to where you were after you log in

## How it fits together

```
pages -> apiRequest() -> mock store -> localStorage       VITE_API_BASE_URL is empty
                      -> Express API -> MySQL             VITE_API_BASE_URL is set
```

- Almost all data goes through `apiRequest()` in `src/lib/apiClient.js`. The setting picks one side when the site is built or started. If the API fails, the page shows an error; it never falls back to the mock.
- The service catalogue is a file, `src/data/servicesData.js`. The home page, services menu and cart read it directly.
- The rules for prices, slots, cancelling and paying are plain functions in `src/lib/` and `src/data/`. The pages, the mock and the API all use the same ones. The API imports them only through `server/src/catalogue.js`.
- With the API, MySQL keeps the users, addresses, bookings and payments. The browser keeps the login token, cart and chosen area.

## Running it with the mock

You need Node 22 (22.22.2 or later), 24 (24.15 or later) or 26.

```bash
npm install
npm run dev
```

Open http://localhost:5173. In dev mode the login page has a button that fills in the demo login. There is a second demo account, `alex.rivera@example.com` / `demo1234`, or you can sign up with any email. To reset everything, clear the site's localStorage.

## Running it with the API

You also need MySQL 8.0, and two terminals.

**1. Create the database and its user.** Run this in MySQL as an administrator, with a password of your own:

```sql
CREATE DATABASE serveease;
CREATE USER 'serveease_app'@'localhost' IDENTIFIED BY 'choose-a-password';
GRANT ALL ON `serveease`.* TO 'serveease_app'@'localhost';
```

**2. Install the API and create its settings.**

```bash
cd server
npm install
cp .env.example .env
```

In `server/.env`, fill in `DB_PASSWORD` and `JWT_SECRET`. This prints a value for `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**3. Create the tables, and add the demo data if you want it.**

```bash
npm run db:setup
npm run db:seed
```

`db:setup` does nothing if any of the tables already exist. `db:seed` adds the demo login above, with two addresses and three bookings dated around today. It only runs when `DB_HOST` is this computer, and changes nothing if that email already exists.

**4. Start the API.**

```bash
npm run dev
```

It listens on http://localhost:4000. http://localhost:4000/health should answer `{"data":{"status":"ok"}}`.

**5. Start the site in the second terminal**, from the project's main folder. Install its packages first with `npm install` if you haven't.

```bash
cp .env.example .env
```

Set `VITE_API_BASE_URL=http://localhost:4000` in that `.env`, then:

```bash
npm run dev
```

To go back to the mock, empty that value and restart.

## Settings

`.env` files are ignored by git. Only the `.env.example` files are committed.

| File | Name | What it is |
|---|---|---|
| `.env` | `VITE_API_BASE_URL` | Address of the API. Empty means the mock. |
| `server/.env` | `PORT` | Port the API listens on |
| | `CORS_ORIGIN` | Address of the website that may call the API. Separate several with commas. |
| | `JWT_SECRET` | Signs the login tokens. At least 32 characters. |
| | `TRUST_PROXY` | Optional: how many proxies the host puts in front of the API |
| | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | MySQL connection |

If one is missing or wrong, the API doesn't start and prints its name, never its value.

## Tests

Empty `VITE_API_BASE_URL` in `.env` first. The frontend tests are written for the mock. With an address set, they fail and send their requests to that API, which could write to your database.

Then, in the main folder:

```bash
npm test
npm run lint
npm run build
```

`npm run lint` covers `server/` too. `npm run preview` serves the finished build.

The API's tests use a real MySQL database, `serveease_test`. They empty it, so they refuse to run on any other name. Create it once, as an administrator:

```sql
CREATE DATABASE serveease_test;
CREATE USER 'serveease_test'@'localhost' IDENTIFIED BY 'choose-another-password';
GRANT ALL ON `serveease\_test`.* TO 'serveease_test'@'localhost';
```

Then, in `server/`, run `cp .env.example .env.test`. Set `DB_NAME` and `DB_USER` to `serveease_test`, and fill in `DB_PASSWORD` and `JWT_SECRET`.

```bash
npm test
```

On Windows with Node 24.15, this sometimes stops with exit code 3221226505. That is a crash in Node, not a failed test. Run it again, or use Node 24.16 or later.

## API

Answers are `{ "data": ... }`, or `{ "message", "errors" }` when something is wrong. Everything except the services, sign up, log in, log out and `/health` needs `Authorization: Bearer <token>`.

| Endpoint | What it does |
|---|---|
| `POST /auth/register`, `/auth/login`, `/auth/logout` | Sign up, log in, log out |
| `GET`, `PATCH /auth/me` | Read or change your name and phone |
| `GET /services`, `/services/:id` | The catalogue, with search, filters and sorting |
| `GET`, `POST /addresses`, `PATCH`, `DELETE /addresses/:id` | Saved addresses |
| `GET`, `POST /bookings`, `GET`, `PATCH /bookings/:id` | Book, list, cancel or reschedule |
| `POST /payments/checkout-session`, `/payments/confirm` | Start and finish a simulated card payment |
| `POST /payments/pay-after-service` | Confirm a booking without paying yet |
| `GET /payments` | Payments that were made or refunded |
| `GET /health` | Shows that the API is running |

## Main design choices

- **The server decides prices and payments.** The browser sends which service, size and quantity. The server works out the price, and creates the order and payment ids.
- **A repeated request books once.** The page sends a `request_id` with each booking. If the same request arrives again, the API returns the first booking.
- **Related changes are saved together.** A booking, its services, its payment and a new address are saved in one transaction. So are cancelling with its refund, and paying with its confirmation. Rows are locked first, so paying and cancelling at the same moment can't leave a mix.
- **Your data is only yours.** The user id comes from the login token. Another user's booking or address gives the same 404 as a missing one.
- **Passwords are hashed with bcrypt**, and logins last 24 hours. Failed logins and sign-ups are limited per IP address.
- **Slots are in Indian time and saved in UTC**, wherever you book from. A visit can be booked up to 90 days ahead.
- **A booking keeps a copy** of its address and services, so later edits don't change it.
- **Prices are whole rupees:** the service price plus 5% GST and a ₹49 platform fee.

## Project layout

```
src/
  app/          router and providers
  features/     one folder per page or flow
  components/   shared UI, layout, home page sections, illustrations
  context/      session, location and cart
  data/         service catalogue, cities, seasonal banners
  lib/          API client, mock store, and the rules shared with the API
  test/         frontend tests
server/
  db/           schema, setup and demo data
  src/          routes -> controllers -> queries, plus middleware and request schemas
  test/         API tests
```

**Frontend:** React 19, React Router 7, Vite, Tailwind CSS 4, Framer Motion, Lenis and Zod. **API:** Express 5, mysql2, Zod, bcrypt, jsonwebtoken, helmet, cors and express-rate-limit. **Tests:** Vitest, Testing Library and supertest.

## Deploying the site

The frontend is a static single-page app: `npm run build` puts it in `dist/`. `vercel.json` and `public/_redirects` send every path to `index.html`, so refreshing on a page like `/bookings` works on Vercel or Netlify.

## Limits

- Payments are simulated. A real one would need a payment provider, and a check that its answers are genuine.
- The mock keeps passwords as plain text in the browser. Don't use a real password there.
- There are no emails, so no password reset or email check.
- Nobody can mark a visit as completed: there is no admin or technician side. Two customers can book the same slot, because technicians aren't tracked.
- Logging out deletes the token from the browser, but a copied token works until it expires.
- Login limits are counted in memory, so they reset when the API restarts.
- Reloading a booking page starts a new `request_id`, so booking again after a reload makes a second booking.
- Location lookups use OpenStreetMap's free Nominatim service, which is not meant for heavy traffic.
