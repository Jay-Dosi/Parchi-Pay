# Parchi-Pay (पर्ची-पे)

**A voice-first mandi settlement slip & khata web app for the arhtiya.**

Built for *India Runs on Voice* (Scaler × Wispr Flow, Round 2 — Track 04: Small Business). Runs in any desktop or phone browser (`360 px` to `1920 px`) with zero required API keys.

---

## Screenshots

- Aaj (Today — voice dictation, check strip, live review table): `docs/screenshots/aaj.png` *(placeholder path)*
- Bilingual Settlement Slip & Payout Panel (A5 / 58 mm print): `docs/screenshots/slip.png` *(placeholder path)*

---

## Quick Start

### 1. Docker (zero `.env` or API keys required)

```bash
docker compose up --build
```

Open `http://localhost:8080`. SQLite data persists in the `parchi-data` Docker volume across restarts.

### 2. Local Development (non-Docker)

Requires Node.js 22+.

```bash
npm install
npm run dev        # Fastify API (:8080) + Vite web (:5173, proxies /api)
```

### Docker Development (Vite HMR)

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Open `http://localhost:5173`. Vite hot reloads web changes; Fastify watches server changes. The API remains available on `http://localhost:8080`.

Other scripts:

```bash
npm run typecheck  # Strict TypeScript check across all workspaces
npm test           # Vitest (core + server + budget) + scripts/check-bans.mjs
npm run build      # Production build (core -> web -> server bundle)
npm start          # Run production server bundle on :8080
```

Smoke check (Docker):

```bash
bash scripts/smoke.sh
```

---

## Environment Variables

Copy `.env.example` to `.env` if you want to override defaults. The app starts and works cleanly **with no `.env` file**.

| Variable | Default | Purpose |
|---|---|---|
| `HOST_PORT` | `8080` | Host port mapped to container port `8080` |
| `PUBLIC_BASE_URL` | `http://localhost:8080` | Public URL used in verify links and QR text |
| `LOG_LEVEL` | `info` | Server log level (`fatal`, `error`, `warn`, `info`, `debug`) |
| `DEMO_ROUTES_ENABLED` | `true` | Enables "Load demo day" and "Reset data" routes |
| `LLM_ASSIST_ENABLED` | `false` | Enables optional Anthropic parser second-opinion |
| `ANTHROPIC_API_KEY` | `your-key-here` | Optional API key (placeholder values treated as not set) |
| `LLM_MODEL` | `claude-haiku-5-5` | Model ID for optional AI assist |
| `LLM_TIMEOUT_MS` | `4000` | Timeout in ms for optional AI assist |

### What works without a key?
- **Everything**: live Hindi/Hinglish/Devanagari voice & text parsing, exact integer-paise settlement engine, all 6 golden cases, compliance profiles (`demo` / `mp`), bilingual slip printing (A5 & 58 mm), UPI splitting + QR codes, farmer Khata, Dar rate card versions, Roj-naama, CSV exports, SHA-256 verification, and JSON backup/restore.
- Optional **AI assist** is available only when a valid key is configured; voice and text parsing work without one.

---

## How to Demo Without a Mic

1. Open the **Aaj** screen (`http://localhost:8080`).
2. Click **Sample boli ▸** under the textarea and tap any of the 6 seeded utterances (including the headline Soyabean deal, Devanagari, Hinglish number words, Bardana bags, Carry-forward advance, and Missing-bhav flag).
3. Or type directly into the auto-focused textarea (or dictate via Wispr Flow).
4. In **Hisaab**, click **Load demo day (12 slips)** to populate Khata, Roj-naama, pending UPI chunks, and void/reissue history in one click. The sample slips span five dates from two to four months before today, so today's report stays empty.

---

## Testing on a Phone (LAN & Mic Caveat)

1. Find your laptop's LAN IP (e.g. `192.168.1.42`) and open `http://192.168.1.42:8080` in your phone browser.
2. **Typing and Wispr Flow / OS keyboard dictation work everywhere.**
3. **In-app Web Speech API mic** requires a secure context (`https://` or `localhost`). On an `http://<lan-ip>:8080` origin, the app detects `!window.isSecureContext`, hides the mic button, and shows:
   *"Mic ke liye Chrome/Edge aur https ya localhost chahiye. Typing aur Wispr Flow chalte rahenge."*
   To test the in-app mic on a phone, expose `:8080` over an HTTPS tunnel or deploy behind HTTPS.

