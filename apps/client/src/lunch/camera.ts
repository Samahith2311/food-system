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

type DetectorLike = { detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>> };
type DetectorCtor = { new (opts: { formats: string[] }): DetectorLike; getSupportedFormats?: () => Promise<string[]> };

/** Native BarcodeDetector when the browser has it, otherwise null (jsQR is used instead). */
async function makeDetector(): Promise<DetectorLike | null> {
  const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    const formats = (await Ctor.getSupportedFormats?.()) ?? ['qr_code'];
    if (!formats.includes('qr_code')) return null;
    return new Ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

function readWithJsQr(video: HTMLVideoElement, canvas: HTMLCanvasElement): string | null {
  const scale = Math.min(1, 640 / video.videoWidth);
  const w = Math.max(1, Math.floor(video.videoWidth * scale));
  const h = Math.max(1, Math.floor(video.videoHeight * scale));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  return jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null;
}

async function openStream(): Promise<MediaStream> {
  if (!window.isSecureContext) throw new CameraProblem('insecure');
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraProblem('unsupported');
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
      audio: false,
    });
  } catch (err) {
    const name = (err as { name?: string }).name;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraProblem('denied');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraProblem('no_camera');
    throw new CameraProblem('failed');
  }
}
