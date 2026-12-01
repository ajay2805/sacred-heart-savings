# Sacred Heart of Jesus Church — Monthly Kulukal Savings
**Run by Ilinar Iyakam**

A mobile-responsive savings & Kulukal tracking web application that runs both **locally on Windows** (`data/savings.db`) and **in the cloud on Vercel + Turso** (100% free).

## Option A: Run Locally on Windows
1. Double-click **`Start Sacred Heart Savings.bat`** (or run `npm start`).
2. Open **http://localhost:3456** on this PC, or the Wi-Fi LAN URL shown in **Members & Settings** on phones on the same Wi-Fi.

## Option B: Deploy Free on Vercel + Turso (Access Anywhere)
### 1. Create a Free Turso Database
1. Sign up free at **https://turso.tech** (or install Turso CLI).
2. Create a database (e.g. `sacred-heart-savings`).
3. Copy your **Database URL** (`libsql://...turso.io`) and generate an **Auth Token**.

### 2. Deploy to Vercel
1. Push this project folder to a **GitHub repository** (or deploy with `npx vercel` from this folder).
2. In your Vercel project → **Settings → Environment Variables**, add:
   - `TURSO_DATABASE_URL` = your Turso `libsql://...` URL
   - `TURSO_AUTH_TOKEN` = your Turso auth token
3. Redeploy (or click **Deploy**). On first load, Vercel automatically creates all tables and seeds the 24 members (60 shares) and 10 months!

> **Important:** Immediately sign in as **Treasurer (`1234`)** and change the Admin PIN using the **PIN** button in the top bar.

### Migrating Existing Local Data to Vercel
If you already recorded entries locally in `data/savings.db`:
1. Sign in locally as **Treasurer** and click **Backup** to download the `.json` file.
2. Open your live Vercel URL, sign in as **Treasurer**, go to **Members & Settings → Restore JSON Backup**, and upload that `.json` file.
