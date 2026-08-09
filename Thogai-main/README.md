# Thogai

Thogai is being built as a finance super-app journey:

1. Start with a local-first finance tracker (done)
2. Evolve into a secure backend-powered product (next)
3. Grow toward a UPI-like app with AI assistance (future)

The current web app code lives in `finance-tracker/`.

## What We Have Done

- Built a React + TypeScript finance tracker web app in `finance-tracker/`
- Implemented transaction management: add, edit, delete, and filtering
- Implemented dashboard analytics: income, expenses, net, trends, category split
- Implemented monthly budgets with progress and over-budget indicators
- Added local persistence with browser `localStorage`
- Added unit tests for finance calculations
- Added production build and lint support
- Added deployment setup options:
  - GitHub Pages workflow (`.github/workflows/deploy-finance-tracker.yml`)
  - Netlify config (`netlify.toml`)

## Current Product Scope

- Local-only finance tracking (per device/browser)
- No multi-user sync yet
- No payment rail integration yet

## What We Will Build Next (Sprint 1)

Focus: move from local-only prototype to secure backend-ready foundation.

### 1) INR Migration

- Switch all currency display and logic to INR format (`en-IN`, `INR`)
- Prepare backend amounts as integer paise (avoid float errors)

### 2) Backend Foundation

- Add secure API backend (TypeScript)
- Add authentication and session management
- Add APIs for transactions, categories, budgets, and user profile

### 3) Data Layer Refactor

- Introduce adapter/repository layer in frontend
- Keep local adapter for now, add API adapter next

### 4) Rule Engine Foundation

- Create schema for merchant/UPI-based category rules
- Prepare for auto-categorization feature

### 5) AI Key Security Foundation

- Add secure server-side encrypted storage for user-provided AI API keys
- Ensure no plaintext keys are stored in client-side storage

## Future Vision (North Star)

We are aiming for a UPI-like financial app experience with:

- Smart finance tracker
- UPI/merchant-aware categorization
- Investments module (similar to stock investment apps)
- Digital credit system features
- Recharge/bill convenience features
- AI chatbot + AI supervision layer

## Planned Future Features

### Automatic Category Separation by UPI ID

- If a merchant/UPI ID is tagged to a category (example: food/hotel) multiple times,
  the system can suggest and later auto-apply that category based on confidence.

### Investments

- Portfolio tracking first, then deeper integration paths.

### Digital Credit + Recharge

- Credit features and recharge/bill workflows in phased releases.

### AI Chatbot

- User can provide API key for AI provider
- Chatbot can give spending insights, anomaly cues, and financial guidance

## Security Direction (Critical)

Because future features involve payments, credit, and AI, security is a core requirement.

Baseline controls planned:

- Strong auth and session control
- Encryption in transit and at rest
- Secrets/key vault handling for AI keys
- Audit logs for sensitive actions
- Rate limits and abuse/fraud checks
- Validation and safe API boundaries

## Important Note on UPI

A true production UPI app requires regulated partner and compliance flows. Thogai will be designed in phases so UX and platform architecture are ready while integration maturity grows over time.

## Repository Pointers

- App source: `finance-tracker/`
- Netlify deploy config: `netlify.toml`
- GitHub Pages workflow: `.github/workflows/deploy-finance-tracker.yml`
