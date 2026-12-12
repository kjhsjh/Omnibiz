import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, migrateDatabase, pingDatabase } from './db.js';
import { createDataRouter, HttpError } from './data-api.js';
import { createPosRouter } from './pos.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const distDir = path.join(projectRoot, 'dist');
const port = Number(process.env.PORT || 3001);
const jwtSecret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'omnibiz-local-development-secret-change-before-deploy-2026');
if (jwtSecret.length < 32 || (process.env.NODE_ENV === 'production' && jwtSecret.startsWith('replace-with-a-random-secret'))) {
  throw new Error('Définissez JWT_SECRET avec au moins 32 caractères aléatoires avant le démarrage.');
}

const app = express();
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(express.json({ limit: '1mb' }));

const allowedOrigin = process.env.CORS_ORIGIN;
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (allowedOrigin && origin === allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const memberLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false });

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization ?? '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) throw new HttpError(401, 'Authentification requise.');
    let claims;
    try { claims = jwt.verify(match[1], jwtSecret, { issuer: 'omnibiz-api', audience: 'omnibiz-web' }); } catch { throw new HttpError(401, 'Session invalide ou expirée.'); }
    const userId = claims.sub;
    const [rows] = await pool.execute(
      `SELECT u.id, u.email, p.full_name, p.locale, p.is_super_admin
         FROM auth_users u JOIN profiles p ON p.id=u.id WHERE u.id=? LIMIT 1`,
      [userId],
    );
    if (!rows.length) throw new HttpError(401, 'Compte introuvable.');
    req.user = { ...rows[0], is_super_admin: Boolean(rows[0].is_super_admin) };
    next();
  } catch (error) {
    next(error);
  }
}

function createSession(user) {
  const now = Math.floor(Date.now() / 1000);
  const token = jwt.sign({ sub: user.id }, jwtSecret, { expiresIn: '8h', issuer: 'omnibiz-api', audience: 'omnibiz-web' });
  return {
    access_token: token,
    token_type: 'bearer',
    expires_at: now + 8 * 60 * 60,
    user: {
      id: user.id,
      email: user.email,
      user_metadata: { full_name: user.full_name ?? '' },
    },
  };
}

function cleanEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 320;
}

const authRouter = express.Router();
authRouter.post('/auth/signup', authLimiter, async (req, res, next) => {
  const email = cleanEmail(req.body?.email);
  const password = String(req.body?.password ?? '');
  const fullName = String(req.body?.full_name ?? '').trim().slice(0, 180);
  const locale = ['fr', 'ar', 'en'].includes(req.body?.locale) ? req.body.locale : 'fr';
  if (!validEmail(email)) return res.status(400).json({ error: 'Adresse e-mail invalide.' });
  if (password.length < 8 || password.length > 200) return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const id = randomUUID();
    const passwordHash = await bcrypt.hash(password, 12);
    await connection.execute('INSERT INTO auth_users (id,email,password_hash) VALUES (?,?,?)', [id, email, passwordHash]);
    await connection.execute('INSERT INTO profiles (id,full_name,email,locale) VALUES (?,?,?,?)', [id, fullName, email, locale]);
    await connection.commit();
    const session = createSession({ id, email, full_name: fullName });
    res.status(201).json({ user: session.user, session });
  } catch (error) {
    await connection?.rollback().catch(() => {});
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Un compte utilise déjà cette adresse e-mail.' });
    next(error);
  } finally {
    connection?.release();
  }
});

authRouter.post('/auth/signin', authLimiter, async (req, res, next) => {
  const email = cleanEmail(req.body?.email);
  const password = String(req.body?.password ?? '');
  if (!validEmail(email) || !password) return res.status(400).json({ error: 'E-mail et mot de passe requis.' });
  try {
    const [rows] = await pool.execute(
      `SELECT u.id, u.email, u.password_hash, p.full_name
         FROM auth_users u JOIN profiles p ON p.id=u.id WHERE u.email=? LIMIT 1`,
      [email],
    );
    if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
      return res.status(401).json({ error: 'E-mail ou mot de passe incorrect.' });
    }
    const session = createSession(rows[0]);
    res.json({ user: session.user, session });
  } catch (error) { next(error); }
});

