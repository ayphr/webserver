import { EMAIL_CODE_LENGTH, type PolicyPublishedUpdate, type PublishedPolicyKey } from '@common';
import MarkdownIt from 'markdown-it';
import { CLIENT_URL } from '../../env';

const LOGO_URL = `${CLIENT_URL}/logo.png`;

// Branding taken from src/index.css (dark theme).
const COLORS = {
  page: '#121212',
  surface: '#1a1a1a',
  elevated: '#262626',
  borderSubtle: '#333333',
  border: '#404040',
  textPrimary: '#fbfefb',
  textMuted: '#878787',
  textDim: '#4d4d4d',
  accentGreen: '#19c233',
};

const FONT_BASE = "'Ayphr Sans', -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FONT_MONO = "'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";
const emailMarkdown = new MarkdownIt({ html: false, breaks: true });

emailMarkdown.renderer.rules.paragraph_open = () =>
  `<p style="margin:0 0 12px;font-family:${FONT_BASE};font-size:14px;line-height:1.6;color:${COLORS.textMuted};text-align:left;">`;
emailMarkdown.renderer.rules.heading_open = (tokens, index) => {
  const tag = tokens[index]?.tag ?? 'h2';
  return `<${tag} style="margin:0 0 10px;font-family:${FONT_BASE};font-size:18px;line-height:1.4;font-weight:700;color:${COLORS.textPrimary};text-align:left;">`;
};
emailMarkdown.renderer.rules.bullet_list_open = () =>
  `<ul style="margin:0 0 12px;padding-left:22px;font-family:${FONT_BASE};font-size:14px;line-height:1.6;color:${COLORS.textMuted};">`;
emailMarkdown.renderer.rules.ordered_list_open = () =>
  `<ol style="margin:0 0 12px;padding-left:22px;font-family:${FONT_BASE};font-size:14px;line-height:1.6;color:${COLORS.textMuted};">`;
emailMarkdown.renderer.rules.list_item_open = () =>
  '<li style="padding:0 0 4px;text-align:left;">';
emailMarkdown.renderer.rules.blockquote_open = () =>
  `<blockquote style="margin:0 0 12px;padding-left:12px;border-left:3px solid ${COLORS.border};font-family:${FONT_BASE};font-size:14px;line-height:1.6;color:${COLORS.textMuted};">`;
emailMarkdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index]?.attrJoin('style', `color:${COLORS.accentGreen};text-decoration:underline;`);
  return renderer.renderToken(tokens, index, options);
};
emailMarkdown.renderer.rules.code_inline = (tokens, index) =>
  `<code style="padding:2px 4px;border-radius:4px;background-color:${COLORS.elevated};font-family:${FONT_MONO};font-size:13px;color:${COLORS.textPrimary};">${escapeHtml(tokens[index]?.content ?? '')}</code>`;
emailMarkdown.renderer.rules.fence = (tokens, index) =>
  `<pre style="margin:0 0 12px;padding:12px;border-radius:6px;background-color:${COLORS.elevated};white-space:pre-wrap;overflow-wrap:anywhere;"><code style="font-family:${FONT_MONO};font-size:13px;line-height:1.5;color:${COLORS.textPrimary};">${escapeHtml(tokens[index]?.content ?? '')}</code></pre>`;
emailMarkdown.renderer.rules.code_block = (tokens, index) =>
  `<pre style="margin:0 0 12px;padding:12px;border-radius:6px;background-color:${COLORS.elevated};white-space:pre-wrap;overflow-wrap:anywhere;"><code style="font-family:${FONT_MONO};font-size:13px;line-height:1.5;color:${COLORS.textPrimary};">${escapeHtml(tokens[index]?.content ?? '')}</code></pre>`;

function renderNotificationMarkdown(markdown: string): { html: string; text: string } {
  const html = emailMarkdown.render(markdown);
  const text = html
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<\/(p|h[1-6]|li|pre|blockquote|ul|ol|table|tr)>/gi, '\n')
    .replace(/<\/t[hd]>/gi, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { html, text };
}

