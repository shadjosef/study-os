#!/usr/bin/env node
/**
 * Send a concise, high-signal note directly into a Study-OS user's
 * Chat -> Messages -> Gemini Notes inbox (so key updates, shortcuts,
 * and audit answers never get drowned in long LLM threads).
 *
 * Usage:
 *   node tools/send_agent_note.mjs --title "Fullscreen & Tutor Audit" --body "..." [--category tip|update|answer|note] [--to Shadlite]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WORKER_BASE = process.env.STUDY_OS_API || 'https://shadjosef-study-os.shadjosef-study-os.workers.dev';
const TOKEN_FILE = path.join(os.homedir(), '.config/study-os/admin-token');

function readToken() {
  if (process.env.STUDY_OS_ADMIN_TOKEN) return process.env.STUDY_OS_ADMIN_TOKEN.trim();
  if (fs.existsSync(TOKEN_FILE)) return fs.readFileSync(TOKEN_FILE, 'utf8').trim();
  throw new Error(`No admin token found at ${TOKEN_FILE} or STUDY_OS_ADMIN_TOKEN.`);
}

function parseArgs(argv) {
  const out = { title: '', body: '', category: 'note', sender: 'Gemini', to: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--title') out.title = argv[++i] || '';
    else if (a === '--body') out.body = argv[++i] || '';
    else if (a === '--category') out.category = argv[++i] || 'note';
    else if (a === '--sender') out.sender = argv[++i] || 'Gemini';
    else if (a === '--to') out.to = argv[++i] || '';
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.title || !args.body) {
  console.error('Usage: node tools/send_agent_note.mjs --title "..." --body "..." [--category tip|update|answer|note] [--to nickname]');
  process.exit(1);
}

const token = readToken();
const payload = {
  title: args.title,
  body: args.body,
  category: args.category,
  sender: args.sender,
  ...(args.to ? { nickname: args.to } : {}),
};

const res = await fetch(`${WORKER_BASE}/admin/agent-note`, {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${token}`,
    'Origin': 'https://studyos.no',
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(payload),
});
const data = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`Failed (${res.status}):`, data.error || JSON.stringify(data));
  process.exit(1);
}
console.log('Sent Gemini Note:', JSON.stringify(data));
