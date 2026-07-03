'use strict';
const { expect } = require('chai');
const { normalizeSiteUrlDomain } = require('../../lib/site-url');

describe('normalizeSiteUrlDomain', () => {
  const originalSuffix = process.env.SITE_URL_SUFFIX;
  afterEach(() => {
    if (originalSuffix === undefined) delete process.env.SITE_URL_SUFFIX;
    else process.env.SITE_URL_SUFFIX = originalSuffix;
  });

  it('strips https:// and a trailing slash', () => {
    expect(normalizeSiteUrlDomain('https://newurl.ibe.stayntouch.com/'))
      .to.equal('newurl.ibe.stayntouch.com');
  });

  it('strips https:// with no trailing slash', () => {
    expect(normalizeSiteUrlDomain('https://newurl.ibe.stayntouch.com'))
      .to.equal('newurl.ibe.stayntouch.com');
  });

  it('strips http://', () => {
    expect(normalizeSiteUrlDomain('http://newurl.ibe.stayntouch.com'))
      .to.equal('newurl.ibe.stayntouch.com');
  });

  it('accepts a bare domain with no protocol', () => {
    expect(normalizeSiteUrlDomain('newurl.ibe.stayntouch.com'))
      .to.equal('newurl.ibe.stayntouch.com');
  });

  it('defaults to the prod suffix when SITE_URL_SUFFIX is unset', () => {
    delete process.env.SITE_URL_SUFFIX;
    expect(() => normalizeSiteUrlDomain('https://newurl.ibe.dev-nova.stayntouch.com'))
      .to.throw(/must end with \.ibe\.stayntouch\.com/);
  });

  it('throws for an unrecognized suffix', () => {
    expect(() => normalizeSiteUrlDomain('https://newurl.example.com'))
      .to.throw(/must end with/);
  });

  it('throws for an empty value', () => {
    expect(() => normalizeSiteUrlDomain('')).to.throw(/must end with/);
  });

  it('respects SITE_URL_SUFFIX to switch to the dev environment', () => {
    process.env.SITE_URL_SUFFIX = '.ibe.dev-nova.stayntouch.com';
    expect(() => normalizeSiteUrlDomain('https://newurl.ibe.stayntouch.com'))
      .to.throw(/must end with \.ibe\.dev-nova\.stayntouch\.com/);
    expect(normalizeSiteUrlDomain('https://newurl.ibe.dev-nova.stayntouch.com'))
      .to.equal('newurl.ibe.dev-nova.stayntouch.com');
  });
});