const TITLE_BY_PURPOSE: Record<EmailCodePurpose, { subject: string; heading: string; intro: string }> = {
  register: {
    subject: 'Your Ayphr verification code',
    heading: 'Verify your email',
    intro: 'Enter this code to finish creating your Ayphr account.',
  },
  reset: {
    subject: 'Your Ayphr password reset code',
    heading: 'Reset your password',
    intro: 'Enter this code to reset the password for your Ayphr account.',
  },
  change: {
    subject: 'Your Ayphr email confirmation code',
    heading: 'Confirm your email',
    intro: 'Enter this code to confirm your new email address for your Ayphr account.',
  },
  login: {
    subject: 'Your Ayphr login code',
    heading: 'Verify your login',
    intro: 'We noticed a sign-in from a new device. Enter this code to finish signing in.',
  },
  staff_control: {
    subject: 'Your Ayphr staff verification code',
    heading: 'Verify system control change',
    intro: 'Enter this code to confirm your change to Ayphr system controls.',
  },
};

import type { EmailCodePurpose } from '../db/internal';

export function buildCodeEmail(params: {
  purpose: EmailCodePurpose;
  code: string;
  ttlMinutes: number;
}): { subject: string; html: string; text: string } {
  const meta = TITLE_BY_PURPOSE[params.purpose];
  const subject = meta.subject;
  const ttlText = params.ttlMinutes === 1 ? '1 minute' : `${params.ttlMinutes} minutes`;

  const codeBox = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">
      <tr>
        <td align="center" style="padding:20px 16px;background-color:${COLORS.elevated};border:1px solid ${COLORS.borderSubtle};border-radius:10px;">
          <span style="font-family:${FONT_MONO};font-size:34px;font-weight:700;letter-spacing:0.35em;color:${COLORS.textPrimary};text-decoration:none;">${escapeHtml(params.code)}</span>
        </td>
      </tr>
    </table>
  `;

  const bodyHtml = `
    <tr>
      <td style="padding:8px 32px 0;text-align:center;">
        <h1 style="margin:0 0 8px;font-family:${FONT_BASE};font-size:22px;font-weight:700;letter-spacing:-0.01em;color:${COLORS.textPrimary};">${escapeHtml(meta.heading)}</h1>
        <p style="margin:0 0 4px;font-family:${FONT_BASE};font-size:15px;line-height:1.5;color:${COLORS.textMuted};">${escapeHtml(meta.intro)}</p>
        <p style="margin:0;font-family:${FONT_BASE};font-size:13px;color:${COLORS.textDim};">Enter the ${EMAIL_CODE_LENGTH}-digit code below.</p>
      </td>
    </tr>
    <tr>
      <td style="padding:0 32px;">${codeBox}</td>
    </tr>
    <tr>
      <td style="padding:0 32px 24px;text-align:center;">
        <p style="margin:0 0 6px;font-family:${FONT_BASE};font-size:13px;color:${COLORS.textMuted};">This code expires in <strong style="color:${COLORS.textPrimary};">${escapeHtml(ttlText)}</strong>.</p>
        <p style="margin:0;font-family:${FONT_BASE};font-size:12px;color:${COLORS.textDim};line-height:1.5;">If you didn't request this, you can ignore this email &mdash; nothing will happen.</p>
      </td>
    </tr>
  `;

  const html = renderLayout({ heading: meta.heading, bodyHtml, preview: `${meta.intro} Code: ${params.code}` });

  const text = `${meta.heading}

${meta.intro}

Your code: ${params.code}

This code expires in ${ttlText}.

If you didn't request this, you can ignore this email.

Ayphr
https://ayphr.com`;

  return { subject, html, text };
}

export type NotificationEmailParams = {
  heading: string;
  subject: string;
  intro: string;
  lines?: string[];
};

export function buildNotificationEmail(params: NotificationEmailParams): { subject: string; html: string; text: string } {
  const lines = params.lines ?? [];
  const intro = renderNotificationMarkdown(params.intro);
  const bodyRows = lines
    .map(
      (line) => `
    <tr>
      <td style="padding:4px 32px;text-align:center;">
        <p style="margin:0;font-family:${FONT_BASE};font-size:14px;line-height:1.5;color:${COLORS.textMuted};">${escapeHtml(line)}</p>
      </td>
    </tr>`,
    )
    .join('');

  const bodyHtml = `
    <tr>
      <td style="padding:8px 32px 0;text-align:left;">
        <h1 style="margin:0 0 8px;font-family:${FONT_BASE};font-size:22px;font-weight:700;letter-spacing:-0.01em;color:${COLORS.textPrimary};text-align:center;">${escapeHtml(params.heading)}</h1>
        <div>${intro.html}</div>
      </td>
    </tr>
    ${bodyRows}
    <tr>
      <td style="padding:16px 32px 24px;text-align:center;">
        <p style="margin:0;font-family:${FONT_BASE};font-size:12px;color:${COLORS.textDim};line-height:1.5;">If you didn't do this, you can secure your account by changing your password.</p>
      </td>
    </tr>
  `;

  const html = renderLayout({ heading: params.heading, bodyHtml, preview: intro.text });

  const text = `${params.heading}

${intro.text}

${lines.join('\n')}

If you didn't do this, you can secure your account by changing your password.

Ayphr
https://ayphr.com`;

  return { subject: params.subject, html, text };
}

