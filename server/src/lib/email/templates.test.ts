import { describe, expect, it } from 'bun:test';
import { buildBillingEmail, buildNotificationEmail } from './templates';

describe('notification emails', () => {
  it('renders Markdown summaries in email-friendly HTML and plain text', () => {
    const email = buildNotificationEmail({
      subject: 'Daily report',
      heading: 'Daily report',
      intro: '## Device status\n\n**Two devices** are online.\n\n- Kitchen is stable.\n- [Open dashboard](https://ayphr.com/dashboard)',
    });

    expect(email.html).toContain('<h2');
    expect(email.html).toContain('<strong>Two devices</strong>');
    expect(email.html).toContain('<ul');
    expect(email.html).toContain('href="https://ayphr.com/dashboard"');
    expect(email.text).toContain('Two devices are online.');
    expect(email.text).toContain('- Kitchen is stable.');
    expect(email.text).toContain('Open dashboard (https://ayphr.com/dashboard)');
  });

  it('does not render raw HTML or unsafe link protocols', () => {
    const email = buildNotificationEmail({
      subject: 'Daily report',
      heading: 'Daily report',
      intro: '<script>alert(1)</script>\n\n[click](javascript:alert(1))',
    });

    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('href="javascript:');
    expect(email.html).toContain('&lt;script&gt;');
  });
});

describe('billing emails', () => {
  it('renders details, CTA button, and escaped content', () => {
    const email = buildBillingEmail({
      subject: 'Payment succeeded for Ayphr Pro',
      heading: 'Payment succeeded',
      intro: 'We received your payment for Ayphr <Pro>.',
      details: [
        { label: 'Plan', value: 'Pro' },
        { label: 'Amount paid', value: 'A$14.99' },
      ],
      ctaLabel: 'View invoice',
      ctaUrl: 'https://invoice.stripe.com/i/test',
    });

    expect(email.subject).toBe('Payment succeeded for Ayphr Pro');
    expect(email.html).toContain('Payment succeeded');
    expect(email.html).toContain('&lt;Pro&gt;');
    expect(email.html).toContain('A$14.99');
    expect(email.html).toContain('href="https://invoice.stripe.com/i/test"');
    expect(email.text).toContain('Plan: Pro');
    expect(email.text).toContain('Amount paid: A$14.99');
    expect(email.text).toContain('View invoice: https://invoice.stripe.com/i/test');
  });
});