---

## Voice Parser Grammar Summary

`raw text → normalise → tokenise → number-phrase & lexicon tagging → slot filling → farmer match → ParsedDeal`

- **Numbers (0–99 + multipliers + fractions):** Latin & Devanagari words (`bayalis`, `बयालीस`, `chaar hazaar chhe sau pachaas`, `ek lakh nabbe hazaar...`), Devanagari & Latin digits (`४,६५०`, `1,25,000`), fractions (`dedh`, `dhai`, `sava`, `saade`, `paune`, `aadha`), percentages (`ek pratishat`, `1.5%`).
- **Slots:** Farmer (with transliteration-tolerant fuzzy matching + village disambiguation), Commodity (11 seeded crops), Weight (`quintal` + `kilo`, flags bare numbers without unit), Bhav (`bhav/rate/dar`), Deductions (`hamali`, `tulai`, `aadhat`, `bardana` + bag count, `mandi_fee`, plus `nahi`/`mat lagao` removal), Cash advances (`nagad/cash/advance/peshgi`), UPI hint.
- **Corrections (Flow B):** `bhav 4,700 kar do`, `hamali hata do`, `nagad 5000 kar do`, `gaon Depalpur`.
- **Transparency:** Recognised spans are highlighted in the mirrored transcript; unparsed tokens become visible chips. Missing required fields block **Pakka karo** and are never guessed.

---

## Golden Test Cases (verified in `packages/core/test/settlement.golden.test.ts`)

All cases use Indore sample rates (Hamali ₹8/q, Tulai ₹2/q, Aadhat 1%, profile `demo`) unless noted:

| # | Input | Gross (₹) | Deductions (₹) | Net (₹) | Cash Paid (₹) | Payable (₹) | Round-off / Notes |
|---|---|---|---|---|---|---|---|
| 1 | 42 q 30 kg @ 4,650, cash 4,000 | 1,96,695.00 | 2,389.95 | 1,94,305.05 | 4,000.00 | **1,90,305** | -0.05 · UPI 1,00,000 + 90,305 |
| 2 | 18 q @ 2,500, 40 bags × ₹18 | 45,000.00 | 1,350.00 | 43,650.00 | 0 | **43,650** | 0.00 · per-bag bardana |
| 3 | 7 q 5 kg @ 5,400, cash 3,500 | 38,070.00 | 451.20 | 37,618.80 | 3,500.00 | **34,119** | +0.20 · half-up rupee |
| 4 | 1 q @ 4,000, cash 5,000 | 4,000.00 | 50.00 | 3,950.00 | 5,000.00 | **0** | carry-forward ₹1,050.00 |
| 5 | 3 q 7 kg @ 4,333, aadhat 1.5% | 13,302.31 | 230.23 | 13,072.08 | 0 | **13,072** | -0.08 · half-up on paise |
| 6 | Case 1 under profile `mp` | 1,96,695.00 | 423.00 | 1,96,272.00 | 4,000.00 | **1,92,272** | aadhat ₹1,966.95 buyer-borne |

---

## Limitations (Round 2 Prototype)

- **No authentication / single-firm database:** Must sit behind a trusted network or reverse proxy with auth before production use.
- **No offline write queue:** Typing, live parsing, and preview continue to work offline in the browser, but confirming a slip requires server connectivity.
- **No real payment execution:** Generates standard `upi://pay` deep links and QR codes for the arhtiya's UPI app; manual confirmation (`Paid hua`) is recorded with optional UTR.
- **Illustrative rates & profiles (not legal advice):** Seeded mandi rates and `demo` / `mp` profiles are samples; verify with the local Mandi Samiti before real use.
- **No service worker in this round** (avoids stale-cache issues during rapid iteration).

---

## Built by Voice

Parchi-Pay was designed and built hands-free by dictating specifications, voice grammar rules, and engineering prompts using **Wispr Flow** — the same voice-first workflow the app brings to the mandi counter.
