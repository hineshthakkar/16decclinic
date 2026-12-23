const express = require('express');
const paymentService = require('../services/paymentService');
const requireAuth = require('../middleware/requireAuth');
const { createStripeClient } = require('../services/stripeClient');

const router = express.Router();

function renderResult(res, { bookingRecord = null, paymentCompleted = false, message, status = 200 }) {
  return res.status(status).render('booking-result', {
    clinicName: 'Lakeside Medical Clinic',
    area: 'JLT, Dubai',
    address: 'Cluster X, JLT, Dubai',
    tagline: 'Expert care, close to home',
    phone: 'Phone number to be added',
    bookingRecord,
    paymentCompleted,
    message,
  });
}

router.get('/booking-success', requireAuth, async (req, res) => {
  const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id : '';
  if (!sessionId) {
    return renderResult(res, {
      message: 'The payment session could not be identified. No appointment payment has been confirmed.',
      status: 400,
    });
  }

  try {
    const stripe = createStripeClient();
    const result = await paymentService.verifyCheckoutSession(
      sessionId,
      stripe,
      req.session.user.email
    );
    if (result.outcome === 'not-found') {
      return renderResult(res, {
        message: 'We could not find an appointment for this payment session.',
        status: 404,
      });
    }
    if (result.outcome === 'invalid-session') {
      return renderResult(res, {
        bookingRecord: result.bookingRecord,
        message: 'The payment session did not match this appointment. Its status remains Pending.',
        status: 400,
      });
    }

    const paymentCompleted = result.outcome === 'paid';
    return renderResult(res, {
      bookingRecord: result.bookingRecord,
      paymentCompleted,
      message: paymentCompleted && result.bookingRecord.status === 'Booked'
        ? 'Your AED 100 refundable consultation deposit is paid and your appointment is confirmed.'
        : paymentCompleted
          ? 'Your deposit payment is confirmed, but the appointment status has changed. Please contact the clinic.'
          : 'Payment not completed. Your appointment remains Pending until the deposit is paid.',
    });
  } catch (error) {
    console.error('Stripe Checkout session verification failed:', error.message);
    return renderResult(res, {
      message: 'We could not verify the payment with Stripe. Your appointment remains Pending; please contact the clinic before trying again.',
      status: 502,
    });
  }
});

module.exports = router;
