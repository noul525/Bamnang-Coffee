# Bamnang Coffee — Workshop Setup Guide

This guide walks you step by step through connecting your own Supabase project, Telegram bot, real merchant KHQR image, and Cloudflare Workers Static Assets deployment during a three-hour workshop.

Official reference links you can use to verify any step:
- Telegram Bot API: https://core.telegram.org/bots/api
- Supabase Edge Function authorization: https://supabase.com/docs/guides/functions/auth
- Supabase scheduled Edge Functions: https://supabase.com/docs/guides/functions/schedule-functions
- Cloudflare single-page application routing: https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/

---

## Stage 1 — Install Prerequisites and Open the Project

Run all terminal commands in this guide from the **project root** (the folder containing `package.json`, `wrangler.jsonc`, and `supabase/`).

### Prerequisites
- Node.js 20+ and npm (`node -v` and `npm -v`)
- A free [Supabase](https://supabase.com/) account
- A Telegram account on your phone or desktop (plus a private group for staff)
- A free [Cloudflare](https://dash.cloudflare.com/) account
- Your real shop merchant KHQR image (JPEG or PNG, 5 MB or smaller) and at least one real drink photo (JPEG or PNG, 5 MB or smaller)

### Suggested 3-Hour Workshop Schedule
- **0:00 – 0:25**: Stages 1–3 (Supabase project, `.env`, extensions, Vault, and `001_init.sql`)
- **0:25 – 0:45**: Stage 4 (Disable public sign-ups, create confirmed staff user, add to `public.admins`)
- **0:45 – 1:15**: Stage 5 (Create Telegram bot, get real owner/group/staff numeric IDs via `getUpdates`)
- **1:15 – 1:50**: Stages 6–8 (Set Edge secrets, deploy 3 Edge Functions, register webhook, enable & test Cron)
- **1:50 – 2:20**: Stage 9 (Run local dashboard, upload real KHQR, add first real drink, run first live order)
- **2:20 – 3:00**: Stages 10–11 (Deploy to Cloudflare Workers Static Assets, update CORS & Site URL, complete end-to-end checklist)

**Visible sign of success:** Running `ls` in your terminal shows `package.json`, `wrangler.jsonc`, `SETUP.md`, and `supabase/migrations/001_init.sql`.

---

## Stage 2 — Create a Supabase Project and Configure Local `.env`

1. Open the [Supabase Dashboard](https://supabase.com/dashboard) and click **New project**.
2. Choose a name (for example, `bamnang-coffee`), set a strong database password, pick a nearby region (for example, Singapore `ap-southeast-1`), and wait for provisioning to finish.
3. Click **Project Settings → API** (or **Connect** in the top bar) and copy:
   - **Project URL** (looks like `https://<your-project-ref>.supabase.co`)
   - **Browser-safe key**: either the **anon public** key or the **publishable** key (`sb_publishable_...`)
4. Open the local `.env` file in the project root and paste those two values:
   ```env
   VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-anon-or-publishable-key>
   ```
5. Never commit `.env` (`.gitignore` already ignores `.env` and `.env.*` while keeping `.env.example` tracked).

### Anon/Publishable vs. Service-Role/Secret Keys
- **`anon` / `publishable` key (`VITE_SUPABASE_ANON_KEY`)**: Safe to ship in the browser. Access is strictly governed by PostgreSQL grants and Row Level Security (RLS).
- **`service_role` / `secret` key (`SUPABASE_SERVICE_ROLE_KEY`)**: Bypasses RLS completely. It must **never** go into `.env`, `VITE_*` variables, frontend code, or Cloudflare build variables. Supabase injects it automatically inside Edge Functions.

**Visible sign of success:** Running `npm install && npm run dev` and opening `http://localhost:3000` shows the **Bamnang Coffee** login screen instead of the "Supabase is not configured" screen.

---

## Stage 3 — Enable Extensions, Populate Vault, and Run `001_init.sql`

Follow this exact order so the migration succeeds cleanly even before Edge Functions are deployed.

1. **Enable required extensions**:
   - In Supabase Dashboard, go to **Database → Extensions**.
   - Search for and enable:
     - `pg_cron`
     - `pg_net`
     - `supabase_vault` (usually enabled by default; confirm it is on)
2. **Generate a high-entropy `CRON_SECRET`** on your machine (save it for Stage 6 too — both Vault and Edge Function secrets must match exactly):
   ```bash
   openssl rand -hex 32
   ```
3. **Create the three named Vault secrets** in Supabase Dashboard (**Project Settings → Vault** or **Integrations → Vault → Add new secret**):
   | Exact Vault Secret Name | Value Format | Example |
   | --- | --- | --- |
   | `bamnang_functions_base_url` | `https://<your-project-ref>.supabase.co/functions/v1` | `https://abcdefghijklmno.supabase.co/functions/v1` |
   | `bamnang_cron_secret` | The exact high-entropy string from step 2 | `8f4e...` (64 hex chars) |
   | `bamnang_install_date` | Today's date in Phnom Penh (`YYYY-MM-DD`) | `2026-03-15` |
4. **Run the migration**:
   - Go to **SQL Editor → New query**.
   - Paste the entire contents of `supabase/migrations/001_init.sql` and click **Run**.
   - Note: The migration calls `select public.install_scheduled_jobs_cron(false);` so the 5-minute schedule is created **inactive** until Stage 8. That prevents failed HTTP calls before Edge Functions exist.
5. **Verify database setup** in SQL Editor:
   - Check **Table Editor** (`public` schema): confirm all 9 tables exist (`admins`, `shop_settings`, `menu_items`, `customers`, `bot_sessions`, `orders`, `loyalty_entries`, `telegram_updates`, `notification_jobs`), with 1 row in `shop_settings` and 0 rows in `menu_items`, `customers`, and `orders`.
   - Check **Storage**: confirm buckets `menu-photos` (Public) and `shop-assets` (Private) exist with 5 MB limits and JPEG/PNG MIME restrictions.
   - Run this quick verification query in SQL Editor:
     ```sql
     select jobname, schedule, active from cron.job where jobname = 'bamnang-scheduled-jobs';
     ```

**Visible sign of success:** The SQL Editor prints `Success. No rows returned` (or returns the cron job id), all 9 tables and 2 buckets exist, and `bamnang-scheduled-jobs` appears with `schedule = '*/5 * * * *'` and `active = false`.

---

## Stage 4 — Disable Public Sign-Ups and Create Your First Admin

There is no public sign-up or customer web login.

1. In Supabase Dashboard, go to **Authentication → Sign In / Providers** (or **Authentication → Providers → Email**).
2. Turn **OFF** **Allow new users to sign up** (disable public sign-ups) and click **Save**.
3. Go to **Authentication → Users**, click **Add user → Create new user**:
   - Enter your staff email and strong password.
   - Check **Auto Confirm User**.
   - Click **Create user**.
4. Copy the new user's **User UID** (UUID) from the Users table.
5. Go to **Table Editor → `public.admins` → Insert → Insert row**:
   - Paste the copied UUID into `user_id` and click **Save**.

### Why Auth Alone Is Not Enough
Supabase Auth only proves *who* someone is. Every dashboard query, Storage upload, and `admin-actions` Edge Function independently checks membership in `public.admins`. A valid Auth account not listed in `public.admins` is blocked both in the UI ("This account does not have dashboard access") and by PostgreSQL RLS.

**Visible sign of success:** `public.admins` shows 1 row matching your staff user's UUID, and signing in at `http://localhost:3000/login` opens the **Overview** dashboard.

---

## Stage 5 — Create the Telegram Bot and Collect Real IDs (Before Setting Webhook)

Never paste your bot token into any third-party website. Collect IDs directly from Telegram's official `getUpdates` API while polling is active (before setting a webhook).

1. **Create the bot with BotFather**:
   - Open Telegram, search for `@BotFather`, send `/newbot`, choose a display name (for example, `Bamnang Coffee`), and choose a username ending in `bot`.
   - Copy the **HTTP API token** (`TELEGRAM_BOT_TOKEN`).
2. **Start the bot from the owner's account**:
   - Open a private chat with your new bot using the **owner's Telegram account** and send `/start`.
3. **Create a private staff group and add the bot**:
   - Create a private Telegram group (for example, `Bamnang Staff Orders`) and add your bot plus every authorized staff member.
   - Inside that staff group, have each authorized staff member send a command addressed directly to the bot, for example:
     `/id@YourBotUsername`
     *(Addressing the bot with `@YourBotUsername` ensures Telegram delivers the group message even with BotFather Privacy Mode enabled.)*
4. **Read the real numeric IDs from `getUpdates`** in your terminal (using shell variables so the token stays out of files):
   ```bash
   read -s -p "Telegram Bot Token: " TELEGRAM_BOT_TOKEN && echo
   curl -s "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates" | python3 -m json.tool
   ```
   *(If you do not have `python3`, pipe to `jq` or omit the pipe.)*
5. Copy these exact numeric IDs from the JSON response:
   - **`TELEGRAM_OWNER_CHAT_ID`**: From the private `/start` update → `message.chat.id` (positive integer).
   - **`TELEGRAM_STAFF_CHAT_ID`**: From the group `/id@YourBotUsername` update → `message.chat.id` (**must keep the leading minus sign**, e.g. `-1001234567890` or `-4567890123`).
   - **`TELEGRAM_STAFF_USER_IDS`**: From each staff member's update → `message.from.id` (comma-separated positive integers, e.g. `123456789,987654321`).

**Visible sign of success:** You have written down the exact positive owner chat ID, negative staff group chat ID, and positive comma-separated staff user IDs from real Telegram updates.

---

## Stage 6 — Set Edge Function Secrets and Deploy All Three Functions

1. **Authenticate and link the Supabase CLI** from the project root:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   ```
2. **Generate a webhook secret**:
   ```bash
   openssl rand -hex 24
   ```
3. **Create a temporary, git-ignored secrets file** named `.secrets.edge.env` in the project root (automatically ignored by `.gitignore` — do not commit it, and delete it after uploading):
   ```env
   TELEGRAM_BOT_TOKEN=123456789:AA...
   TELEGRAM_WEBHOOK_SECRET=<your-webhook-secret-from-step-2>
   TELEGRAM_STAFF_CHAT_ID=-1001234567890
   TELEGRAM_STAFF_USER_IDS=123456789,987654321
   TELEGRAM_OWNER_CHAT_ID=123456789
   CRON_SECRET=<exact-same-value-as-Vault-bamnang_cron_secret>
   ALLOWED_ORIGINS=http://localhost:3000
   ```
   - **Built-in Supabase values you do NOT need to create**: Supabase automatically provides `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_ANON_KEY` to Edge Functions.
   - **Important**: `CRON_SECRET` here **must exactly match** Vault's `bamnang_cron_secret` from Stage 3.
   - **Format notes**:
     - `TELEGRAM_STAFF_CHAT_ID`: Single numeric ID (negative for groups/supergroups).
     - `TELEGRAM_STAFF_USER_IDS`: Comma-separated positive numeric user IDs, no spaces or `@usernames`.
     - `ALLOWED_ORIGINS`: Comma-separated exact origins with scheme and no trailing slash (you will add your Cloudflare `workers.dev` URL in Stage 10).
4. **Upload the secrets and remove the temporary file**:
   ```bash
   npx supabase secrets set --env-file .secrets.edge.env
   rm .secrets.edge.env
   ```
5. **Deploy all three Edge Functions** (matching `supabase/config.toml`):
   ```bash
   npx supabase functions deploy telegram-webhook --no-verify-jwt
   npx supabase functions deploy admin-actions --no-verify-jwt
   npx supabase functions deploy scheduled-jobs --no-verify-jwt
   ```
   *(Note: `admin-actions` deploys with `--no-verify-jwt` so it works seamlessly with current Supabase JWT signing keys, and performs mandatory `supabase.auth.getUser(token)` + `public.admins` verification inside the function on every non-OPTIONS request.)*

**Visible sign of success:** `npx supabase functions list` shows `telegram-webhook`, `admin-actions`, and `scheduled-jobs` as `ACTIVE`.

---

## Stage 7 — Register and Verify the Telegram Webhook

1. In your terminal, set local shell variables (not saved to any file) and call Telegram's `setWebhook` with `secret_token` and `allowed_updates`:
   ```bash
   read -p "Supabase Project Ref: " PROJECT_REF
   read -s -p "Telegram Bot Token: " TELEGRAM_BOT_TOKEN && echo
   read -s -p "Telegram Webhook Secret: " TELEGRAM_WEBHOOK_SECRET && echo

   curl -s -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
     -H "Content-Type: application/json" \
     -d "{
       \"url\": \"https://${PROJECT_REF}.supabase.co/functions/v1/telegram-webhook\",
       \"secret_token\": \"${TELEGRAM_WEBHOOK_SECRET}\",
       \"allowed_updates\": [\"message\", \"callback_query\"]
     }" | python3 -m json.tool
   ```
2. Verify registration with `getWebhookInfo`:
   ```bash
   curl -s "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo" | python3 -m json.tool
   ```
   Check that:
   - `url` matches `https://<your-project-ref>.supabase.co/functions/v1/telegram-webhook`
   - `pending_update_count` is `0` (or drains to `0` after sending `/start`)
   - `last_error_message` is absent
3. **Recovering from a wrong URL or mismatched secret**:
   - Update `TELEGRAM_WEBHOOK_SECRET` with `npx supabase secrets set TELEGRAM_WEBHOOK_SECRET=...`, re-run the `setWebhook` command above with the exact matching secret and URL, then re-check `getWebhookInfo`.
4. **Operational Security Maintenance (Removing Staff & Rotating Secrets)**:
   - **Remove a dashboard admin**: Delete their row from `public.admins` (effective immediately on the next request) and optionally delete/ban them in Supabase Auth.
   - **Remove a Telegram staff member**: Update `TELEGRAM_STAFF_USER_IDS` via `npx supabase secrets set` (excluding their numeric ID) and remove them from the private staff group.
   - **Rotate bot token or webhook secret**: Generate a new token in `@BotFather` (`/revoke`) or a new webhook secret, update Edge secrets via `npx supabase secrets set`, and re-run `setWebhook` above.

**Visible sign of success:** `getWebhookInfo` returns `"ok": true` with your exact `telegram-webhook` URL and no `last_error_message`, and sending `/start` to your bot in private chat replies with **Browse Menu**, **My Stamps**, and **Reorder Last Drink**.

---

## Stage 8 — Activate and Test the 5-Minute Schedule & Owner Summary

1. **Activate the Supabase Cron job** in SQL Editor:
   ```sql
   select public.set_scheduled_jobs_cron_active(true);
   ```
2. **Test the owner daily summary immediately (without waiting for midnight)**:
   Use the secret-authenticated workshop preview mode on `scheduled-jobs`. It executes the real `get_sales_report` SQL query and sends a clearly labeled `[PREVIEW — Workshop Test Summary]` message to `TELEGRAM_OWNER_CHAT_ID` without touching production `owner_summary:YYYY-MM-DD` dedupe keys:
   ```bash
   read -p "Supabase Project Ref: " PROJECT_REF
   read -s -p "CRON_SECRET: " CRON_SECRET && echo
   read -p "Phnom Penh Date (YYYY-MM-DD): " TEST_DATE

   curl -s -X POST "https://${PROJECT_REF}.supabase.co/functions/v1/scheduled-jobs" \
     -H "Content-Type: application/json" \
     -H "X-Cron-Secret: ${CRON_SECRET}" \
     -d "{\"mode\":\"preview_owner_summary\",\"date\":\"${TEST_DATE}\"}"
   ```
3. **Verify the scheduled 5-minute run** in SQL Editor after waiting 5 minutes:
   ```sql
   select jobid, status, return_message, start_time
   from cron.job_run_details
   order by start_time desc
   limit 5;
   ```
4. **Delivery guarantee note**: All database mutations (order creation, stamp earning/redemption, daily summary job keys) are idempotent. Because Telegram does not provide an exactly-once network send guarantee, a rare network interruption occurring *after* Telegram accepts a message and *before* `finish_notification_job` records `sent` could cause a retry to send a duplicate message without duplicating any order or loyalty stamps.

**Visible sign of success:** The owner receives the `[PREVIEW — Workshop Test Summary]` message on Telegram, and `cron.job_run_details` shows `status = 'succeeded'`.

---

## Stage 9 — Run Locally, Configure Shop KHQR, and Add Your First Real Drink

1. From the project root, install dependencies and start the Vite dev server:
   ```bash
   npm install
   npm run dev
   ```
2. Open `http://localhost:3000/login` and sign in with your confirmed staff email and password from Stage 4.
3. Go to **Settings**:
   - Confirm the shop title (`Bamnang Coffee`), enter real Phnom Penh pickup instructions, upload your real merchant KHQR image (JPEG/PNG, max 5 MB), and click **Save settings**.
   - Verify the KHQR preview appears.
4. Go to **Menu**:
   - Click **Add drink**, enter a real drink name, description, positive USD price (for example, `2.50`), upload a real JPEG/PNG drink photo, check **Available to order on Telegram**, and click **Create drink**.
5. **Testing in AI Studio Preview**:
   - If you preview the frontend from an AI Studio preview URL (for example, `https://ais-dev-....run.app`), add that exact HTTPS origin (comma-separated, no trailing slash) to your `ALLOWED_ORIGINS` Edge Function secret so browser calls to `admin-actions` pass CORS.

**Visible sign of success:** Your drink appears with its photo on **Menu** as Available, and tapping **Browse Menu** in your Telegram bot displays that drink with its real USD price and photo.

---

## Stage 10 — Deploy to Cloudflare Workers Static Assets

1. Authenticate Wrangler with your Cloudflare account from the project root:
   ```bash
   npx wrangler login
   ```
2. Build and deploy using the exact deployment command:
   ```bash
   npm run build && npx wrangler deploy
   ```
3. Copy the deployed HTTPS origin printed by Wrangler (for example, `https://bamnang-coffee.<your-subdomain>.workers.dev`).
4. **Update Supabase Auth Site URL**:
   - In Supabase Dashboard, go to **Authentication → URL Configuration**.
   - Set **Site URL** to your exact deployed HTTPS origin (`https://bamnang-coffee.<your-subdomain>.workers.dev`) and click **Save**.
5. **Update Edge Function CORS `ALLOWED_ORIGINS`**:
   ```bash
   npx supabase secrets set ALLOWED_ORIGINS="http://localhost:3000,https://bamnang-coffee.<your-subdomain>.workers.dev"
   ```
6. **If you connect Git-based Cloudflare Workers builds**:
   - In Cloudflare Dashboard → **Workers & Pages → bamnang-coffee → Settings → Build → Variables and Secrets**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as **Build variables** (not runtime secrets).
   - Vite embeds `VITE_*` variables into the static bundle at compile time. Whenever you change a build variable, trigger a new build and deployment.
   - Keep `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, and `TELEGRAM_STAFF_USER_IDS` strictly inside Supabase — **never** add them to Cloudflare.
7. **Verify SPA deep-link routing**:
   - Open `https://bamnang-coffee.<your-subdomain>.workers.dev/orders` directly in a new tab → confirm it loads the React app (not a 404) and redirects to `/login` when signed out.
   - Sign in, navigate to `/reports`, and press browser Refresh → confirm `/reports` stays loaded and renders the report cleanly.

**Visible sign of success:** Opening `/orders` directly and refreshing `/reports` on your `workers.dev` URL loads the SPA with zero 404s and enforces the admin auth guard.

---

## Stage 11 — End-to-End Workshop Verification Checklist

Run these live checks using your own accounts and real uploads (never rely on fictional seeded sales):

- [ ] **Empty dashboard**: Before the first order, **Overview** shows `$0.00`, `0` cups, `0` completed orders, and `"No completed orders today"`.
- [ ] **Non-admin denied**: Sign in with a second confirmed Auth user NOT in `public.admins` → sees `"This account does not have dashboard access"` with a working Sign out button.
- [ ] **Menu photo & modifiers**: Add a drink with a real photo and USD price → browse in Telegram → select Hot/Iced, Sugar 0%/50%/100%, Qty 1–5 → verify `✓` checkmarks update cleanly in place.
- [ ] **Stale sold-out button rejected**: Leave a drink screen open in Telegram, mark the drink sold out in `/menu`, then tap **Continue** → bot rejects the stale selection and returns the updated menu.
- [ ] **Pickup flow**: Choose **Pickup** → review shows your configured pickup instructions and exact USD total.
- [ ] **Delivery with native location**: Choose **Delivery** → bot shows `"Delivery fee: $0.00 (no additional fee)"` and sends a native reply keyboard with **Share Delivery Location** → share a real location → reply keyboard is removed and Google Maps destination link is shown for confirmation.
- [ ] **KHQR & real slip received by staff**: Proceed to payment → bot sends your private merchant KHQR image and exact USD total → upload a real payment-slip photo → tap **Submit Order** → staff group receives the order summary, slip photo, delivery map link (for delivery), and **Approve & Mark as Done** / **Approve & Prepare** buttons.
- [ ] **Replacement slip on the same order**: In `/orders/:id`, click **Request replacement** with a short reason → customer receives the note and **Upload Replacement Slip** button → customer uploads a new photo → same order number and charge total remain unchanged, and staff group receives the updated slip.
- [ ] **Staff authorization enforced**: Forward a staff group order message to a non-staff user (or have a non-staff user tap a button) → Telegram rejects the tap without mutating the order.
- [ ] **Preparing & Done (web and Telegram)**: Move an order to **Preparing** and then **Done** from both the web dashboard and the staff group → staff group buttons disable, customer receives one fulfillment-specific ready message (`"ready for pickup"` or `"prepared for delivery"`), and dashboard updates.
- [ ] **No duplicate stamps on repeat tap**: Tap a completed order action twice (or submit concurrently) → reports already done and awards zero extra stamps.
- [ ] **Customer history & reorder at current price**: Rename or change the drink's price in `/menu`, check `/orders/:id` (old snapshot preserved) and `/customers/:id` (order history + stamp balance), then tap **Reorder Last Drink** in Telegram → opens with last drink/temp/sugar at the **new current price** and asks for fresh quantity/fulfillment/payment.
- [ ] **Loyalty redemption (real orders)**: Earn 10 stamps using real completed workshop orders (for example, two completed paid orders of 5 cups each = 10 stamps; do not edit stamps manually in the database). On the next order, toggle **Use 10 stamps for 1 free cup**:
  - 1 cup with reward → `$0.00`, skips KHQR & slip upload, earns `0` stamps when done.
  - 3 cups at `$2.00` with reward → `$4.00`, deducts 10 stamps at submit, earns `2` stamps when done.
- [ ] **Daily & weekly reports**: Check `/reports` for both Daily and Weekly views → confirm Asia/Phnom_Penh boundaries, Monday week start, redeemed cups included in total cups, and free cups contributing `$0.00` revenue.
- [ ] **Owner preview & scheduled run**: Run the Stage 8 preview curl command → owner receives summary; check `cron.job_run_details` and **Settings → Integration Status** after a 5-minute cycle.

---

## Stage 12 — Common Errors and Fixes

| Symptom / Error | Likely Cause | Fix |
| --- | --- | --- |
| **"Supabase is not configured" screen** | `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is blank or malformed. | Fill both values in `.env`, then stop and restart `npm run dev`. |
| **Deployed Cloudflare site still shows old or blank Supabase config** | Vite bakes `VITE_*` variables into static files at build time. | Update build variables in Cloudflare (or `.env` locally) and re-run `npm run build && npx wrangler deploy`. |
| **Login succeeds, then shows "This account does not have dashboard access"** | The Auth user UUID is missing from `public.admins`. | Copy the user's UID from **Authentication → Users** and insert it into `public.admins`. |
| **RLS or Storage permission denied when uploading menu photo or KHQR** | Signed-in user is not in `public.admins`, file is > 5 MB, or file is not JPEG/PNG (e.g. WebP/HEIC). | Verify membership in `public.admins` and convert the image to JPEG or PNG under 5 MB. |
| **401 Invalid JWT on `admin-actions`** | Expired browser session, wrong `VITE_SUPABASE_ANON_KEY`, or gateway `verify_jwt` mismatch with project signing keys. | Sign out and sign back in; redeploy `admin-actions` with `--no-verify-jwt` so in-function `getUser(token)` handles verification cleanly. |
| **Browser CORS error calling `admin-actions`** | Current origin (such as `http://localhost:3000`, AI Studio preview, or `workers.dev`) is missing from `ALLOWED_ORIGINS` or has a trailing slash. | Run `npx supabase secrets set ALLOWED_ORIGINS="https://your-exact-origin"` with no trailing `/`. |
| **Bot never receives updates** | Webhook not registered, wrong function URL, or function not deployed. | Run `getWebhookInfo` (Stage 7) and inspect `url` and `last_error_message`. |
| **Webhook returns `401 Unauthorized`** | `secret_token` sent to `setWebhook` does not match Edge secret `TELEGRAM_WEBHOOK_SECRET`. | Re-set `TELEGRAM_WEBHOOK_SECRET` and re-run `setWebhook` with the identical secret. |
| **`getUpdates` fails with `409 Conflict: can't use getUpdates method while webhook is active`** | A webhook is already registered on the bot. | `getUpdates` only works before `setWebhook` (or temporarily after calling `deleteWebhook`). Re-register the webhook when finished. |
| **Staff group never receives order notifications (`chat not found`)** | Leading minus sign dropped from `TELEGRAM_STAFF_CHAT_ID`, or group upgraded to a supergroup (`-100...`). | Re-check the group's exact negative `chat.id` and update `TELEGRAM_STAFF_CHAT_ID`. |
| **Owner summary fails with `403 Forbidden: bot can't initiate conversation with a user`** | Owner has not sent `/start` to the bot from their private Telegram account yet. | Open a private chat with the bot from the owner's account, send `/start`, then click **Retry failed notifications** in `/settings`. |
| **Staff group buttons say "Only authorized staff inside the staff group can use this button"** | Tapping user's numeric ID is not in `TELEGRAM_STAFF_USER_IDS`, or message was forwarded outside the staff group. | Add the staff member's numeric Telegram user ID (never `@username`) to `TELEGRAM_STAFF_USER_IDS`. |
| **Customer sees "Paid checkout is temporarily unavailable"** | No merchant KHQR image has been uploaded in `/settings`. | Open **Settings**, upload your merchant KHQR JPEG/PNG, and click **Save settings**. |
| **Native location button does not work** | Telegram only supports `KeyboardButton.request_location` in private chats, never in groups or inline keyboards. | Customers must interact with the bot in a 1-on-1 private chat; `telegram-webhook` automatically enforces private chat and uses a ReplyKeyboard. |
| **Payment slip image fails to load on `/orders/:id`** | `TELEGRAM_BOT_TOKEN` is invalid, CORS blocks `admin-actions`, or the session expired. | Verify `ALLOWED_ORIGINS` and `TELEGRAM_BOT_TOKEN`, refresh the page, and click **Retry slip load**. |
| **Telegram `429 Too Many Requests`** | Temporary Telegram rate limit hit during bursts. | `scheduled-jobs` automatically reads `retry_after` and retries the job; no manual intervention is needed unless a job reaches `failed`, in which case use **Settings → Retry failed notifications**. |
| **Cron runs fail or owner summary never sends** | Vault `bamnang_cron_secret` does not match Edge secret `CRON_SECRET`, `bamnang_functions_base_url` is wrong, `bamnang_install_date` is missing, or cron is still inactive. | Compare Vault secrets with `CRON_SECRET`, confirm `select public.set_scheduled_jobs_cron_active(true);`, and inspect `cron.job_run_details`. |
| **Wrong business day totals near midnight** | Comparing UTC timestamps instead of Phnom Penh time (`UTC+07:00`). | All reports use half-open `[start, next_start)` intervals in `Asia/Phnom_Penh` filtered by `completed_at`. Remember pending/preparing orders appear only after completion. |
| **Cloudflare Workers returns 404 on `/orders` or refreshing `/reports`** | `wrangler.jsonc` missing `not_found_handling: "single-page-application"` or stale build output. | Confirm `wrangler.jsonc` contains `"assets": { "directory": "./dist", "not_found_handling": "single-page-application" }` and re-run `npm run build && npx wrangler deploy`. |
