// Small fetch helpers for the lunch pages. Never trusts the phone clock for anything.
export type PassPayload = {
  teamName: string;
  portions: number;
  used: number;
  code: string;
  shortCode: string;
  serverNow: number;
  validUntil: number;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public retryAfter = 0,
  ) {
    super(`HTTP ${status}`);
  }
}
