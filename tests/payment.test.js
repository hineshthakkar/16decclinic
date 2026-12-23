const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const express = require('express');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-payment-test-'));
process.env.DB_PATH = path.join(tempDir, 'payment-test.db');

const db = require('../data/db');
const appointmentService = require('../services/appointmentService');
const paymentService = require('../services/paymentService');

before(() => {
  assert.notEqual(path.resolve(process.env.DB_PATH), path.resolve('data/lakeside.db'));
});

after(() => {
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function createPendingBooking(sessionId, email) {
  const booking = appointmentService.createBooking({
    specialty: 'ENT',
    doctor: 'Dr. Omar Khan',
    appointmentDateTime: '2027-01-04T10:00:00',
    patientName: 'Test Patient',
    patientPhone: '1234567890',
    patientEmail: email,
  });
  return appointmentService.setStripeSessionId(booking.id, sessionId);
}

function fakeStripe({ appointmentId, paymentStatus }) {
  return {
    checkout: {
      sessions: {
        retrieve: async (requestedSessionId) => ({
          id: requestedSessionId,
          payment_status: paymentStatus,
          metadata: { appointmentId: String(appointmentId) },
        }),
      },
    },
  };
}

test('paid session changes its appointment to Booked', async () => {
  const booking = createPendingBooking('cs_test_paid', 'paid@example.com');
  const stripe = fakeStripe({
    sessionId: 'cs_test_paid',
    appointmentId: booking.id,
    paymentStatus: 'paid',
  });

  const result = await paymentService.verifyCheckoutSession(
    'cs_test_paid',
    stripe,
    'paid@example.com'
  );

  assert.equal(result.outcome, 'paid');
  assert.equal(result.bookingRecord.status, 'Booked');
  assert.equal(appointmentService.getBookingsByEmail('paid@example.com').length, 1);
});

test('unpaid session leaves its appointment Pending', async () => {
  const booking = createPendingBooking('cs_test_unpaid', 'unpaid@example.com');
  const stripe = fakeStripe({
    sessionId: 'cs_test_unpaid',
    appointmentId: booking.id,
    paymentStatus: 'unpaid',
  });

  const result = await paymentService.verifyCheckoutSession(
    'cs_test_unpaid',
    stripe,
    'unpaid@example.com'
  );

  assert.equal(result.outcome, 'pending');
  assert.equal(result.bookingRecord.status, 'Pending');
});

test('unknown session id changes no appointment and is not retrieved from Stripe', async () => {
  const booking = createPendingBooking('cs_test_known', 'unknown@example.com');
  let retrieveCalled = false;
  const stripe = {
    checkout: {
      sessions: {
        retrieve: async () => {
          retrieveCalled = true;
          throw new Error('Stripe should not be called for an unknown session.');
        },
      },
    },
  };

  const result = await paymentService.verifyCheckoutSession(
    'cs_test_unknown',
    stripe,
    'unknown@example.com'
  );

  assert.equal(result.outcome, 'not-found');
  assert.equal(retrieveCalled, false);
  assert.equal(appointmentService.getBookingsByEmail('unknown@example.com').length, 1);
  assert.equal(appointmentService.getBookingByStripeSessionId('cs_test_known').status, 'Pending');
  assert.equal(appointmentService.getBookingByStripeSessionId('cs_test_known').id, booking.id);
});

test('Checkout offers card and loading the paid success page twice is idempotent', async (t) => {
  const booking = createPendingBooking('cs_test_repeated', 'repeated@example.com');
  let retrieveCount = 0;
  let checkoutParams;
  class FakeStripe {
    constructor(secretKey) {
      assert.ok(secretKey.startsWith('sk_test_'));
      this.checkout = {
        sessions: {
          create: async (params) => {
            checkoutParams = params;
            return { id: 'cs_test_checkout', url: 'https://checkout.stripe.test/session' };
          },
          retrieve: async (sessionId) => {
            retrieveCount += 1;
            return {
              id: sessionId,
              payment_status: 'paid',
              metadata: { appointmentId: String(booking.id) },
            };
          },
        },
      };
    }
  }
  const stripePath = require.resolve('stripe');
  require.cache[stripePath] = {
    id: stripePath,
    filename: stripePath,
    loaded: true,
    exports: FakeStripe,
  };
  process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
  process.env.BASE_URL = 'https://clinic.example';

  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.use(express.urlencoded({ extended: false }));
  app.use((req, res, next) => {
    const email = req.path === '/booking' ? 'checkout@example.com' : 'repeated@example.com';
    req.session = { user: { email } };
    res.locals.currentUser = req.session.user;
    res.locals.isHome = false;
    res.locals.isBooking = req.path === '/booking';
    next();
  });
  app.use('/booking', require('../routes/booking'));
  app.use(require('../routes/bookingSuccess'));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const successUrl = `http://127.0.0.1:${server.address().port}/booking-success?session_id=cs_test_repeated`;
  const dateParts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const appointmentDate = new Date(Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day + 3));
  while (appointmentDate.getUTCDay() === 0) appointmentDate.setUTCDate(appointmentDate.getUTCDate() + 1);
  const checkoutResponse = await fetch(`http://127.0.0.1:${server.address().port}/booking`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      specialty: 'ENT',
      doctor: 'Dr. Omar Khan',
      date: appointmentDate.toISOString().slice(0, 10),
      time: '10:00',
      patientName: 'Checkout Patient',
      patientPhone: '1234567890',
      patientEmail: 'checkout@example.com',
    }),
  });
  assert.equal(checkoutResponse.status, 303);
  assert.equal(checkoutResponse.headers.get('location'), 'https://checkout.stripe.test/session');
  assert.deepEqual(checkoutParams.allowed_payment_method_types, ['card']);
  assert.equal(checkoutParams.line_items[0].price_data.currency, 'aed');
  assert.equal(checkoutParams.line_items[0].price_data.unit_amount, 10000);

  for (let visit = 0; visit < 2; visit += 1) {
    const response = await fetch(successUrl);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Deposit payment confirmed/);
  }

  assert.equal(retrieveCount, 2);
  assert.equal(
    appointmentService.getBookingByStripeSessionId('cs_test_repeated').status,
    'Booked'
  );
  assert.equal(appointmentService.getBookingsByEmail('repeated@example.com').length, 1);
});
