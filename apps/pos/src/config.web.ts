// Set this in Vercel before building; localhost cannot reach the API from a customer's phone.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '/api').replace(/\/$/, '');
