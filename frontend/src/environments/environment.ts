export const environment = {
  production: false,
  apiBaseUrl: 'http://localhost:8000/api/v1',
  realtimeUrl: 'http://localhost:4000',
  // Paste the same Web client ID as GOOGLE_OAUTH_CLIENT_ID / FRONTEND_GOOGLE_CLIENT_ID.
  googleClientId: '789223025986-umhofkq7sor7selmg6vg9id4ivdanha8.apps.googleusercontent.com',
  features: { horses: true },

  /**
   * Web push config. Copy these from the Firebase console (Project settings →
   * General → Your apps → Web app) and paste the Web Push certificate key pair
   * into `vapidKey`. Leave `apiKey` blank to disable push in the browser.
   */
  firebase: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    messagingSenderId: '',
    appId: '',
    vapidKey: '',
  },
};