authRouter.post('/auth/signout', (_req, res) => res.json({ ok: true }));
authRouter.post('/auth/password', authLimiter, requireAuth, async (req, res, next) => {
  const password = String(req.body?.password ?? '');
  if (password.length < 8 || password.length > 200) return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
  try {
    const hash = await bcrypt.hash(password, 12);
    await pool.execute('UPDATE auth_users SET password_hash=? WHERE id=?', [hash, req.user.id]);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

authRouter.post('/auth/bootstrap-super-admin', authLimiter, requireAuth, async (req, res, next) => {
  let connection;
  try {
    connection = await pool.getConnection();
    const [locks] = await connection.execute("SELECT GET_LOCK('omnibiz_bootstrap_admin', 8) AS acquired");
    if (!Number(locks[0]?.acquired)) throw new HttpError(503, 'Initialisation administrateur occupée, réessayez.');
    const [admins] = await connection.execute('SELECT COUNT(*) AS total FROM profiles WHERE is_super_admin=TRUE');
    if (Number(admins[0].total) === 0) {
      const configuredEmail = cleanEmail(process.env.BOOTSTRAP_ADMIN_EMAIL);
      const developmentBootstrap = process.env.NODE_ENV !== 'production' && !configuredEmail;
      const emailMatches = configuredEmail && configuredEmail === cleanEmail(req.user.email);
      if (developmentBootstrap || emailMatches) {
        await connection.execute('UPDATE profiles SET is_super_admin=TRUE WHERE id=?', [req.user.id]);
      }
    }
    const [profileRows] = await connection.execute('SELECT is_super_admin FROM profiles WHERE id=?', [req.user.id]);
    await connection.execute("SELECT RELEASE_LOCK('omnibiz_bootstrap_admin')");
    res.json({ data: { is_super_admin: Boolean(profileRows[0]?.is_super_admin) } });
  } catch (error) {
    await connection?.execute("SELECT RELEASE_LOCK('omnibiz_bootstrap_admin')").catch(() => {});
    next(error);
  } finally { connection?.release(); }
});

app.use('/api', authRouter);
app.use('/api/query', memberLimiter, requireAuth, createDataRouter((_req, _res, next) => next()));
app.use('/api/pos', createPosRouter(requireAuth));

app.post('/api/tenant-users', memberLimiter, requireAuth, async (req, res, next) => {
  const action = String(req.body?.action ?? 'add');
  const caller = req.user;
  const tenantId = String(req.body?.tenant_id ?? '');

  try {
    if (action === 'reset_password') {
      if (!caller.is_super_admin) throw new HttpError(403, 'Réservé au Super Admin.');
      const targetId = String(req.body?.user_id ?? '');
      const password = String(req.body?.password ?? '');
      if (!targetId || password.length < 8) throw new HttpError(400, 'user_id et mot de passe (8 caractères min.) requis.');
      const hash = await bcrypt.hash(password, 12);
      const [updated] = await pool.execute('UPDATE auth_users SET password_hash=? WHERE id=?', [hash, targetId]);
      if (!updated.affectedRows) throw new HttpError(404, 'Compte introuvable.');
      return res.json({ ok: true });
    }

    if (!tenantId) throw new HttpError(400, 'tenant_id requis.');
    const [tenants] = await pool.execute('SELECT id, owner_id FROM tenants WHERE id=? LIMIT 1', [tenantId]);
    if (!tenants.length) throw new HttpError(404, 'Espace introuvable.');
    const tenant = tenants[0];
    if (!caller.is_super_admin && tenant.owner_id !== caller.id) throw new HttpError(403, 'Seul le propriétaire peut gérer les membres.');

    if (action === 'remove') {
      const targetId = String(req.body?.user_id ?? '');
      if (!targetId) throw new HttpError(400, 'user_id requis.');
      if (targetId === tenant.owner_id) throw new HttpError(400, 'Impossible de retirer le propriétaire.');
      await pool.execute('DELETE FROM tenant_users WHERE tenant_id=? AND user_id=?', [tenantId, targetId]);
      return res.json({ ok: true });
    }

    if (action !== 'add') throw new HttpError(400, 'Action non prise en charge.');
    const email = cleanEmail(req.body?.email);
    const fullName = String(req.body?.full_name ?? '').trim().slice(0, 180);
    const password = String(req.body?.password ?? '');
    const roleKey = String(req.body?.role ?? 'employee');
    const allowedRoles = new Set(['owner', 'manager', 'accountant', 'sales', 'employee', 'teacher', 'student', 'customer']);
    if (!validEmail(email)) throw new HttpError(400, 'Adresse e-mail invalide.');
    if (!allowedRoles.has(roleKey) || (roleKey === 'owner' && !caller.is_super_admin)) throw new HttpError(400, 'Rôle non autorisé pour cette opération.');

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existingUsers] = await connection.execute('SELECT id FROM auth_users WHERE email=? LIMIT 1', [email]);
      let userId = existingUsers[0]?.id;
      if (!userId) {
        if (password.length < 8) throw new HttpError(400, 'Compte inexistant : un mot de passe (8 caractères min.) est requis.');
        userId = randomUUID();
        const hash = await bcrypt.hash(password, 12);
        await connection.execute('INSERT INTO auth_users (id,email,password_hash) VALUES (?,?,?)', [userId, email, hash]);
        await connection.execute('INSERT INTO profiles (id,email,full_name,locale) VALUES (?,?,? ,\'fr\')', [userId, email, fullName]);
      } else {
        const [profiles] = await connection.execute('SELECT id FROM profiles WHERE id=? LIMIT 1', [userId]);
        if (!profiles.length) await connection.execute('INSERT INTO profiles (id,email,full_name,locale) VALUES (?,?,? ,\'fr\')', [userId, email, fullName]);
      }

      const [roles] = await connection.execute('SELECT id FROM roles WHERE `key`=? AND tenant_id IS NULL LIMIT 1', [roleKey]);
      const roleId = roles[0]?.id ?? null;
      await connection.execute(
        `INSERT INTO tenant_users (id,tenant_id,user_id,role_id,status) VALUES (?,?,?,?, 'active')
         ON DUPLICATE KEY UPDATE role_id=VALUES(role_id), status='active'`,
        [randomUUID(), tenantId, userId, roleId],
      );
      if (roleKey === 'owner') await connection.execute('UPDATE tenants SET owner_id=? WHERE id=?', [userId, tenantId]);
      await connection.commit();
      res.json({ ok: true, user_id: userId });
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally { connection.release(); }
  } catch (error) { next(error); }
});

app.get('/api/health', async (_req, res) => {
  try { await pingDatabase(); res.json({ status: 'ok', database: 'connected' }); }
  catch { res.status(503).json({ status: 'unavailable', database: 'disconnected' }); }
});

if (existsSync(distDir)) {
  app.use(express.static(distDir, { index: false, maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Route API introuvable.' });
  next();
});

app.use((error, _req, res, _next) => {
  const status = Number(error.status) || (error.code === 'ER_DUP_ENTRY' ? 409 : 500);
  if (status >= 500) console.error('[api]', error);
  const message = status >= 500 ? 'Erreur interne du serveur.' : error.message;
  res.status(status).json({ error: message });
});

async function waitForDatabase() {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try { await pingDatabase(); return; }
    catch (error) {
      if (attempt === 30) throw error;
      console.info(`[db] MySQL indisponible, nouvelle tentative ${attempt}/30`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

await waitForDatabase();
if (process.env.AUTO_MIGRATE !== 'false') await migrateDatabase();
app.listen(port, '0.0.0.0', () => console.info(`Omnibiz API prête sur le port ${port}`));
