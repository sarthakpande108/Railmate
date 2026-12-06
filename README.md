# RailMate

A speed-first Indian train journey preparation app with Tatkal-focused workflows.

## Priorities
- Minimal steps from journey inputs to train search
- Direct asynchronous API requests without page reloads
- Fresh seat availability enquiry on demand
- Saved journey and passenger details stored locally in the browser
- Tatkal opening countdown and official IRCTC booking handoff

## Run locally
```bash
npm install
cp .env.example .env.local
# Set RAILCORE_KEY in .env.local for local serverless-function testing
npm run dev
```

## Deploy on Vercel
- Framework: Vite
- Build command: `npm run build`
- Output directory: `dist`
- Add `RAILCORE_KEY` as a server-side Vercel Environment Variable (Production, Preview, Development).

## Security and booking boundary
The API key is read only by the serverless function and must never be exposed to browser code. RailMate is not IRCTC and does not book tickets or process payments. The official IRCTC site handles booking, CAPTCHA, OTP and payment. Use only authorised booking integrations for any future in-app booking capability.

## Provider contract
The serverless adapter currently targets RailCore endpoints for station search, route train search and seat availability. Verify the provider's latest endpoint schema and quota/class support before production use. Provider summaries may be stale; use the individual availability enquiry for a fresh check.

## Performance direction
Keep the critical search path lean: one search request, no blocking page navigation, explicit refresh for live seat enquiry, short provider timeout, and no third-party analytics on the Tatkal flow.