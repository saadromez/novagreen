# NovaGreen Capital — Enterprise Investment, Commission & Project Fund Management Platform

Unified **Web Portal**, **Installable Windows Desktop App (`.exe`)**, and **Android Mobile App (`.apk`)** sharing one centralized **Supabase Cloud PostgreSQL Database** and **Backblaze B2 KYC Document Vault**.

---

## Monorepo Architecture

- `supabase/FULL_SCHEMA_SETUP.sql` — Complete idempotent PostgreSQL schema, RBAC templates, RLS policies, atomic `finalize_proposal_approval` RPC, and starter Sri Lanka zones/branches/plans.
- `packages/shared` (`@novagreen/shared`) — Shared TypeScript types, dynamic RBAC permission resolver, financial P&L / commission / payout calculators, and 25-district Sri Lanka SVG map coordinates.
- `apps/web` (`@novagreen/web`) — Next.js 15 App Router web portal & unified backend API (`/api/storage/*`, `/api/proposals/action`, `/api/admin/users`, `/api/health`) with Prodex-inspired UI, interactive split-screen Sri Lanka Map, and 1-click PDF & Excel (`.xlsx`) exports.
- `apps/desktop` (`@novagreen/desktop`) — Electron + `electron-builder` Windows Desktop installer bundling the standalone Next.js server or connecting to your hosted cloud URL.
- `apps/mobile` (`@novagreen/mobile`) — React Native / Expo Android app with territory drill-down cards, proposal submission, Expo Camera KYC capture to Backblaze B2, and commission/payout tracking.

---

## Quick Setup Guide

### 1. Initialize Supabase Cloud Database
1. Open your Supabase Dashboard -> **SQL Editor** -> **New query**.
2. Open `supabase/FULL_SCHEMA_SETUP.sql`, copy the entire file, paste it into the SQL Editor, and click **Run**.
3. The first user you register via the app's **Register First Super Admin** button is automatically promoted to `super_admin`.

### 2. Add Your Supabase Project ID
Your Supabase Publishable Key, Secret Key, JWT Secret, and Backblaze B2 (`novagreen`) keys are already pre-filled in:
- `apps/web/.env.local`
- `apps/mobile/.env.local`

Replace `YOUR_PROJECT_ID` in `NEXT_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_URL` with your Supabase Project Reference ID from **Project Settings -> General**:
```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
```

### 3. Run the Web Portal
```bash
npm run dev:web
```
Open `http://localhost:3000`. *(You can also click **Launch Interactive Executive Preview** on the login screen to explore all features and switch between Super Admin, Zonal, Regional, Branch, and BDO views immediately.)*

### 4. Build the Installable Windows Desktop App (`.exe`)
```bash
npm run build:web
npm run build --workspace=apps/desktop
```
The Windows NSIS Installer (`NovaGreen Capital Setup 1.0.0.exe`) and Portable executable will be generated inside `apps/desktop/release/`.

### 5. Run or Build the Android App (`.apk`)
```bash
cd apps/mobile
npm install
npx expo start
```
To generate a cloud-built installable Android `.apk` via Expo EAS:
```bash
npx eas-cli build -p android --profile preview
```
