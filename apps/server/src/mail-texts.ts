// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MailMessage } from './mail.ts';

/**
 * The languages emails are written in. The site's locale files are not part of the server's image, so these few texts
 * live here, in the three languages the maintainers write; any other language gets English.
 */
export const MAIL_LANGS = ['en', 'pt', 'es'] as const;
export type MailLang = (typeof MAIL_LANGS)[number];

export type MailKind = 'verify' | 'verifyTaken' | 'change' | 'changeTaken' | 'changeNotice' | 'discordNotice' | 'reset';

/** One email's words: the parts every email of the site is made of (see `renderMail`). */
interface Template {
  readonly subject: string;
  /** The heading inside the email. */
  readonly title: string;
  /** The line mail apps show after the subject, before the email is opened. */
  readonly preheader: string;
  /** Before the button: the greeting, then what the email is about. */
  readonly intro: (name: string) => readonly string[];
  /** The button's label, for the emails with a link. */
  readonly action?: string;
  /** After the button: how long the link works, and what to do if the player did not ask for it. */
  readonly after: readonly string[];
}

/** Sent instead of a confirmation when the address is already another account's, to whom the email then speaks. */
const TAKEN: Readonly<Record<MailLang, Template>> = {
  en: {
    subject: 'This email already has a ligungi account',
    title: 'You already have an account',
    preheader: 'Someone tried to use this email on another ligungi account.',
    intro: (name) => [
      `Hi ${name},`,
      `Someone tried to use this email on another ligungi account, but it already belongs to your account, ${name}. Each email can be used on one account only.`,
    ],
    after: [
      'If it was you, sign in to the account you already have ("Forgot your password?" gives you a new password), or use another email on the new one. If it was not you, there is nothing to do: your account stays as it was.',
    ],
  },
  pt: {
    subject: 'Este e-mail já tem uma conta no ligungi',
    title: 'Você já tem uma conta',
    preheader: 'Alguém tentou usar este e-mail em outra conta do ligungi.',
    intro: (name) => [
      `Olá, ${name}.`,
      `Alguém tentou usar este e-mail em outra conta do ligungi, mas ele já é o e-mail da sua conta, ${name}. Cada e-mail só pode ser usado em uma conta.`,
    ],
    after: [
      'Se foi você, entre na conta que já tem ("Esqueceu a senha?" dá uma senha nova) ou use outro e-mail na conta nova. Se não foi você, não precisa fazer nada: sua conta continua como estava.',
    ],
  },
  es: {
    subject: 'Este correo ya tiene una cuenta en ligungi',
    title: 'Ya tienes una cuenta',
    preheader: 'Alguien intentó usar este correo en otra cuenta de ligungi.',
    intro: (name) => [
      `Hola, ${name}:`,
      `Alguien intentó usar este correo en otra cuenta de ligungi, pero ya es el correo de tu cuenta, ${name}. Cada correo solo se puede usar en una cuenta.`,
    ],
    after: [
      'Si fuiste tú, inicia sesión en la cuenta que ya tienes ("¿Olvidaste tu contraseña?" te da una contraseña nueva) o usa otro correo en la cuenta nueva. Si no fuiste tú, no tienes que hacer nada: tu cuenta sigue como estaba.',
    ],
  },
};

