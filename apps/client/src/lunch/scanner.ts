import './lunch.css';
import './scanner.css';
import { redeem, redeemManual, searchTeams, undoScan, type ScanReply } from './api';
import { CameraProblem, cameraProblemText, startCamera } from './camera';
import { clear, el } from '../ui/dom';

const RESULT_MS = 1500;
const REPEAT_IGNORE_MS = 3000;
const MAX_STEP = 20;

type Session = { pin: string; scanner: string };

function timeOf(ms: number | null | undefined): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Text for the red full-screen result. */
export function reasonText(r: ScanReply): { title: string; sub: string } {
  switch (r.reason) {
    case 'expired':
      return { title: 'Code expired', sub: 'Ask them to show the live pass' };
    case 'no_portions_left':
      return {
        title: r.teamName || 'Used up',
        sub: r.left && r.left > 0 ? `Only ${r.left} left` : `Used up${r.lastScanAt ? ` · last ${timeOf(r.lastScanAt)}` : ''}`,
      };
    case 'bad_code':
      return { title: 'Bad code', sub: 'Not a valid pass' };
    case 'no_team':
      return { title: 'No such team', sub: 'Check the name' };
    case 'ambiguous':
      return { title: 'Several teams match', sub: 'Pick one from the list' };
    case 'bad_pin':
      return { title: 'Wrong PIN', sub: 'Reload and enter the PIN again' };
    default:
      return { title: 'Not accepted', sub: r.reason || 'Try again' };
  }
}
