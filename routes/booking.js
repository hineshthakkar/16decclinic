const express = require('express');
const appointmentService = require('../services/appointmentService');
const requireAuth = require('../middleware/requireAuth');
const { createStripeClient, getBaseUrl } = require('../services/stripeClient');

const router = express.Router();

const doctors = {
  'General Physician': 'Dr. Sara Ahmed',
  ENT: 'Dr. Omar Khan',
  Dentist: 'Dr. Lina Haddad',
  Cardiologist: 'Dr. Raj Mehta',
};

const timeSlots = [];
for (let hour = 9; hour < 21; hour += 1) {
  for (const minute of [0, 30]) {
    timeSlots.push(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
  }
}

function getDubaiToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const dateParts = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

function renderBooking(res, {
  values = {},
  errors = {},
  step = 1,
  confirmed = false,
  bookingRecord = null,
  userEmail = '',
  status = 200,
} = {}) {
  return res.status(status).render('booking', {
    clinicName: 'Lakeside Medical Clinic',
    area: 'JLT, Dubai',
    address: 'Cluster X, JLT, Dubai',
    tagline: 'Expert care, close to home',
    phone: 'Phone number to be added',
    doctors,
    timeSlots,
    today: getDubaiToday(),
    values,
    errors,
    step,
    confirmed,
    bookingRecord,
    userEmail,
    isBooking: true,
  });
}

function validateDate(value, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return 'Choose a valid appointment date.';
  }

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.toISOString().slice(0, 10) !== value) {
    return 'Choose a valid appointment date.';
  }
  if (value < today) {
    return 'Choose today or a future date.';
  }
  if (date.getUTCDay() === 0) {
    return 'The clinic is closed on Sundays. Choose another date.';
  }
  return null;
}

router.get('/', requireAuth, (req, res) => {
  const userEmail = req.session.user ? req.session.user.email : '';
  return renderBooking(res, { values: { patientEmail: userEmail }, userEmail });
});

router.post('/', requireAuth, async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const userEmail = req.session.user ? req.session.user.email : '';
  const values = {
    specialty: typeof body.specialty === 'string' ? body.specialty : '',
    doctor: typeof body.doctor === 'string' ? body.doctor : '',
    date: typeof body.date === 'string' ? body.date : '',
    time: typeof body.time === 'string' ? body.time : '',
    patientName: typeof body.patientName === 'string' ? body.patientName.trim() : '',
    patientPhone: typeof body.patientPhone === 'string' ? body.patientPhone.trim() : '',
    patientEmail: userEmail || (typeof body.patientEmail === 'string' ? body.patientEmail.trim() : ''),
  };
  const errors = {};

  if (!Object.prototype.hasOwnProperty.call(doctors, values.specialty)) {
    errors.specialty = 'Choose a specialty from the list.';
  }
  if (!errors.specialty && values.doctor !== doctors[values.specialty]) {
    errors.doctor = 'Choose the doctor for your selected specialty.';
  }

  const dateError = validateDate(values.date, getDubaiToday());
  if (dateError) errors.date = dateError;
  if (!timeSlots.includes(values.time)) {
    errors.time = 'Choose an available appointment time.';
  }

  if (values.patientName.length < 2 || values.patientName.length > 100) {
    errors.patientName = 'Enter your name (2 to 100 characters).';
  }
  const phoneDigits = values.patientPhone.replace(/\D/g, '');
  if (!/^\+?[\d\s().-]+$/.test(values.patientPhone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
    errors.patientPhone = 'Enter a valid phone number with 7 to 15 digits.';
  }
  if (
    values.patientEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.patientEmail)
  ) {
    errors.patientEmail = 'Enter a valid email address.';
  }

  if (Object.keys(errors).length > 0) {
    let step = 1;
    if (errors.doctor) step = 2;
    if (errors.date || errors.time) step = 3;
    if (errors.patientName || errors.patientPhone || errors.patientEmail) step = 4;
    return renderBooking(res, { values, errors, step, userEmail, status: 400 });
  }

  const bookingRecord = appointmentService.createBooking({
    specialty: values.specialty,
    doctor: values.doctor,
    appointmentDateTime: `${values.date}T${values.time}:00`,
    patientName: values.patientName,
    patientPhone: values.patientPhone,
    patientEmail: values.patientEmail,
  });

  let stripe;
  let baseUrl;
  try {
    stripe = createStripeClient();
    baseUrl = getBaseUrl();
  } catch (error) {
    return res.status(503).render('booking-result', {
      clinicName: 'Lakeside Medical Clinic',
      area: 'JLT, Dubai',
      address: 'Cluster X, JLT, Dubai',
      tagline: 'Expert care, close to home',
      phone: 'Phone number to be added',
      bookingRecord,
      paymentCompleted: false,
      message: `${error.message} Your appointment is saved as Pending. No payment has been taken.`,
    });
  }

  try {
    const checkoutSession = await stripe.checkout.sessions.create({
      mode: 'payment',
      allowed_payment_method_types: ['card'],
      customer_email: bookingRecord.patientEmail,
      line_items: [{
        price_data: {
          currency: 'aed',
          unit_amount: 10000,
          product_data: {
            name: 'Refundable consultation deposit',
            description: 'AED 100 refundable consultation deposit',
          },
        },
        quantity: 1,
      }],
      metadata: { appointmentId: String(bookingRecord.id) },
      success_url: `${baseUrl}/booking-success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/booking`,
    });

    if (!checkoutSession.id || !checkoutSession.url) {
      throw new Error('Stripe returned a Checkout Session without an id or URL.');
    }

    const updatedBooking = appointmentService.setStripeSessionId(
      bookingRecord.id,
      checkoutSession.id
    );
    if (!updatedBooking) {
      throw new Error(`Could not save Stripe Checkout Session for appointment ${bookingRecord.id}.`);
    }
    return res.redirect(303, checkoutSession.url);
  } catch (error) {
    console.error('Stripe Checkout session creation failed:', error.message);
    return res.status(502).render('booking-result', {
      clinicName: 'Lakeside Medical Clinic',
      area: 'JLT, Dubai',
      address: 'Cluster X, JLT, Dubai',
      tagline: 'Expert care, close to home',
      phone: 'Phone number to be added',
      bookingRecord,
      paymentCompleted: false,
      message: 'We could not start secure Stripe Checkout. Your appointment is saved as Pending. No payment has been taken.',
    });
  }
});

module.exports = router;
