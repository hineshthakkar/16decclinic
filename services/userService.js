const db = require('../data/db');

const insertUser = db.prepare(`
  INSERT INTO users (email, passwordHash)
  VALUES (?, ?)
  ON CONFLICT(email) DO NOTHING
`);
const selectUserByEmail = db.prepare(
  'SELECT id, email, passwordHash FROM users WHERE email = ? COLLATE NOCASE'
);

function createUser(email, passwordHash) {
  const result = insertUser.run(email, passwordHash);
  return result.changes > 0 ? selectUserByEmail.get(email) : null;
}

function getUserByEmail(email) {
  return selectUserByEmail.get(email) || null;
}

module.exports = {
  createUser,
  getUserByEmail,
};
