# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A church volunteer directory organized by geography. Volunteers self-register via SMS (Twilio), and admins can send bulk SMS/email messages to volunteers filtered by region/zone/neighborhood.

## Architecture

- **Frontend**: Plain HTML/CSS/JS in `public/` — no framework, no build step
- **Backend**: Cloudflare Workers (`src/worker.js` entry point) — routes to handlers in `src/workers/`
- **Data**: Google Sheets — published CSV for public reads, Sheets REST API for writes
- **SMS parsing**: Claude Haiku via `@anthropic-ai/sdk` — parses natural language registration messages
- **Conversation state**: Cloudflare Workers KV (`REGISTRATION_STATE` namespace, 24h TTL)
- **No SDKs for Twilio/SendGrid/Google** — all use direct `fetch()` calls (SDKs don't work on Workers)

## Commands

```bash
npm install                    # Install dependencies
npx wrangler dev               # Run worker locally
npx wrangler pages dev public  # Serve static files locally
npx wrangler deploy            # Deploy worker
npx wrangler secret put <KEY>  # Set a secret (TWILIO_ACCOUNT_SID, etc.)
```

## Key Files

- `src/worker.js` — Main router, maps `/api/*` paths to handlers
- `src/workers/sms-webhook.js` — Inbound SMS registration via Twilio + Haiku
- `src/workers/send-sms.js` — Outbound SMS to filtered volunteers
- `src/workers/send-email.js` — Outbound email to filtered volunteers
- `src/lib/twilio.js` — Twilio REST API helpers (send, validate webhook, TwiML)
- `src/lib/sendgrid.js` — SendGrid REST API helper
- `src/lib/sheets.js` — Google Sheets REST API + JWT auth via `crypto.subtle`
- `src/lib/haiku.js` — Claude Haiku integration for SMS parsing
- `public/js/directory.js` — Client-side CSV fetch + filterable directory rendering
- `public/js/admin.js` — Admin messaging UI

## Google Sheet Columns

Region | Zone | Neighborhood | Name | Phone | Email | Role | Active

Published CSV exposes only: Region, Zone, Neighborhood, Name, Role, Active (no contact info).

## Environment Variables / Secrets

`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `SENDGRID_API_KEY`, `SENDGRID_FROM_EMAIL`, `ANTHROPIC_API_KEY`, `GOOGLE_SHEETS_ID`, `GOOGLE_SERVICE_ACCOUNT_KEY`, `ADMIN_PASSWORD`
