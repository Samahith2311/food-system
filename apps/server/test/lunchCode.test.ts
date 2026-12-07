import { expect, test } from 'vitest';
import { WINDOW_MS, mintCode, shortCode, verifyCode, verifyShortCode, windowOf } from '../src/lunchCode';

const SECRET = 'unit-test-secret-0123456789abcdef';
const T0 = 1_700_000_000_000;
