const express = require('express');
const bcrypt = require('bcryptjs');
const userService = require('../services/userService');

const router = express.Router();
const passwordRounds = 12;

function renderAuth(res, { mode, email = '', error = '', status = 200 }) {
  return res.status(status).render('auth', {
    clinicName: 'Lakeside Medical Clinic',
    area: 'JLT, Dubai',
    address: 'Cluster X, JLT, Dubai',
    tagline: 'Expert care, close to home',
    phone: 'Phone number to be added',
    mode,
    email,
    error,
  });
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((error) => (error ? reject(error) : resolve()));
  });
}

router.get('/register', (req, res) => {
  if (req.session.user) return res.redirect('/my-appointments');
  return renderAuth(res, { mode: 'register' });
});

router.post('/register', async (req, res) => {
  if (req.session.user) return res.redirect('/my-appointments');

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidEmail(email)) {
    return renderAuth(res, { mode: 'register', email, error: 'Enter a valid email address.', status: 400 });
  }
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return renderAuth(res, {
      mode: 'register',
      email,
      error: 'Choose a password with at least 8 characters and no more than 72 bytes.',
      status: 400,
    });
  }

  const passwordHash = await bcrypt.hash(password, passwordRounds);
  const user = userService.createUser(email, passwordHash);
  if (!user) {
    return renderAuth(res, {
      mode: 'register',
      email,
      error: 'An account with that email already exists. Please log in.',
      status: 409,
    });
  }

  await regenerateSession(req);
  req.session.user = { id: user.id, email: user.email };
  await saveSession(req);
  return res.redirect('/my-appointments');
});

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/my-appointments');
  return renderAuth(res, { mode: 'login' });
});

router.post('/login', async (req, res) => {
  if (req.session.user) return res.redirect('/my-appointments');

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  const user = isValidEmail(email) ? userService.getUserByEmail(email) : null;
  const passwordMatches = user ? await bcrypt.compare(password, user.passwordHash) : false;

  if (!passwordMatches) {
    return renderAuth(res, {
      mode: 'login',
      email,
      error: 'Email or password is incorrect.',
      status: 401,
    });
  }

  await regenerateSession(req);
  req.session.user = { id: user.id, email: user.email };
  await saveSession(req);
  return res.redirect('/my-appointments');
});

router.post('/logout', (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('connect.sid', { path: '/' });
    return res.redirect('/');
  });
});

module.exports = router;
