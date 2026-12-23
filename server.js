const fs = require('node:fs');
const path = require('node:path');

const envFilePath = path.join(__dirname, '.env');
if (fs.existsSync(envFilePath)) {
  process.loadEnvFile(envFilePath);
}

const express = require('express');
const session = require('express-session');
const bookingRoutes = require('./routes/booking');
const authRoutes = require('./routes/auth');
const myAppointmentsRoutes = require('./routes/myAppointments');
const bookingSuccessRoutes = require('./routes/bookingSuccess');

const app = express();
const port = process.env.PORT || 3000;

if (!process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set in .env or the environment.');
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 8 * 60 * 60 * 1000,
  },
}));
app.use((req, res, next) => {
  res.locals.currentUser = req.session.user || null;
  res.locals.isHome = req.path === '/';
  res.locals.isBooking = req.path === '/booking';
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/booking', bookingRoutes);
app.use(bookingSuccessRoutes);
app.use(authRoutes);
app.use('/my-appointments', myAppointmentsRoutes);

app.get('/', (req, res) => {
  res.render('index', {
    clinicName: 'Lakeside Medical Clinic',
    area: 'JLT, Dubai',
    address: 'Cluster X, JLT, Dubai',
    tagline: 'Expert care, close to home',
    phone: 'Phone number to be added',
  });
});

app.listen(port, () => {
  console.log(`Lakeside Medical Clinic website listening on port ${port}`);
});
