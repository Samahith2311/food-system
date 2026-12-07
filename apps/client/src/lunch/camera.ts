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

/** Start the camera in `video` and call onCode with the text of every QR read. */
export async function startCamera(video: HTMLVideoElement, onCode: (text: string) => void): Promise<{ stop(): void }> {
  const stream = await openStream();
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.srcObject = stream;
  try {
    await video.play();
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    throw new CameraProblem('failed');
  }
  let detector = await makeDetector();
  const canvas = document.createElement('canvas');
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    if (video.readyState >= 2 && video.videoWidth > 0) {
      try {
        let text: string | null = null;
        if (detector) text = (await detector.detect(video))[0]?.rawValue ?? null;
        else text = readWithJsQr(video, canvas);
        if (text) onCode(text);
      } catch {
        detector = null; // native detector failed on this phone: use jsQR from now on
      }
    }
    window.setTimeout(tick, detector ? 120 : 200);
  };
  void tick();

  return {
    stop() {
      stopped = true;
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}
