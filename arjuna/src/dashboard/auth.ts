// Dashboard auth (spec §15.1): 6-digit PIN + signed session cookie, rate
// limited, no account system. This file contains the ONLY non-GET endpoint
// in the dashboard (the PIN form submit). It performs no domain writes and
// no SQL at all — the read-only CI check enforces both properties.
import crypto from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { env } from '../env.js';

// Session secret rotates each boot: restarts require PIN re-entry, which is
// acceptable for a single-owner tool and keeps zero secrets in the DB.
const SESSION_SECRET = crypto.randomBytes(32);
const SESSION_TTL_MS = 12 * 3_600_000;

const attempts = new Map<string, { n: number; resetAt: number }>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60_000;

function sign(payload: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}

export function makeSessionCookie(now = Date.now()): string {
  const exp = String(now + SESSION_TTL_MS);
  return `${exp}.${sign(exp)}`;
}

export function verifySessionCookie(cookie: string | undefined, now = Date.now()): boolean {
  if (!cookie) return false;
  const [exp, sig] = cookie.split('.');
  if (!exp || !sig) return false;
  const expected = sign(exp);
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  return Number(exp) > now;
}

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || now > rec.resetAt) {
    attempts.set(ip, { n: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  rec.n++;
  return rec.n > MAX_ATTEMPTS;
}

export function getCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.cookie ?? '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
}

export function requireAuth(req: Request, res: Response): boolean {
  if (!env.DASHBOARD_PIN) {
    res.status(503).send('Dashboard disabled: DASHBOARD_PIN not set.');
    return false;
  }
  if (verifySessionCookie(getCookie(req, 'arjuna_session'))) return true;
  res.redirect('/app/login');
  return false;
}

export function mountAuth(router: Router): void {
  router.get('/app/login', (_req, res) => {
    res.send(loginPage(''));
  });
  router.post('/app/login', (req, res) => {
    const ip = req.ip ?? 'unknown';
    if (rateLimited(ip)) {
      res.status(429).send(loginPage('Too many attempts. Wait 15 minutes.'));
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
    if (env.DASHBOARD_PIN && pin === env.DASHBOARD_PIN) {
      res.setHeader(
        'Set-Cookie',
        `arjuna_session=${makeSessionCookie()}; HttpOnly; SameSite=Strict; Path=/app; Max-Age=43200${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`
      );
      res.redirect('/app');
      return;
    }
    res.status(401).send(loginPage('Wrong PIN.'));
  });
}

function loginPage(error: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ARJUNA</title><style>
body{background:#faf6ee;color:#2b2823;font-family:Georgia,serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
form{text-align:center}h1{font-weight:normal;letter-spacing:.3em;font-size:1.1rem;color:#8a8378}
input{font-family:ui-monospace,Menlo,monospace;font-size:1.6rem;letter-spacing:.5em;width:8.5ch;text-align:center;border:1px solid #d8d2c4;background:#fffdf8;padding:.4em;border-radius:6px}
button{margin-top:1em;display:block;width:100%;padding:.6em;background:#b4551f;color:#faf6ee;border:none;border-radius:6px;font-size:1rem}
p.err{color:#a33;font-size:.85rem}</style></head><body>
<form method="post" action="/app/login"><h1>ARJUNA</h1>
<input name="pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autofocus autocomplete="off">
${error ? `<p class="err">${error}</p>` : ''}
<button type="submit">Enter</button></form></body></html>`;
}