const TEXTS: Readonly<Record<MailLang, Readonly<Record<Exclude<MailKind, 'verifyTaken' | 'changeTaken'>, Template>>>> = {
  en: {
    verify: {
      subject: 'Confirm your email on ligungi',
      title: 'Confirm your email',
      preheader: 'One click and your ligungi account is ready to play.',
      intro: (name) => [`Hi ${name},`, 'To confirm this is the email of your ligungi account, open the link below.'],
      action: 'Confirm my email',
      after: ['The link works once, for 3 days. If you did not ask for this, ignore this email.'],
    },
    change: {
      subject: 'Confirm your new email on ligungi',
      title: 'Confirm your new email',
      preheader: 'Confirm this address to use it on your ligungi account.',
      intro: (name) => [`Hi ${name},`, 'To use this address on your ligungi account, open the link below.'],
      action: 'Confirm this email',
      after: ['The link works once, for 3 days. Until then your account keeps its current email. If you did not ask for this, ignore this email.'],
    },
    changeNotice: {
      subject: 'Your ligungi email is being changed',
      title: 'Your email is being changed',
      preheader: 'Someone asked to change the email of your ligungi account.',
      intro: (name) => [
        `Hi ${name},`,
        'Someone signed in to your ligungi account asked to change its email to another address. Your account keeps this one until the new one is confirmed.',
      ],
      after: [
        'If it was not you, change your password now: that cancels the change of email and signs your account out on every other device. If you cannot sign in, use "Forgot your password?".',
      ],
    },
    discordNotice: {
      subject: 'A Discord account was linked to your ligungi account',
      title: 'A Discord account was linked',
      preheader: 'If it was not you, see what to do.',
      intro: (name) => [
        `Hi ${name},`,
        'Someone signed in to your ligungi account linked a Discord account to it. Unless you use two-step verification, whoever uses that Discord account can play on yours in the ligungi activity, inside Discord.',
      ],
      after: ['If it was not you, change your password now, which also signs your account out on every other device, and unlink Discord on the Account page.'],
    },
    reset: {
      subject: 'Reset your ligungi password',
      title: 'Reset your password',
      preheader: 'Choose a new password for your ligungi account.',
      intro: (name) => [`Hi ${name},`, 'To choose a new password for your ligungi account, open the link below.'],
      action: 'Choose a new password',
      after: [
        'The link works once, for 1 hour, and signs your account out everywhere. If you did not ask for this, ignore this email: your password stays the same.',
      ],
    },
  },
  pt: {
    verify: {
      subject: 'Confirme seu e-mail no ligungi',
      title: 'Confirme seu e-mail',
      preheader: 'Um clique e sua conta do ligungi está pronta para jogar.',
      intro: (name) => [`Olá, ${name}.`, 'Para confirmar que este é o e-mail da sua conta no ligungi, abra o link abaixo.'],
      action: 'Confirmar meu e-mail',
      after: ['O link funciona uma vez, por 3 dias. Se você não pediu isso, ignore este e-mail.'],
    },
    change: {
      subject: 'Confirme seu novo e-mail no ligungi',
      title: 'Confirme seu novo e-mail',
      preheader: 'Confirme este endereço para usá-lo na sua conta do ligungi.',
      intro: (name) => [`Olá, ${name}.`, 'Para usar este endereço na sua conta do ligungi, abra o link abaixo.'],
      action: 'Confirmar este e-mail',
      after: ['O link funciona uma vez, por 3 dias. Até lá, sua conta continua com o e-mail atual. Se você não pediu isso, ignore este e-mail.'],
    },
    changeNotice: {
      subject: 'O e-mail da sua conta no ligungi está sendo trocado',
      title: 'Seu e-mail está sendo trocado',
      preheader: 'Alguém pediu para trocar o e-mail da sua conta do ligungi.',
      intro: (name) => [
        `Olá, ${name}.`,
        'Alguém conectado à sua conta do ligungi pediu para trocar o e-mail dela por outro endereço. Sua conta continua com este até o novo ser confirmado.',
      ],
      after: [
        'Se não foi você, troque sua senha agora: isso cancela a troca de e-mail e desconecta sua conta dos outros aparelhos. Se não conseguir entrar, use "Esqueceu a senha?".',
      ],
    },
    discordNotice: {
      subject: 'Uma conta do Discord foi ligada à sua conta no ligungi',
      title: 'Uma conta do Discord foi ligada',
      preheader: 'Se não foi você, veja o que fazer.',
      intro: (name) => [
        `Olá, ${name}.`,
        'Alguém conectado à sua conta do ligungi ligou uma conta do Discord a ela. A menos que você use a verificação em duas etapas, quem usa essa conta do Discord pode jogar com a sua na atividade do ligungi, dentro do Discord.',
      ],
      after: ['Se não foi você, troque sua senha agora, o que também desconecta sua conta dos outros aparelhos, e desligue o Discord na página da conta.'],
    },
    reset: {
      subject: 'Redefina sua senha do ligungi',
      title: 'Redefina sua senha',
      preheader: 'Escolha uma nova senha para sua conta do ligungi.',
      intro: (name) => [`Olá, ${name}.`, 'Para escolher uma nova senha para sua conta do ligungi, abra o link abaixo.'],
      action: 'Escolher nova senha',
      after: [
        'O link funciona uma vez, por 1 hora, e desconecta sua conta de todos os aparelhos. Se você não pediu isso, ignore este e-mail: sua senha continua a mesma.',
      ],
    },
  },
  es: {
    verify: {
      subject: 'Confirma tu correo en ligungi',
      title: 'Confirma tu correo',
      preheader: 'Un clic y tu cuenta de ligungi está lista para jugar.',
      intro: (name) => [`Hola, ${name}:`, 'Para confirmar que este es el correo de tu cuenta de ligungi, abre el enlace de abajo.'],
      action: 'Confirmar mi correo',
      after: ['El enlace funciona una vez, durante 3 días. Si no lo pediste, ignora este correo.'],
    },
    change: {
      subject: 'Confirma tu nuevo correo en ligungi',
      title: 'Confirma tu nuevo correo',
      preheader: 'Confirma esta dirección para usarla en tu cuenta de ligungi.',
      intro: (name) => [`Hola, ${name}:`, 'Para usar esta dirección en tu cuenta de ligungi, abre el enlace de abajo.'],
      action: 'Confirmar este correo',
      after: ['El enlace funciona una vez, durante 3 días. Hasta entonces tu cuenta conserva su correo actual. Si no lo pediste, ignora este correo.'],
    },
    changeNotice: {
      subject: 'El correo de tu cuenta de ligungi se está cambiando',
      title: 'Tu correo se está cambiando',
      preheader: 'Alguien pidió cambiar el correo de tu cuenta de ligungi.',
      intro: (name) => [
        `Hola, ${name}:`,
        'Alguien con la sesión iniciada en tu cuenta de ligungi pidió cambiar su correo por otra dirección. Tu cuenta conserva este hasta que se confirme el nuevo.',
      ],
      after: [
        'Si no fuiste tú, cambia tu contraseña ahora: eso cancela el cambio de correo y cierra la sesión de tu cuenta en los demás dispositivos. Si no puedes iniciar sesión, usa "¿Olvidaste tu contraseña?".',
      ],
    },
    discordNotice: {
      subject: 'Se conectó una cuenta de Discord a tu cuenta de ligungi',
      title: 'Se conectó una cuenta de Discord',
      preheader: 'Si no fuiste tú, mira qué hacer.',
      intro: (name) => [
        `Hola, ${name}:`,
        'Alguien con la sesión iniciada en tu cuenta de ligungi conectó una cuenta de Discord. A menos que uses la verificación en dos pasos, quien use esa cuenta de Discord puede jugar con la tuya en la actividad de ligungi, dentro de Discord.',
      ],
      after: [
        'Si no fuiste tú, cambia tu contraseña ahora, lo que también cierra la sesión de tu cuenta en los demás dispositivos, y desconecta Discord en la página de la cuenta.',
      ],
    },
    reset: {
      subject: 'Restablece tu contraseña de ligungi',
      title: 'Restablece tu contraseña',
      preheader: 'Elige una nueva contraseña para tu cuenta de ligungi.',
      intro: (name) => [`Hola, ${name}:`, 'Para elegir una nueva contraseña para tu cuenta de ligungi, abre el enlace de abajo.'],
      action: 'Elegir nueva contraseña',
      after: [
        'El enlace funciona una vez, durante 1 hora, y cierra la sesión de tu cuenta en todos los dispositivos. Si no lo pediste, ignora este correo: tu contraseña sigue igual.',
      ],
    },
  },
};

