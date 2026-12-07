import jsQR from 'jsqr';

export type CameraProblemKind = 'insecure' | 'unsupported' | 'denied' | 'no_camera' | 'failed';

export class CameraProblem extends Error {
  constructor(public kind: CameraProblemKind) {
    super(kind);
  }
}

export function cameraProblemText(kind: CameraProblemKind): string {
  switch (kind) {
    case 'insecure':
      return 'Camera needs a secure (https) link. Open the https Funnel link, or use the manual boxes below.';
    case 'unsupported':
      return 'This browser has no camera access. Use the manual boxes below.';
    case 'denied':
      return 'Camera is blocked. Allow the camera for this site in the browser settings, then reload. Manual boxes still work.';
    case 'no_camera':
      return 'No camera found on this phone. Use the manual boxes below.';
    default:
      return 'The camera did not start. Reload the page or use the manual boxes below.';
  }
}
