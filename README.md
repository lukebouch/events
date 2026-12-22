<img src="assets/icon.svg" width="64" height="64" alt="">

# events

Create events, share an RSVP link, and track who's coming. Runs on Cloudflare Workers with D1 and Cloudflare Email Service.

## Run locally

```sh
npm install
cp .dev.vars.example .dev.vars   # put your email in ALLOWED_HOSTS
npm run dev
```

No email is sent locally. After you ask for a sign-in link, the terminal prints the path of a `.txt` file that contains it.

`npm test` runs the tests, and `npm run typecheck` checks types.

## Deploy

You need the Workers Paid plan and a domain that uses Cloudflare DNS.

1. In the dashboard, go to **Compute > Email Service > Email Sending** and onboard your domain. If it has no DMARC record, Cloudflare adds one with `p=reject`. If you already send email from this domain through another provider, make sure that mail passes SPF or DKIM first, or it may be rejected.
2. Run `npx wrangler login`, then `npx wrangler d1 create events`.
3. In `wrangler.jsonc`:
   - replace `database_id` with the ID from step 2
   - set `EMAIL_FROM` to an address on your domain
   - set `ALLOWED_HOSTS` to the emails that may host events
   - add `"routes": [{ "pattern": "events.yourdomain.com", "custom_domain": true }]`
4. Run `npm run deploy`.

## Layout

- `src/index.tsx`: routes
- `src/events.ts`, `src/rsvps.ts`: validation and database queries, including the capacity and waitlist rules
- `src/email.ts`: the only code that talks to the email provider
- `src/views/`: pages
- `public/app.js`: small browser enhancements; forms work without it
