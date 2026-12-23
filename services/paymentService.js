const appointmentService = require('./appointmentService');

async function verifyCheckoutSession(sessionId, stripe, patientEmail) {
  const bookingRecord = appointmentService.getBookingByStripeSessionId(sessionId);
  if (!bookingRecord || bookingRecord.patientEmail.toLowerCase() !== patientEmail.toLowerCase()) {
    return { outcome: 'not-found', bookingRecord: null };
  }

  const checkoutSession = await stripe.checkout.sessions.retrieve(sessionId);
  if (
    checkoutSession.id !== sessionId ||
    checkoutSession.metadata?.appointmentId !== String(bookingRecord.id)
  ) {
    return { outcome: 'invalid-session', bookingRecord };
  }

  if (checkoutSession.payment_status !== 'paid') {
    return { outcome: 'pending', bookingRecord };
  }

  const updatedBooking = appointmentService.updateStatusIfCurrent(
    bookingRecord.id,
    'Pending',
    'Booked'
  );
  return {
    outcome: 'paid',
    bookingRecord: updatedBooking || bookingRecord,
  };
}

module.exports = { verifyCheckoutSession };
