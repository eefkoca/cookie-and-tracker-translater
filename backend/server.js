import http from 'node:http';
import path from 'node:path';
import { createApp } from './app.js';
import { loadEnv } from './env.js';

loadEnv();   // reads ./.env if present (never committed: listed in .gitignore)
import { templateProvider, makeLlmProvider } from './providers.js';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1'; // bound to loopback: not reachable from the network
const provider = process.env.LLM_API_KEY
  ? makeLlmProvider({ apiKey: process.env.LLM_API_KEY, baseUrl: process.env.LLM_BASE_URL, model: process.env.LLM_MODEL })
  : templateProvider;
const validation = process.env.VALIDATION === '1'
  ? { file: path.resolve(process.env.VALIDATION_FILE || 'evidence/realworld/reports.jsonl') } : null;

http.createServer(createApp({ provider, validation, rateLimit: { windowMs: 60000, max: Number(process.env.RATE_LIMIT || 60) } }))
  .listen(PORT, HOST, () => {
    console.log(`[backend] listening on http://${HOST}:${PORT} (provider=${provider.name}, validation=${validation ? validation.file : 'off'}, node ${process.version})`);
  });