/** The words every email shares: under the button, and the footer. */
const SHARED: Readonly<Record<MailLang, { readonly fallback: string; readonly why: string; readonly about: string; readonly privacy: string }>> = {
  en: {
    fallback: 'If the button does not work, copy this link into your browser:',
    why: 'You get this email because of your account on ligungi. We only write about your account, never to advertise.',
    about: 'ligungi: Gungi online, free and open source, by Beater Studios.',
    privacy: 'Privacy',
  },
  pt: {
    fallback: 'Se o botão não funcionar, copie este link no seu navegador:',
    why: 'Você recebeu este e-mail por causa da sua conta no ligungi. Só escrevemos sobre a sua conta, nunca para fazer propaganda.',
    about: 'ligungi: Gungi online, gratuito e de código aberto, da Beater Studios.',
    privacy: 'Privacidade',
  },
  es: {
    fallback: 'Si el botón no funciona, copia este enlace en tu navegador:',
    why: 'Recibes este correo por tu cuenta en ligungi. Solo escribimos sobre tu cuenta, nunca para hacer publicidad.',
    about: 'ligungi: Gungi en línea, gratis y de código abierto, de Beater Studios.',
    privacy: 'Privacidad',
  },
};

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The language of an email, from the one the page asked in (`lang`), else the browser's `Accept-Language`, else English. */
export const mailLang = (requested: unknown, acceptLanguage: string | undefined): MailLang => {
  const known = (tag: string): MailLang | undefined => MAIL_LANGS.find((lang) => tag.toLowerCase().split('-')[0] === lang);
  if (typeof requested === 'string') {
    const lang = known(requested);
    if (lang) return lang;
  }
  for (const part of (acceptLanguage ?? '').split(',').slice(0, 20)) {
    const lang = known(part.split(';')[0]!.trim());
    if (lang) return lang;
  }
  return 'en';
};

/** The brand's colors (see apps/web/brand): the red of the logo, its dark ink, and the paper behind it. */
const COLOR = { red: '#b8322f', ink: '#2b2723', muted: '#6b6259', paper: '#efe8da', card: '#ffffff', line: '#e4dccb' } as const;
const FONT = "-apple-system, 'Segoe UI', Roboto, 'Noto Sans', Helvetica, Arial, sans-serif";

