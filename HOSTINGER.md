# Deploying TFRC Wholesale Services on Hostinger

Guide for **Hostinger Node.js** (Deployments panel) and **Docker VPS**.

Repository Hostinger must use: https://github.com/samtfrc-projects/tfrc (Git remote `samtfrc`)
Branch: `main`. Do not connect Hostinger to `Pradev18/tfrc` (`origin`) or the unrelated `hostinger` remote.

---

## Hostinger Node.js panel (your setup)

Use these **exact settings** in **Websites → tfrcwholesale.com → Deployments → Settings and redeploy**:

| Setting | Value |
|---------|--------|
| Framework | Next.js |
| Branch | `main` |
| **Node version** | **22.x** (match Hostinger panel; verify on deploy) |
| Root directory | `./` |
| **Build command** | `TFRC_PRUNE_DEV=1 npm run build` |
| Package manager | `npm` |
| **Output directory** | `.next` |
| **Start command** | `npm start` |

> Critical: Default **`npm run build` / `npm start`** are the safe release scripts (same as `build:release` / `start:release`). They skip `prisma db push`, password changes, seed and backfill.  
> Release builds set `TFRC_STANDALONE=1` and stage `public` / `.next/static` / workers / catalogue cache into `.next/standalone` so Hostinger’s managed standalone `server.js` restart stays compatible (no `ensure-prod-db` on that path).  
> `TFRC_PRUNE_DEV=1` removes development packages (including vitest/tinypool) after a successful compile so they are not left on the Hostinger runtime filesystem. `.npmrc` keeps `production=false` only so install can complete Next/Prisma tooling before that prune.  
> Do **not** run `npm run hostinger:setup` on Neon during routine deploys — it still calls `ensure-prod-db` (`prisma db push`). Use it only for an explicit one-time bootstrap when approved.

### Environment variables (Hostinger panel)

**Remove** all `SMTP_*` variables — they are from the old visa site and are **not used** by this catalogue app.

**Use these** (copy from `env.tfrcwholesale.com.example`):

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DB?sslmode=require
TFRC_DATA_DIR=../tfrc-persistent
AUTH_SECRET=<your-secret>
AUTH_URL=https://tfrcwholesale.com
NEXT_PUBLIC_SITE_URL=https://tfrcwholesale.com
NEXT_PUBLIC_SITE_NAME=TFRC Wholesale Services
NEXT_PUBLIC_WHATSAPP_PHONE=97455049229
MEDIA_STORAGE=local
NODE_ENV=production
PORT=3000
```

### External Postgres (required — stops Hostinger data loss)

Hostinger Node redeploys wipe files inside the app folder. **SQLite must not be used in production.**

**Architecture (proper ecommerce):** one Neon project with three schemas — `auth` (login), `catalog` (products), `activity` (customer inquiries / reports). See `docs/DATA_ARCHITECTURE.md`. Do **not** create three separate Neon databases.

1. Neon Free project (Frankfurt) → copy `postgresql://…` into `DATABASE_URL`.
2. Optional but recommended: Cloudflare **R2** for images (`MEDIA_STORAGE=r2` + `R2_*` vars) so media loads via CDN and never dies on redeploy.
3. Keep `TFRC_DATA_DIR=../tfrc-persistent` only as a local fallback for non-R2 files.
4. Save and redeploy — `prisma db push` creates the three schemas + tables (empty).
5. `/admin` → **re-import each catalogue Excel (Replace)**. Data now lives in Neon and survives every code push.

**Do not** set `DATABASE_URL` to any `file:…` SQLite path.

**Zero data loss:** catalogues/products/logins/inquiries = Neon. Images = Cloudflare R2. Hostinger only gets **code updates**.

### After first successful build

Open **Hostinger Terminal / SSH** for the site and run once:

```bash
cd /path/to/your/app
npm run hostinger:setup
```

This creates the database and loads products + admin user.

Then **Save and redeploy** or restart the app.

### Admin login (change password immediately)

- URL: `https://tfrcwholesale.com/admin`
- Email: `info@tfrcwholesale.com`
- Password: use the securely provisioned administrator password

---

## Docker VPS (alternative)

## What you need

