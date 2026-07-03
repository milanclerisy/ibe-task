'use strict';

const DEFAULT_SUFFIX = '.ibe.stayntouch.com';

// Each deployment targets exactly one environment (prod or dev), so exactly one
// suffix is valid. Configure via SITE_URL_SUFFIX; defaults to the prod suffix.
function getValidSuffix() {
  return process.env.SITE_URL_SUFFIX || DEFAULT_SUFFIX;
}

// Accepts https://host.suffix/, http://host.suffix, or bare host.suffix.
// Strips protocol and trailing slashes, then validates against the configured suffix.
function normalizeSiteUrlDomain(value) {
  const domain = String(value || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');

  const suffix = getValidSuffix();
  const isValid = domain.length > 0 && domain.toLowerCase().endsWith(suffix.toLowerCase());

  if (!isValid) {
    throw new Error(`Invalid --newUrl "${value}" — domain must end with ${suffix}`);
  }

  return domain;
}

module.exports = { normalizeSiteUrlDomain, getValidSuffix };
