# Phase 6 — M1: Authentication, hosting and the pricing rule

*Draft written from the code and docs in the repository. Check each fact against the final build
before submitting, and replace the bracketed items with the team's real decisions.*

## 1. Authentication

**Who can sign in.** Every person has an account with a role: `owner` or `worker`. The owner uses
the web admin; workers use the POS app on the van. Accounts are created by the owner (screen A14).
A deactivated account cannot sign in.

**Signing in.** The user sends a username and password to `POST /api/auth/login`. The server
compares the password with a stored **bcrypt** hash (passwords are never stored or logged in
plain text). If the username does not exist, the server still runs a bcrypt comparison against a
dummy hash, so a wrong username and a wrong password take the same time and an attacker cannot
find out which usernames are real. Every failure (unknown user, wrong password, deactivated
account) returns the same message, "Invalid username or password".

**Brute-force protection.** Wrong passwords are counted per IP address and username together.
After 5 in a row the pair is locked for a while (both numbers are settings in the environment:
`LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCKOUT_SECONDS`). Counting by IP as well as username means a
stranger cannot lock the owner out of their own account. The counter is held in memory, which is
fine for one API instance; running several instances would need a shared store.

**Sessions.** A successful login returns a signed **JWT** (HS256) that lasts 12 hours by default,
about one working day on the van (`JWT_EXPIRES_IN_SECONDS`). On the website the token is placed
in an **httpOnly, SameSite=Lax cookie** (`Secure` in production), so page JavaScript can never
read it. The signing secret (`JWT_SECRET`) is rejected at start-up if it is missing or still the
placeholder value.

**Checked on every request.** The API does not trust the token alone. On each request it looks the
user up again, so deactivating an account or changing a role takes effect at once, not when the
token expires.

**Permissions.** Two guards run on every API route. The first requires a valid token. The second
checks the role: routes marked owner-only (users, settings, product changes, credit, returns, shops, routes, web
orders and more) return `403` to a worker. The web admin layout also hides everything from non-owners, but that is only
for display; the API is the real enforcement. The admin pages are served under `/admin` and are
marked `noindex`, so search engines do not list them.

**Evidence to cite:** end-to-end tests for login, lockout, role checks and deactivation
(`apps/api/test/auth.e2e.test.ts`, `users.e2e.test.ts`, `settings.e2e.test.ts`).

## 2. The pricing rule

The business sells the same products at two prices: **wholesale** to shops through the POS, and
**retail** to individual customers on the website.

- Only the **wholesale price is stored**, entered by the owner. There is deliberately no retail
  price column in the database.
- **Retail = wholesale × markup**, worked out by one function in the shared package
  (`retailPriceCents`). The POS, the API and the website all call it, so the two prices can never
  drift apart or differ by a cent.
- The markup is **1.10 by default** (a setting the owner can change on screen A15, between 1.0 and
  10). A product may carry its **own markup**, which is used instead of the shop-wide one.
- The markup can never be below 1.0, so the website is never cheaper than a shop.
- Money is held in whole cents and rounded **half-up**, using integer arithmetic only, so there
  are no floating-point errors.
- The **POS only receives wholesale prices; the website only receives retail prices.** The API
  strips the other one before sending, so a customer can never see what the shops pay.
- Changing the shop-wide markup updates every website price at once, and the owner is asked to
  confirm first.

Worked example: wholesale Rs 100.00 × 1.10 = Rs 110.00 retail. With a product markup of 1.25 the
same product is Rs 125.00.

## 3. Hosting

| Part | Service | What it runs |
|---|---|---|
| Database | Neon | PostgreSQL |
| API | Railway | `apps/api` (NestJS) |
| Admin and website | Vercel | `apps/web` (Next.js) |

The POS app is installed on the phones and talks to the API; it is not hosted.

**Why these.** All three are free or low-cost to start, need no server to maintain, and redeploy
automatically when `main` changes. That fits the project's limited working capital (problem P1).

**Secrets** (`JWT_SECRET`, `DATABASE_URL`, the owner and worker seed passwords) live only in each
service's variables screen and a password manager, never in the repository. If one leaks it is
replaced; a new `JWT_SECRET` signs everyone out, which is acceptable.

**Risks to state honestly:** free-plan limits can change; the API may sleep when idle, making the
first request slow; one region; backups depend on the Neon plan's restore window [check the
current window for the plan used and write it here]; the login lockout counter is in memory.

## 4. Roles at a glance

| | Owner | Worker |
|---|---|---|
| Web admin (`/admin`) | Yes | No |
| POS app | Yes | Yes |
| Change prices, settings, users | Yes | No |
| Read products and settings | Yes | Yes |

*[Optional figure: a diagram of login → JWT → cookie → API guards → database.]*
