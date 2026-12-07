// Pure helpers for the Live Pass codes. No I/O, no clock: the caller passes nowMs.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const WINDOW_MS = 20_000;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
// 32 symbols without 0 O 1 I, so a code typed from a screen is hard to misread.
const SHORT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAC_BYTES = 10;
