import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Keep session cookies first-party in local development and preview.
const proxy = Object.fromEntries(['/api/account', '/api/cart', '/api/orders'].map(path => [path, { target: 'http://127.0.0.1:8000' }]));
export default defineConfig({ plugins: [react()], server: { port: 5173, strictPort: true, proxy }, preview: { proxy } });
