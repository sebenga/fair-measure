/**
 * Public Privacy Policy text for https://fair-measure.com/privacy.
 *
 * Static content (no API call) so the page always renders, including for
 * Google's OAuth verification crawler and when the API is unreachable.
 */

export const PRIVACY_EFFECTIVE_DATE = '10 December 2026';
export const PRIVACY_CONTACT_EMAIL = 'sebengamt@gmail.com';

export interface PrivacyItem {
  label?: string;
  text: string;
}

export interface PrivacySection {
  id: string;
  title: string;
  paragraphs?: string[];
  items?: PrivacyItem[];
  after?: string[];
}

export const PRIVACY_SECTIONS: PrivacySection[] = [
  {
    id: 'who-we-are',
    title: '1. Who we are',
    paragraphs: [
      'Fair Measure (the website and app at https://fair-measure.com) is owned and operated by Kenneth’s House (Pty) Ltd, registration number 2026/934018/07, 2-2h Indawo Lifestyle Estate, 2 Mushroom Road, Waterfall/Plooysville AH, Midrand, 1686, South Africa. We are the “responsible party” under the Protection of Personal Information Act 4 of 2013 (POPIA). In this policy, “we”, “us” and “our” mean Kenneth’s House (Pty) Ltd.',
      'Our Information Officer and privacy contact can be reached at sebengamt@gmail.com.',
    ],
  },
  {
    id: 'what-we-collect',
    title: '2. What information we collect',
    paragraphs: ['We collect only what we need to run Fair Measure. Depending on how you use it, this includes:'],
    items: [
      { label: 'Account details', text: 'your name, email address and password. Passwords are stored hashed, never in plain text.' },
      {
        label: 'Google sign-in data',
        text: 'if you choose “Continue with Google”, Google gives us your name, email address, profile picture and Google account ID. We ask only for the openid, email and profile scopes. We do not ask for your contacts, Gmail, Drive, calendar or any other Google data.',
      },
      { label: 'Competition, score and activity data', text: 'competitions you create or join, teams, fixtures, scores, rankings, comments and other activity you add.' },
      {
        label: 'Children’s development data',
        text: 'where a parent or guardian uses the Kids features, information about their child that the parent or guardian chooses to enter (for example progress, activities and results).',
      },
      { label: 'Scouting profiles', text: 'player or talent profiles, ratings, test results and related details entered by you, your organisation, or (for minors) a parent or guardian.' },
      { label: 'Payment details', text: 'if you pay for a plan, payment is handled by Paystack. We do not see or store your full card number.' },
      { label: 'Technical and log data', text: 'IP address, browser and device type, pages requested, and error and security logs.' },
      { label: 'Cookies and local storage', text: 'small files and browser storage that keep you signed in and remember settings (see section 9).' },
    ],
  },
  {
    id: 'why',
    title: '3. Why we use your information',
    items: [
      { text: 'to create and secure your account and sign you in;' },
      { text: 'to run competitions, calculate scores and show leaderboards, fixtures and results;' },
      { text: 'to let parents and guardians follow a child’s development;' },
      { text: 'to let players, clubs and scouts build and share scouting profiles, within the visibility settings you choose;' },
      { text: 'to send service messages and push notifications you have asked for;' },
      { text: 'to take payments, prevent fraud and abuse, and keep the service secure;' },
      { text: 'to fix problems and improve Fair Measure; and' },
      { text: 'to meet our legal obligations.' },
    ],
    after: ['We do not use your information for any purpose that is incompatible with these, and we do not sell your personal information.'],
  },
  {
    id: 'google',
    title: '4. Google sign-in and Google user data',
    paragraphs: [
      'When you use Google sign-in we receive your name, email address, profile picture and Google account ID through the openid, email and profile scopes. We use them only to create your Fair Measure account, sign you in, verify your email address and show your name and picture in the app. We do not use Google user data for advertising, we do not sell it, and we do not transfer it to others except as needed to provide the service, to comply with the law, or with your consent.',
      'Fair Measure’s use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy (https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.',
      'You can stop Fair Measure accessing your Google account at any time at https://myaccount.google.com/permissions, and you can ask us to delete your account (section 11).',
    ],
  },
  {
    id: 'ads',
    title: '5. Advertising',
    paragraphs: [
      'Fair Measure shows adverts, for example a short advert before a public competition and sponsor placements. These adverts are supplied by us or by sponsors and advertisers we deal with directly. We do not use a third-party advertising network such as Google AdSense, and we do not use advertising cookies or cross-site tracking to profile you.',
      'If you tap an advert you leave Fair Measure, and the advertiser’s own website and privacy policy apply. We do not give advertisers your personal information.',
    ],
  },
  {
    id: 'sharing',
    title: '6. Who we share information with',
    paragraphs: ['We do not sell your personal information. We share it only with service providers who help us run Fair Measure, and who are required to protect it:'],
    items: [
      { label: 'Hosting provider', text: 'Contabo, which hosts our servers and database.' },
      { label: 'Google', text: 'for Google sign-in, and for push notifications through Firebase Cloud Messaging.' },
      { label: 'Paystack', text: 'to process payments.' },
      { label: 'API-Football', text: 'our source of football fixtures and results. We request public football data from them. We do not send them your personal information.' },
      { label: 'Other users', text: 'what you choose to make visible, such as your name, scores and public competition pages, is visible to other people according to your settings and the competition rules.' },
    ],
    after: ['We may also disclose information where the law requires it, or to protect the rights, safety and property of our users or ourselves.'],
  },
  {
    id: 'children',
    title: '7. Children',
    paragraphs: [
      'We process the personal information of a child (a person under 18) only with the consent of a parent or guardian, as required by section 35 of POPIA. Child profiles, scouting profiles and the Kids features must be created or consented to by a parent or guardian, or by an organiser who is responsible for obtaining that consent. A parent or guardian can ask us at any time to show, correct or delete their child’s information and to withdraw consent.',
    ],
  },
  {
    id: 'retention-security',
    title: '8. How long we keep information, and security',
    paragraphs: [
      'We keep personal information only for as long as it is needed for the purposes above or as the law requires. If you delete your account, we delete or anonymise your personal information, except where we must keep some records by law.',
      'We protect your information with reasonable technical and organisational measures, including encrypted connections (HTTPS), hashed passwords and access controls. No system is completely secure. If a breach affects you, we will notify you and the Information Regulator as POPIA requires.',
    ],
  },
  {
    id: 'cookies',
    title: '9. Cookies and local storage',
    paragraphs: [
      'We use cookies and browser local storage that are needed to keep you signed in, remember your settings and keep the service secure. We do not use advertising or cross-site tracking cookies. Google sign-in may set its own cookies when you use it, under Google’s policies. You can clear cookies and local storage in your browser at any time, but you may then be signed out.',
    ],
  },
  {
    id: 'transfers',
    title: '10. Where your information is processed',
    paragraphs: [
      'Our hosting servers are in Europe, and some of our providers (such as Google and Paystack) process information in other countries, including outside South Africa. Where we transfer personal information across borders, we do so in line with section 72 of POPIA, for example where the recipient is bound by law, a binding agreement or corporate rules that give a similar level of protection.',
    ],
  },
  {
    id: 'rights',
    title: '11. Your rights and deleting your account',
    paragraphs: ['Under POPIA you have the right to:'],
    items: [
      { text: 'ask whether we hold personal information about you and get a copy (access);' },
      { text: 'ask us to correct or update inaccurate information (correction);' },
      { text: 'ask us to delete your information (deletion), including your whole account;' },
      { text: 'object to us processing your information, and withdraw consent you have given; and' },
      { text: 'complain to the Information Regulator.' },
    ],
    after: [
      'To use any of these rights, or to delete your account, email sebengamt@gmail.com from the email address on your account. We will respond within a reasonable time and may need to verify your identity first.',
      'If you are unhappy with how we handle your information you may complain to the Information Regulator (South Africa) at https://inforegulator.org.za or complaints.IR@inforegulator.org.za. We would appreciate the chance to fix the problem first.',
    ],
  },
  {
    id: 'changes',
    title: '12. Changes to this policy',
    paragraphs: [
      'This policy is effective from 10 December 2026. If we make important changes we will update the effective date, announce the change in the app or on this page, and tell you by email where the change significantly affects you. Please check this page from time to time.',
    ],
  },
  {
    id: 'contact',
    title: '13. Contact us',
    paragraphs: [
      'Kenneth’s House (Pty) Ltd, 2-2h Indawo Lifestyle Estate, 2 Mushroom Road, Waterfall/Plooysville AH, Midrand, 1686. Email: sebengamt@gmail.com.',
    ],
  },
];

export interface PrivacyPiece {
  kind: 'text' | 'link' | 'email';
  value: string;
}

const PIECE_SPLIT = /(https?:\/\/[^\s,)]*[^\s,).]|[A-Za-z0-9._-]+@[A-Za-z0-9.-]*[A-Za-z0-9])/;

/** Splits plain text into text, link and email pieces. No HTML is ever injected. */
export function privacyPieces(text: string): PrivacyPiece[] {
  return text
    .split(PIECE_SPLIT)
    .filter(Boolean)
    .map((value): PrivacyPiece => {
      if (/^https?:\/\//.test(value)) return { kind: 'link', value };
      if (/^[^\s@]+@[^\s@]+$/.test(value)) return { kind: 'email', value };
      return { kind: 'text', value };
    });
}
