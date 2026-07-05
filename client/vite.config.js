import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server runs on 3001 deliberately: src/config/env.js's non-production
// CORS default allow-list is ['http://localhost:3000', 'http://localhost:3001']
// (see src/config/env.js) — running the client on 3001 means local
// development works against a locally-running API with zero extra CORS
// configuration on either side.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3001
  }
});
