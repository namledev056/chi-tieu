# Chi tiêu

**English** · [Tiếng Việt](README.vi.md)

A personal expense tracker that runs entirely in your browser. Your data stays on your device (IndexedDB): no server, no account. If you want, you can share it with your partner through your own Supabase project. Amounts are in Vietnamese đồng (VND), and bill splitting uses VietQR bank-transfer codes.

## Features

- **Transactions**: log income and expenses by category, search, browse by month. A + key adds up several small amounts.
- **Scan a receipt or transfer screenshot**: pick or take a photo and the amount, date, note, income/expense and a likely category are filled in for you to check. Text is read on the device (Tesseract, Vietnamese model); the photo is never uploaded.
- **Overview**: total income, total spending, net balance and a per-category breakdown.
- **Monthly report**: spending for the month against the month before, a 6-month trend chart (tap a column to open that month), spending by day, and each category's change from last month. Every chart has a table view.
- **Debts**: credit cards and loans in one place: total owed, what's due this month with a one-tap Pay (saved as a "Debt payments" expense), a projected balance chart and when each debt is paid off. Add debts by hand or import a plan file (see below).
- **Savings**: goals with an optional target and deadline, deposits and withdrawals, and how much to put aside each month. Opened from the overview; savings are not counted as spending.
- **Budgets**: set monthly limits per category, or add to an existing limit.
- **Split bill**: split an expense between several people and generate a **VietQR** code for each share; scan a bank QR image to fill in the receiving account.
- **Share with family** (optional): create a household, send your partner the invite link, and you both see the same transactions, categories, budgets, debts and savings. No email or password. Each transaction shows who added it.
- **Backup**: CSV export and import.
- **Bilingual**: Vietnamese and English, switchable in Settings. Vietnamese is the default.
- **PWA**: install to your home screen and use it offline.

## Privacy

All data lives in your browser's IndexedDB. Without sharing set up, the app makes no external API calls, including when it creates or reads VietQR codes. Clearing your browser data deletes your data, so export a CSV regularly.

Sharing is off unless you configure it. When you create or join a household, your transactions, categories, budgets, debts and savings are sent to the Supabase project you configured, and the other members of the household can read them. Your receiving bank account and language setting stay on the device.

## Tech stack

[Next.js](https://nextjs.org) 16 · React 19 · TypeScript · [Dexie](https://dexie.org) (IndexedDB) · [Lucide](https://lucide.dev) icons · Playwright for end-to-end tests.

## Getting started

Requires Node.js 20 or later.

```bash
npm install
npm run dev        # http://localhost:3100
```

### Use it on your phone (same Wi-Fi)

```bash
npm run build && npm start
```

Open `http://<your-computer-name-or-IP>:3100` on your phone (for example `http://my-laptop.local:3100`), then choose "Add to Home Screen".

> The service worker and camera access (QR scanning) require HTTPS or `localhost`. Over a LAN IP, some browsers block the camera.

## Sharing with your partner (Supabase)

Sharing needs a Supabase project, and the free tier is enough. The app stays local-first: it reads and writes IndexedDB as before, works offline, and syncs changes in the background. If you both edit the same item, the later edit wins.

1. Create a project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, run [`supabase/schema.sql`](supabase/schema.sql). It creates the tables, row-level security and functions. It is safe to run again, and you should run it again after updating the app.
3. In **Authentication → Sign In / Providers**, turn on **Allow anonymous sign-ins**. The app has no sign-in screen: each device joins as an anonymous user.
4. Copy `.env.example` to `.env.local` and fill in the **Project URL** and the **publishable** key (`sb_publishable_…`) from **Project Settings → API Keys**. An older project's **anon** key also works, as `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Then rebuild (`npm run build && npm start`).
5. On your phone: **Settings → Share with family →** enter your name → **Create household → Invite your partner**. Send the link, or let them scan the QR code. They open it, enter their name, choose whether to add the data already on their phone or discard it, and tap **Join**.

A device is recognized by its browser data. If someone clears it or switches phones, send them a new invite link. The household's data stays on the other phone and in Supabase.

## Debt plan file

Debts → Import plan reads a JSON file. Importing again updates debts with the same name and replaces their plan.

```json
{
  "type": "chi-tieu/debts",
  "version": 1,
  "debts": [
    {
      "name": "Card A", "kind": "card", "balance": 10000000, "balanceDate": "2026-12-31",
      "monthly": 0, "rate": 2.5, "note": "",
      "plan": [
        { "month": "2027-01", "amount": 6000000, "interest": 200000 },
        { "month": "2027-02", "amount": 0, "payoff": true }
      ]
    }
  ]
}
```

`kind` is `card` or `loan`; amounts are whole VND. `monthly` is used for months not in `plan`; `rate` (%/month) when a plan month has no `interest`; `payoff` pays whatever is left that month.

## Testing

```bash
npx playwright install chromium   # first time only
npm run lint
npm run test:e2e
```

## Project structure

```
src/app/                 Next.js app router, manifest, service worker registration
src/features/finance/    All features: UI, IndexedDB (db.ts, repo.ts), VietQR (vietqr.ts), translations (i18n.tsx),
                         household sync (outbox.ts, sharing.ts, SharingSection.tsx)
supabase/schema.sql      Database schema for household sharing
public/sw.js             Service worker for offline use
e2e/                     Playwright tests
```

### Adding a language

Translations live in [`src/features/finance/i18n.tsx`](src/features/finance/i18n.tsx). Add a dictionary that satisfies the `Dict` type, register it in `DICTS` and `LANGS`, and TypeScript will flag any missing strings.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Sponsor

If this app is useful to you, you can support it through [GitHub Sponsors](https://github.com/sponsors/namlxuit056).

## License

[MIT](LICENSE)
