# PDF Power Tools — Replit Project

## Overview
A React Native / Expo mobile app for PDF manipulation tools (merge, split, compress, rotate, etc.).

## Tech Stack
- **Framework**: Expo (SDK 54) with Expo Router (file-based routing)
- **Language**: TypeScript
- **Package Manager**: pnpm (workspace monorepo)
- **State**: React Query + React Context
- **Build System**: Metro bundler via Expo

## Project Structure
```
/
├── mobile/              # Expo app
│   ├── app/             # Expo Router pages
│   │   ├── (tabs)/      # Tab navigation
│   │   └── screens/     # PDF tool screens
│   ├── components/      # Shared UI components
│   ├── context/         # React context providers
│   ├── utils/           # Utility functions
│   ├── server/          # Production static server (Node.js)
│   ├── scripts/         # Build scripts
│   ├── app.json         # Expo config (owner + projectId set)
│   └── eas.json         # EAS Build config
├── package.json         # Workspace root
└── pnpm-workspace.yaml
```

## Expo / EAS Configuration
- **Project ID**: `0edb20bb-f640-41d6-a1d8-54f5d89cea84`
- **Owner**: `mehadi68281095`
- **Android Package**: `com.pdfpowertools.app`
- **EAS Profile (APK)**: `preview` — builds an internal APK

## Workflows
- **Start application**: `cd mobile && PORT=5000 pnpm run dev` — runs Expo dev server on port 5000

## APK Build (EAS)
To build an APK, you need `EXPO_TOKEN` set as a secret, then run:
```bash
cd mobile && eas build --platform android --profile preview --non-interactive
```

## Environment Secrets Required
- `EXPO_TOKEN` — Expo account token for EAS build authentication
- `GITHUB_PERSONAL_ACCESS_TOKEN` — GitHub PAT (already referenced by user)
