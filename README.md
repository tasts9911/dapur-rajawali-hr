# Dapur Rajawali HR

Staff registration, GPS attendance, leave, payroll, payslips and bilingual contracts for
Dapur Rajawali (TASTS GROUP ENTERPRISE).

- **Website:** static files in `public/` hosted on Vercel (no build step).
- **Backend:** Supabase — Google sign-in, Postgres with row-level security, file storage, and the
  `send-mail` Edge Function that sends every email from `dapur.rajawali26@gmail.com`.

## Who can get in
1. Anyone signs in with a Google account, then fills in the registration form
   (name, phone, *register as* Staff / Department Head / Admin).
2. The account stays locked until a Super Admin or Admin approves it in **Users** (top bar).
   Admins are told by email when someone registers.
3. `tasts90@gmail.com` and `dapur.rajawali26@gmail.com` are always Super Admin.
   Only a Super Admin can give someone Admin access.

| Access | Sees |
|---|---|
| Staff / Department Head | their own registration, contract, attendance, leave and payslips |
| Admin / Super Admin | everything (Today, Staff, Attendance, Leave, Payroll, System map, Settings) |

## Set up (one time)
1. **Supabase** – new project → SQL editor → run `supabase/migrations/20261129000000_init.sql`.
2. **Google sign-in** – Google Cloud Console → OAuth client (Web). Authorised redirect URI:
   `https://<project-ref>.supabase.co/auth/v1/callback`. Paste the client ID/secret into
   Supabase → Authentication → Providers → Google.
3. **Supabase → Authentication → URL configuration** – Site URL
   `https://dapur-rajawali-hr.vercel.app`; add the same to Redirect URLs.
4. **Email** – turn on 2-Step Verification for dapur.rajawali26@gmail.com, create an
   *App password*, then: Supabase → Edge Functions → deploy `send-mail`
   (code in `supabase/functions/send-mail`) and add secrets
   `GMAIL_USER=dapur.rajawali26@gmail.com`, `GMAIL_APP_PASSWORD=…`,
   `SITE_URL=https://dapur-rajawali-hr.vercel.app`.
5. Put the project URL and anon key in `public/config.js`.
6. **Vercel** – Add New → Project → import this GitHub repo → Framework *Other* → Deploy.
   Project name `dapur-rajawali-hr` gives `https://dapur-rajawali-hr.vercel.app`.