type LayoutParams = { heading: string; bodyHtml: string; preview: string };

function renderLayout({ bodyHtml, preview }: LayoutParams): string {
  return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Ayphr</title>
  <!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
  <style>
    body, table, td, a { -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
    table, td { mso-table-lspace:0pt; mso-table-rspace:0pt; }
    img { -ms-interpolation-mode:bicubic; border:0; display:block; }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${COLORS.page};">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${COLORS.page};">${escapeHtml(preview)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${COLORS.page};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background-color:${COLORS.surface};border:1px solid ${COLORS.borderSubtle};border-radius:14px;">
          <tr>
            <td style="padding:28px 32px 0;text-align:center;">
              <img src="${LOGO_URL}" alt="Ayphr" width="140" style="display:block;margin:0 auto;border:0;outline:none;text-decoration:none;height:auto;max-width:140px;" />
            </td>
          </tr>
          ${bodyHtml}
        </table>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
          <tr>
            <td style="padding:16px 24px;text-align:center;">
              <p style="margin:0;font-family:${FONT_BASE};font-size:12px;color:${COLORS.textDim};line-height:1.5;">
                Sent by Ayphr &middot; <a href="https://ayphr.com" style="color:${COLORS.textMuted};text-decoration:none;">ayphr.com</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
export function buildTeamInviteEmail(params: {
  inviterUsername: string;
  inviteUrl: string;
  teamName?: string;
}): { subject: string; html: string; text: string } {
  const teamLabel = params.teamName ? params.teamName : 'their team';
  const subject = params.teamName
    ? `You have been invited to join ${params.teamName} on Ayphr`
    : 'You have been invited to join an Ayphr team';

  const html = `
    <div style="background:#121212;padding:32px 16px;font-family:'Ayphr Sans',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <div style="max-width:480px;margin:0 auto;background:#1a1a1a;border:1px solid #333333;border-radius:12px;padding:24px;">
        <h1 style="margin:0 0 12px;font-size:20px;color:#fbfefb;">Team invitation</h1>
        <p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#878787;">
          ${params.inviterUsername} has invited you to join ${teamLabel} on Ayphr.
        </p>
        <p style="margin:16px 0;">
          <a href="${params.inviteUrl}" style="display:inline-block;padding:10px 16px;background:#19c233;color:#121212;text-decoration:none;border-radius:8px;font-weight:600;">Accept invitation</a>
        </p>
        <p style="margin:0;font-size:12px;color:#4d4d4d;">If you did not expect this, you can ignore this email.</p>
      </div>
    </div>
  `;

  const text = `You have been invited to join ${teamLabel} on Ayphr by ${params.inviterUsername}. Accept: ${params.inviteUrl}`;

  return { subject, html, text };
}

const POLICY_LABELS: Record<PublishedPolicyKey, { title: string; path: string }> = {
  tos: { title: 'Terms of Service', path: '/policies/terms' },
  privacy: { title: 'Privacy Policy', path: '/policies/privacy' },
  refund: { title: 'Refund & Shipping Policy', path: '/policies/refunds' },
};

export function buildPolicyUpdateEmail(params: {
  policies: PolicyPublishedUpdate[];
}): { subject: string; html: string; text: string } {
  const names = params.policies.map((p) => POLICY_LABELS[p.key].title);
  const subject =
    names.length === 1
      ? `Ayphr ${names[0]} updated`
      : 'Ayphr policies updated';
  const heading = 'Updated Ayphr Policies';
  const introText =
    'We have updated our policies. Please review the changes before continuing to use your Ayphr account.';

  const itemsHtml = params.policies
    .map((policy) => {
      const meta = POLICY_LABELS[policy.key];
      const url = `${CLIENT_URL}${meta.path}`;
      return `
      <tr>
        <td style="padding:6px 32px;text-align:left;">
          <div style="padding:12px 16px;background-color:${COLORS.elevated};border:1px solid ${COLORS.borderSubtle};border-radius:10px;">
            <a href="${escapeHtml(url)}" style="font-family:${FONT_BASE};font-size:14px;font-weight:600;color:${COLORS.textPrimary};text-decoration:underline;">${escapeHtml(meta.title)}</a>
            <div style="margin-top:4px;font-family:${FONT_BASE};font-size:12px;color:${COLORS.textMuted};">Updated ${escapeHtml(policy.updatedDate)} (v${policy.version})</div>
          </div>
        </td>
      </tr>`;
    })
    .join('');

  const policiesUrl = `${CLIENT_URL}/policies`;
  const bodyHtml = `
    <tr>
      <td style="padding:8px 32px 12px;text-align:center;">
        <h1 style="margin:0 0 8px;font-family:${FONT_BASE};font-size:22px;font-weight:700;letter-spacing:-0.01em;color:${COLORS.textPrimary};">${heading}</h1>
        <p style="margin:0;font-family:${FONT_BASE};font-size:14px;line-height:1.6;color:${COLORS.textMuted};">${escapeHtml(introText)}</p>
      </td>
    </tr>
    ${itemsHtml}
    <tr>
      <td style="padding:18px 32px 24px;text-align:center;">
        <a href="${escapeHtml(policiesUrl)}" style="display:inline-block;padding:10px 18px;background-color:${COLORS.textPrimary};color:${COLORS.page};font-family:${FONT_BASE};font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;">Review Policies</a>
      </td>
    </tr>
  `;

  const html = renderLayout({ heading, bodyHtml, preview: introText });

  const itemLines = params.policies.map((policy) => {
    const meta = POLICY_LABELS[policy.key];
    return `- ${meta.title} (Updated ${policy.updatedDate}, v${policy.version}): ${CLIENT_URL}${meta.path}`;
  });

  const text = `${heading}

${introText}

${itemLines.join('\n')}

Review all policies: ${policiesUrl}

Ayphr
https://ayphr.com`;

  return { subject, html, text };
}

export type BillingEmailDetail = { label: string; value: string };

export type BillingEmailParams = {
  subject: string;
  heading: string;
  intro: string;
  details?: BillingEmailDetail[];
  ctaLabel?: string;
  ctaUrl?: string;
  footer?: string;
};

export function buildBillingEmail(params: BillingEmailParams): { subject: string; html: string; text: string } {
  const details = params.details ?? [];
  const detailsHtml = details.length > 0
    ? `
    <tr>
      <td style="padding:16px 32px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${COLORS.elevated};border:1px solid ${COLORS.borderSubtle};border-radius:10px;">
          ${details
            .map(
              (detail, index) => `
          <tr>
            <td style="padding:${index === 0 ? '12px' : '6px'} 16px ${index === details.length - 1 ? '12px' : '6px'};font-family:${FONT_BASE};font-size:13px;color:${COLORS.textMuted};text-align:left;">${escapeHtml(detail.label)}</td>
            <td style="padding:${index === 0 ? '12px' : '6px'} 16px ${index === details.length - 1 ? '12px' : '6px'};font-family:${FONT_BASE};font-size:13px;font-weight:600;color:${COLORS.textPrimary};text-align:right;">${escapeHtml(detail.value)}</td>
          </tr>`,
            )
            .join('')}
        </table>
      </td>
    </tr>`
    : '';

  const ctaHtml = params.ctaLabel && params.ctaUrl
    ? `
    <tr>
      <td style="padding:20px 32px 0;text-align:center;">
        <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;padding:10px 18px;background-color:${COLORS.textPrimary};color:${COLORS.page};font-family:${FONT_BASE};font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;">${escapeHtml(params.ctaLabel)}</a>
      </td>
    </tr>`
    : '';

  const footerText = params.footer ?? 'You can view or manage your billing settings anytime from your team dashboard.';
  const bodyHtml = `
    <tr>
      <td style="padding:8px 32px 0;text-align:center;">
        <h1 style="margin:0 0 8px;font-family:${FONT_BASE};font-size:22px;font-weight:700;letter-spacing:-0.01em;color:${COLORS.textPrimary};">${escapeHtml(params.heading)}</h1>
        <p style="margin:0;font-family:${FONT_BASE};font-size:14px;line-height:1.6;color:${COLORS.textMuted};">${escapeHtml(params.intro)}</p>
      </td>
    </tr>
    ${detailsHtml}
    ${ctaHtml}
    <tr>
      <td style="padding:20px 32px 24px;text-align:center;">
        <p style="margin:0;font-family:${FONT_BASE};font-size:12px;color:${COLORS.textDim};line-height:1.5;">${escapeHtml(footerText)}</p>
      </td>
    </tr>
  `;

  const html = renderLayout({ heading: params.heading, bodyHtml, preview: params.intro });

  const detailLines = details.map((detail) => `${detail.label}: ${detail.value}`);
  const textParts = [params.heading, '', params.intro];
  if (detailLines.length > 0) textParts.push('', ...detailLines);
  if (params.ctaLabel && params.ctaUrl) textParts.push('', `${params.ctaLabel}: ${params.ctaUrl}`);
  textParts.push('', footerText, '', 'Ayphr', 'https://ayphr.com');

  return { subject: params.subject, html, text: textParts.join('\n') };
}


export type SupportEmailParams = {
  subject: string;
  heading: string;
  intro: string;
  ticketNumber: number;
  ticketSubject: string;
  priorityLabel?: string;
  preview?: string;
  ctaLabel: string;
  ctaUrl: string;
};

export function buildSupportEmail(params: SupportEmailParams): { subject: string; html: string; text: string } {
  const details: BillingEmailDetail[] = [
    { label: 'Ticket', value: `#${params.ticketNumber}` },
    { label: 'Subject', value: params.ticketSubject },
    ...(params.priorityLabel ? [{ label: 'Priority', value: params.priorityLabel }] : []),
  ];

  const detailsHtml = `
    <tr>
      <td style="padding:16px 32px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${COLORS.elevated};border:1px solid ${COLORS.borderSubtle};border-radius:10px;">
          ${details
            .map(
              (detail, index) => `
          <tr>
            <td style="padding:${index === 0 ? '12px' : '6px'} 16px ${index === details.length - 1 ? '12px' : '6px'};font-family:${FONT_BASE};font-size:13px;color:${COLORS.textMuted};text-align:left;vertical-align:top;">${escapeHtml(detail.label)}</td>
            <td style="padding:${index === 0 ? '12px' : '6px'} 16px ${index === details.length - 1 ? '12px' : '6px'};font-family:${FONT_BASE};font-size:13px;font-weight:600;color:${COLORS.textPrimary};text-align:right;">${escapeHtml(detail.value)}</td>
          </tr>`,
            )
            .join('')}
        </table>
      </td>
    </tr>`;

  const previewHtml = params.preview
    ? `
    <tr>
      <td style="padding:12px 32px 0;">
        <div style="padding:12px 16px;background-color:${COLORS.elevated};border-left:3px solid ${COLORS.accentGreen};border-radius:6px;font-family:${FONT_BASE};font-size:13px;line-height:1.5;color:${COLORS.textPrimary};text-align:left;">
          ${escapeHtml(params.preview)}
        </div>
      </td>
    </tr>`
    : '';

  const footerText = 'Please do not reply to this email — replies are not monitored. Use the button above to view and respond in Ayphr.';

  const bodyHtml = `
    <tr>
      <td style="padding:8px 32px 0;text-align:center;">
        <h1 style="margin:0 0 8px;font-family:${FONT_BASE};font-size:22px;font-weight:700;letter-spacing:-0.01em;color:${COLORS.textPrimary};">${escapeHtml(params.heading)}</h1>
        <p style="margin:0;font-family:${FONT_BASE};font-size:14px;line-height:1.6;color:${COLORS.textMuted};">${escapeHtml(params.intro)}</p>
      </td>
    </tr>
    ${detailsHtml}
    ${previewHtml}
    <tr>
      <td style="padding:20px 32px 0;text-align:center;">
        <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;padding:10px 18px;background-color:${COLORS.textPrimary};color:${COLORS.page};font-family:${FONT_BASE};font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;">${escapeHtml(params.ctaLabel)}</a>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 32px 24px;text-align:center;">
        <p style="margin:0;font-family:${FONT_BASE};font-size:12px;color:${COLORS.textDim};line-height:1.5;">${escapeHtml(footerText)}</p>
      </td>
    </tr>
  `;

  const html = renderLayout({ heading: params.heading, bodyHtml, preview: params.intro });

  const textParts = [
    params.heading,
    '',
    params.intro,
    '',
    ...details.map((d) => `${d.label}: ${d.value}`),
    ...(params.preview ? ['', params.preview] : []),
    '',
    `${params.ctaLabel}: ${params.ctaUrl}`,
    '',
    footerText,
    '',
    'Ayphr',
    'https://ayphr.com',
  ];

  return { subject: params.subject, html, text: textParts.join('\n') };
}
