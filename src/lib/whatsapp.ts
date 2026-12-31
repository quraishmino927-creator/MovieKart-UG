// Single source of truth for MovieKart customer care / WhatsApp number
export const WHATSAPP_NUMBER = '256788017165';
export const WHATSAPP_LOCAL_NUMBER = '0788017165';
export const WHATSAPP_DISPLAY_NUMBER = '+256 788 017 165';
export const WHATSAPP_URL = `https://wa.me/${WHATSAPP_NUMBER}`;

export const WHATSAPP_BUY_VOUCHER_URL =
  `${WHATSAPP_URL}?text=` +
  encodeURIComponent('Hello MovieKart UG, I want to buy a Voucher Code to unlock watching.');

export function buildWhatsAppUrl(message?: string): string {
  if (!message) return WHATSAPP_URL;
  return `${WHATSAPP_URL}?text=${encodeURIComponent(message)}`;
}
