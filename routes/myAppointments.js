const express = require('express');
const appointmentService = require('../services/appointmentService');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const notice = req.session.appointmentNotice || '';
  delete req.session.appointmentNotice;
  const bookings = appointmentService.getBookingsByEmail(req.session.user.email);
  res.render('my-appointments', {
    clinicName: 'Lakeside Medical Clinic',
    area: 'JLT, Dubai',
    address: 'Cluster X, JLT, Dubai',
    tagline: 'Expert care, close to home',
    phone: 'Phone number to be added',
    bookings,
    notice,
  });
});

router.post('/:id/cancel', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.sendStatus(404);
  }

  const booking = appointmentService
    .getBookingsByEmail(req.session.user.email)
    .find((appointment) => appointment.id === id);
  if (!booking) {
    return res.sendStatus(404);
  }

  if (booking.status !== 'Cancelled') {
    appointmentService.updateStatus(id, 'Cancelled');
    req.session.appointmentNotice = 'Your appointment has been cancelled.';
  } else {
    req.session.appointmentNotice = 'This appointment is already cancelled.';
  }
  return res.redirect('/my-appointments');
});

module.exports = router;
