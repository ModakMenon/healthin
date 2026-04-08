/**
 * auth.js — simple session-based auth, no external dependency
 * Users are defined in env vars / hardcoded for now.
 * Swap this file for Azure AD / LDAP later without touching server.js
 */

const USERS = [
  { username: process.env.ADMIN_USERNAME || 'admin',    password: process.env.ADMIN_PASSWORD || 'Admin@1234', role: 'Super Admin',  name: 'Administrator' },
  { username: 'uw_officer',  password: 'UWOfficer@1',  role: 'UW Officer',   name: 'UW Officer' },
  { username: 'uw_admin',    password: 'UWAdmin@1',    role: 'UW Admin',     name: 'UW Admin' },
  { username: 'pphc_ops',    password: 'PPHCOps@1',    role: 'PPHC Ops',     name: 'PPHC Ops' },
];

function findUser(username, password) {
  return USERS.find(u => u.username === username && u.password === password) || null;
}

function requireAuth(req, res, next) {
  if (process.env.SKIP_AUTH === 'true') {
    req.user = req.user || { username: 'dev', name: 'Dev User', role: 'Super Admin' };
    return next();
  }
  if (req.session?.user) { req.user = req.session.user; return next(); }
  return res.status(401).json({ error: 'Login required', loginUrl: '/login.html' });
}

function requireRole(...roles) {
  return (req, res, next) => requireAuth(req, res, () => {
    if (!roles.includes(req.user?.role)) return res.status(403).json({ error: `Access denied. Required: ${roles.join(' / ')}` });
    next();
  });
}

module.exports = { findUser, requireAuth, requireRole, USERS };
