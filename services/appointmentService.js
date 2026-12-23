const db = require('../data/db');

const insertBooking = db.prepare(`
  INSERT INTO appointments (
    specialty,
    doctor,
    appointmentDateTime,
    patientName,
    patientPhone,
    patientEmail,
    status
  ) VALUES (?, ?, ?, ?, ?, ?, ?)
`);
const selectBookingById = db.prepare('SELECT * FROM appointments WHERE id = ?');
const selectBookingByStripeSessionId = db.prepare(
  'SELECT * FROM appointments WHERE stripeSessionId = ?'
);
const selectBookingsByEmail = db.prepare(
  'SELECT * FROM appointments WHERE patientEmail = ? COLLATE NOCASE ORDER BY createdAt DESC, id DESC'
);
const selectBookingsByDate = db.prepare(
  'SELECT * FROM appointments WHERE substr(appointmentDateTime, 1, 10) = ? ORDER BY appointmentDateTime'
);
const changeBookingStatus = db.prepare('UPDATE appointments SET status = ? WHERE id = ?');
const changeBookingStatusIfCurrent = db.prepare(
  'UPDATE appointments SET status = ? WHERE id = ? AND status = ?'
);
const saveStripeSessionId = db.prepare(
  'UPDATE appointments SET stripeSessionId = ? WHERE id = ?'
);

function createBooking(booking) {
  const result = insertBooking.run(
    booking.specialty,
    booking.doctor,
    booking.appointmentDateTime,
    booking.patientName,
    booking.patientPhone,
    booking.patientEmail,
    'Pending'
  );
  const savedBooking = selectBookingById.get(result.lastInsertRowid);
  if (!savedBooking) {
    throw new Error('Booking was inserted but could not be retrieved.');
  }
  return savedBooking;
}

function getBookingByStripeSessionId(sessionId) {
  return selectBookingByStripeSessionId.get(sessionId) || null;
}

function setStripeSessionId(id, sessionId) {
  const result = saveStripeSessionId.run(sessionId, id);
  return result.changes > 0 ? selectBookingById.get(id) : null;
}

function getBookingsByEmail(email) {
  return selectBookingsByEmail.all(email);
}

function getBookingsByDate(date) {
  return selectBookingsByDate.all(date);
}

function updateStatus(id, status) {
  const result = changeBookingStatus.run(status, id);
  return result.changes > 0 ? selectBookingById.get(id) : null;
}

function updateStatusIfCurrent(id, expectedStatus, status) {
  changeBookingStatusIfCurrent.run(status, id, expectedStatus);
  return selectBookingById.get(id) || null;
}

module.exports = {
  createBooking,
  getBookingByStripeSessionId,
  getBookingsByEmail,
  getBookingsByDate,
  setStripeSessionId,
  updateStatus,
  updateStatusIfCurrent,
};
