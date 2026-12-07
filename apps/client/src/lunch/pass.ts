import qrcode from 'qrcode-generator';
import './lunch.css';
import { ApiError, fetchPass, type PassPayload, type PassSource } from './api';
import { clear, el, setText } from '../ui/dom';

export const CODE_WINDOW_MS = 20_000;
const RING_R = 24;
const RING_C = 2 * Math.PI * RING_R;

/** QR for the signed code. Error correction M, drawn as a data URL image (no innerHTML). */
export function qrDataUrl(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createDataURL(8, 2);
}
