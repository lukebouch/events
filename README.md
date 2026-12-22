<img src="assets/icon.svg" width="64" height="64" alt="">

# events

Create events, share an RSVP link, and track who's coming. Runs on Cloudflare Workers with D1, R2, and Cloudflare Email Service.

## Run locally

```sh
npm install
cp .dev.vars.example .dev.vars   # put your email in HOST_EMAILS
npm run dev
```

No email is sent locally. After you ask for a sign-in link, the terminal prints the path of a `.txt` file that contains it.

`npm test` runs the tests, and `npm run typecheck` checks types.

## Deploy

You need the Workers Paid plan and a domain that uses Cloudflare DNS.

1. In the dashboard, go to **Compute > Email Service > Email Sending** and onboard your domain. If it has no DMARC record, Cloudflare adds one with `p=reject`. If you already send email from this domain through another provider, make sure that mail passes SPF or DKIM first, or it may be rejected.
2. Create a D1 database named `events` and copy its ID. If you've never used R2 on this account, enable it under **R2 Object Storage**. The first deploy creates the `events-uploads` bucket for event pictures. Cloudflare Images makes two copies of each uploaded picture, and 5,000 conversions a month are free.
3. Create an API token from the **Edit Cloudflare Workers** template and add **Account > D1 > Edit**.
4. Import this repo under **Workers & Pages** with the name `events`. In **Settings > Build**, set:
   - deploy command: `npm run deploy`
   - API token: the one from step 3
   - build variable `D1_DATABASE_ID`: the ID from step 2
5. In **Settings > Variables and Secrets**, add these as secrets:
   - `HOST_EMAILS`: comma-separated emails that may sign in and host events
   - `EMAIL_FROM`: the sending address, on the domain from step 1
6. In **Settings > Domains & Routes**, add your custom domain.

Pushing to `main` applies new migrations and deploys.

## Layout

- `src/index.tsx`: routes
- `src/events.ts`, `src/rsvps.ts`: validation and database queries, including the capacity and waitlist rules
- `src/images.ts`: checks, converts, and stores event pictures
- `src/email.ts`: the only code that talks to the email provider
- `src/views/`: pages
- `public/app.js`: small browser enhancements; forms work without it