- Hostinger **VPS** or plan with **Node.js 20+** (not static hosting only)
- A domain pointed to your server (e.g. `shop.yourdomain.com`)
- SSL certificate (Let's Encrypt via Hostinger panel or Certbot)
- WhatsApp Business number for orders

---

## 1. Server setup

```bash
# SSH into your Hostinger VPS
ssh root@your-server-ip

# Install Docker (recommended)
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER

# Or install Node 20 without Docker
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

---

## 2. Upload the project

```bash
git clone <your-repo-url> /var/www/tfrc-catalogue
cd /var/www/tfrc-catalogue
```

Or upload via Hostinger File Manager / SFTP.

---

## 3. Environment variables

Copy `.env.example` to `.env` and fill in **production values**:

```env
# Database — Option A: SQLite with Docker volume (simple, single server)
DATABASE_URL="file:/app/prisma/prod.db"

# Database — Option B: PostgreSQL (recommended for heavy admin use)
# DATABASE_URL="postgresql://user:password@localhost:5432/tfrc?schema=public"
# Then change provider in prisma/schema.prisma to postgresql

# Auth — REQUIRED
AUTH_SECRET="paste-output-of-openssl-rand-base64-32"
AUTH_URL="https://shop.yourdomain.com"

# Site — REQUIRED (must match your live HTTPS domain)
NEXT_PUBLIC_SITE_URL="https://shop.yourdomain.com"
NEXT_PUBLIC_SITE_NAME="TFRC Wholesale Services"

# WhatsApp — must match Admin → WhatsApp settings
NEXT_PUBLIC_WHATSAPP_PHONE="97455049229"

# Meta ads (optional)
NEXT_PUBLIC_META_PIXEL_ID=""
META_DOMAIN_VERIFICATION=""
```

**Critical:** `NEXT_PUBLIC_SITE_URL` must be set **before** `npm run build`. Product links in WhatsApp messages use this URL.

Generate auth secret:

```bash
openssl rand -base64 32
```

---

## 4. Deploy with Docker (recommended)

```bash
cd /var/www/tfrc-catalogue

# Build with your production domain baked into the client bundle
export NEXT_PUBLIC_SITE_URL=https://shop.yourdomain.com
docker compose build

# First-time database setup
docker compose run --rm tfrc npx prisma db push
docker compose run --rm tfrc npm run db:seed

# Start
docker compose up -d
```

The app runs on port **3000**. Point Nginx/reverse proxy to it.

**Persistent data** (docker-compose mounts):
- `tfrc-db` — SQLite database file
- `tfrc-uploads` — admin-uploaded catalogue logos/images

---

## 5. Deploy without Docker

```bash
npm ci
npx prisma generate
npx prisma db push
npm run db:seed

# Build with production URL
NEXT_PUBLIC_SITE_URL=https://shop.yourdomain.com npm run build

# Run with PM2 (keeps app alive)
npm install -g pm2
pm2 start npm --name tfrc -- start
pm2 save
pm2 startup
```

Ensure `public/uploads/` persists and is writable.

---

## 6. Reverse proxy + SSL (Nginx example)

```nginx
server {
    listen 443 ssl http2;
    server_name shop.yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/shop.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/shop.yourdomain.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 7. Before going live — checklist

### Security
- [ ] Store the administrator password securely and rotate it when access changes
- [ ] Set strong `AUTH_SECRET`
- [ ] Never commit `.env` to git

### Site & WhatsApp (all catalogues)
- [ ] `NEXT_PUBLIC_SITE_URL` = your HTTPS domain
- [ ] Test order from **PawMart** (`/pawmart`) — message has correct link
- [ ] Test order from **Pro Tools** (`/hardware`) — link uses `/hardware/product/...`
- [ ] Test order from **Kitchen & Home** (`/household`) — link uses `/household/product/...`
- [ ] Test **multi-item cart** across catalogues — each item shows catalogue name + link
- [ ] Admin → **WhatsApp Settings** — phone & greeting match live messages
- [ ] Admin → **Customer activity** — orders are recorded
- [ ] Download **Excel export** from customer activity page

### Meta / WhatsApp Business catalog
- [ ] Register catalog feeds in Meta Commerce Manager:
  - `https://shop.yourdomain.com/api/feeds/meta-catalog/pawmart`
  - `https://shop.yourdomain.com/api/feeds/meta-catalog/hardware`
  - `https://shop.yourdomain.com/api/feeds/meta-catalog/household`
- [ ] Verify product `id` in feed matches WhatsApp catalog Content ID
- [ ] Add domain verification tag (`META_DOMAIN_VERIFICATION`)
- [ ] Set Meta Pixel ID if running ads

### Admin & content
- [ ] Upload catalogue logos — confirm they survive server restart
- [ ] Create/edit a test product in admin
- [ ] Import Excel for a catalogue if needed

### SEO
- [ ] Visit `/sitemap.xml` — URLs use production domain
- [ ] Visit `/robots.txt`

---

## 8. After deploy — smoke test URLs

| URL | Expected |
|-----|----------|
| `/` | Landing with all catalogues |
| `/pawmart` | PawMart store |
| `/hardware` | Pro Tools store |
| `/household` | Kitchen & Home store |
| `/admin` | Admin login |
| `/admin/inquiries` | Customer order records |
| `/api/feeds/meta-catalog/pawmart` | CSV product feed |

---

## 9. Updating the site

```bash
cd /var/www/tfrc-catalogue
git pull
export NEXT_PUBLIC_SITE_URL=https://shop.yourdomain.com
docker compose build
docker compose up -d
# Or: npm run build && pm2 restart tfrc
```

Run `npx prisma db push` if the schema changed.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| WhatsApp links show `localhost` | Rebuild with `NEXT_PUBLIC_SITE_URL` set |
| Admin login fails | Check `AUTH_SECRET` and `AUTH_URL` match domain |
| Uploads disappear | Mount `public/uploads` volume or use cloud storage |
| No products | Run `npm run db:seed` or import via admin |
| Prisma error on Windows dev | Normal — use `npx prisma db push` on server |
| Cloudflare “invalid/incomplete response” on Report | App was OOMing on 66k-row PDF/import. Redeploy latest: seeding is chunked; Print/PDF loads **500 rows per section**. Keep the upload tab open until seeding finishes. **No external PDF service needed.** |
| Report stuck PENDING | Open Reports → **Resume seed**, or open the report editor (it continues batches automatically) |

### Report module — Hostinger notes

- **No extra services to connect** (no Puppeteer, no paid PDF API, no Redis required).
- Cloudflare free proxy times out ~100s on a single request — that is why import/seed and print are **batched**.
- Start command uses `--max-old-space-size=2048` to reduce Node OOM risk.
- After pulling schema changes, redeploy so `prisma db push` / `ensure-prod-db` applies `uniqueItemCount` / `seedProgress` columns.

---

## Catalogues supported

WhatsApp order messages work the same for:

- **PawMart** (`/pawmart`) — pet products
- **Pro Tools** (`/hardware`) — tools & hardware
- **Kitchen & Home** (`/household`) — household items
- **Any new catalogue** created in Admin → Create catalogue

Each product link uses `/{catalogue-slug}/product/{slug}` automatically.