/** What one email says, in the order it is laid out. */
export interface MailContent {
  readonly lang: MailLang;
  readonly subject: string;
  readonly title: string;
  readonly preheader: string;
  readonly intro: readonly string[];
  /** A button, with the link written under it for mail apps that do not show buttons. */
  readonly action: { readonly label: string; readonly url: string } | null;
  readonly after: readonly string[];
}

/**
 * Lays out any email of the site, in plain text and in HTML. The HTML is built for mail apps rather than browsers:
 * tables and inline styles only, the logo as a PNG from the site (with a text alternative, since many apps hide images
 * until asked), a light scheme kept in apps that would darken it, and nothing that needs scripts or web fonts.
 */
export const renderMail = (content: MailContent, origin: string): { readonly text: string; readonly html: string } => {
  const shared = SHARED[content.lang];
  const privacy = `${origin}/privacy`;
  const text = [...content.intro, ...(content.action ? [content.action.url] : []), ...content.after, `-- \nligungi · ${origin}\n${shared.why}`].join('\n\n');
  const paragraph = (words: string) => `<p style="margin:0 0 16px;">${escapeHtml(words)}</p>`;
  const button = content.action
    ? [
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">',
        `<tr><td align="center" bgcolor="${COLOR.red}" style="border-radius:8px;">`,
        `<a href="${escapeHtml(content.action.url)}" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:20px;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(content.action.label)}</a>`,
        '</td></tr></table>',
        `<p style="margin:0 0 8px;font-size:13px;line-height:20px;color:${COLOR.muted};">${escapeHtml(shared.fallback)}</p>`,
        `<p style="margin:0 0 24px;font-size:13px;line-height:20px;word-break:break-all;"><a href="${escapeHtml(content.action.url)}" style="color:${COLOR.red};">${escapeHtml(content.action.url)}</a></p>`,
      ].join('\n')
    : '';
  const html = [
    '<!DOCTYPE html>',
    `<html lang="${content.lang}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light">',
    '<meta name="supported-color-schemes" content="light">',
    `<title>${escapeHtml(content.subject)}</title>`,
    '</head>',
    `<body style="margin:0;padding:0;background:${COLOR.paper};">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(content.preheader)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.paper}" style="background:${COLOR.paper};">`,
    '<tr><td align="center" style="padding:32px 16px;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">',
    `<tr><td align="center" style="padding:0 0 20px;"><a href="${escapeHtml(origin)}" style="text-decoration:none;"><img src="${escapeHtml(origin)}/email/logo.png" width="200" height="60" alt="ligungi" style="display:block;border:0;outline:none;font-family:${FONT};font-size:28px;color:${COLOR.ink};"></a></td></tr>`,
    `<tr><td bgcolor="${COLOR.card}" style="background:${COLOR.card};border-radius:12px;border-top:4px solid ${COLOR.red};padding:32px;font-family:${FONT};font-size:16px;line-height:26px;color:${COLOR.ink};">`,
    `<h1 style="margin:0 0 20px;font-family:${FONT};font-size:24px;line-height:32px;font-weight:bold;color:${COLOR.ink};">${escapeHtml(content.title)}</h1>`,
    ...content.intro.map(paragraph),
    button,
    ...content.after.map(paragraph),
    '</td></tr>',
    `<tr><td align="center" style="padding:24px 16px 0;font-family:${FONT};font-size:12px;line-height:18px;color:${COLOR.muted};">`,
    `<p style="margin:0 0 8px;">${escapeHtml(shared.why)}</p>`,
    `<p style="margin:0;">${escapeHtml(shared.about)}<br><a href="${escapeHtml(origin)}" style="color:${COLOR.muted};">${escapeHtml(origin.replace(/^https?:\/\//, ''))}</a> · <a href="${escapeHtml(privacy)}" style="color:${COLOR.muted};">${escapeHtml(shared.privacy)}</a></p>`,
    '</td></tr>',
    '</table>',
    '</td></tr></table>',
    '</body></html>',
  ]
    .filter((line) => line !== '')
    .join('\n');
  return { text: `${text}\n`, html };
};

/** An email of `kind` to `to`, for the player `name`, with `link` where the text has one; `origin` is the site's. */
export const composeMail = (kind: MailKind, lang: MailLang, to: string, name: string, link: string | null, origin: string): MailMessage => {
  const template = kind === 'verifyTaken' || kind === 'changeTaken' ? TAKEN[lang] : TEXTS[lang][kind];
  const { text, html } = renderMail(
    {
      lang,
      subject: template.subject,
      title: template.title,
      preheader: template.preheader,
      intro: template.intro(name),
      action: template.action && link ? { label: template.action, url: link } : null,
      after: template.after,
    },
    origin,
  );
  return { to, subject: template.subject, text, html };
};
