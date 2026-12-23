const Stripe = require('stripe');

function createStripeClient() {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || !secretKey.startsWith('sk_test_')) {
    throw new Error('Stripe test mode requires STRIPE_SECRET_KEY to start with sk_test_.');
  }
  return new Stripe(secretKey);
}

function getBaseUrl() {
  const configuredBaseUrl = process.env.BASE_URL;
  if (!configuredBaseUrl) {
    throw new Error('BASE_URL must be set to the public base URL of this app.');
  }

  let baseUrl;
  try {
    baseUrl = new URL(configuredBaseUrl);
  } catch {
    throw new Error('BASE_URL must be a valid absolute HTTP or HTTPS URL.');
  }
  if (
    !['http:', 'https:'].includes(baseUrl.protocol) ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.pathname !== '/' ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    throw new Error('BASE_URL must be an origin such as https://clinic.example.');
  }
  return baseUrl.origin;
}

module.exports = { createStripeClient, getBaseUrl };
