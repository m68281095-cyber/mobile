# PDF Power Tools

A React Native / Expo mobile application for PDF manipulation, built with Expo Router and targeting iOS, Android, and Web platforms.

## Project Structure

```
/
├── mobile/                 # Expo React Native app
│   ├── app/                # Expo Router file-based routes
│   ├── components/         # Shared UI components
│   ├── context/            # React context providers
│   ├── constants/          # App-wide constants
│   ├── assets/             # Images, fonts, etc.
│   ├── utils/              # Utility functions
│   ├── server/             # Production static file server
│   │   ├── serve.js        # Node.js HTTP server (zero dependencies)
│   │   └── templates/      # Landing page HTML template
│   ├── scripts/
│   │   └── build.js        # Static build script for deployment
│   ├── app.json            # Expo configuration
│   ├── babel.config.js     # Babel with React Compiler
│   ├── metro.config.js     # Metro bundler config
│   └── package.json        # Mobile package dependencies
├── package.json            # Workspace root
└── pnpm-workspace.yaml     # pnpm monorepo config (mobile package)
```

## Tech Stack

- **Framework**: Expo SDK ~54 + Expo Router ~6
- **Language**: TypeScript
- **State**: React Query (@tanstack/react-query), React Context, AsyncStorage
- **Package Manager**: pnpm (monorepo workspace)
- **PDF Libraries**: pdf-lib, react-native-pdf
- **Build target**: React Native 0.81.5

## Development

The app runs as an Expo development server:
- **Workflow**: "Start application" — runs `expo start --web --port 5000 --host lan`
- **Web preview**: http://localhost:5000
- **Mobile**: Scan QR code in Expo Go app (iOS Camera or Android Expo Go)

## Deployment

Production deployment uses a two-step process:
1. **Build**: `pnpm run build` in `mobile/` — compiles iOS/Android bundles via Metro and writes static output to `mobile/static-build/`
2. **Serve**: `node server/serve.js` in `mobile/` — serves static bundles and a landing page

- **Deployment target**: autoscale
- **Port**: 5000

## Key Features

- PDF merging, splitting, compression
- Image-to-PDF conversion
- Camera capture for document scanning
- File system access for PDF manipulation

## Notes

- Some package versions are slightly out of date vs Expo 54 expectations (peer warnings), but the app runs correctly
- The `EXPO_PUBLIC_DOMAIN` env var is injected at build/dev time for proper asset URL generation
- Uses React Compiler (babel-plugin-react-compiler) for automatic memoization
