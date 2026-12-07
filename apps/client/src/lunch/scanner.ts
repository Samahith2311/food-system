import './lunch.css';
import './scanner.css';
import { redeem, redeemManual, searchTeams, undoScan, type ScanReply } from './api';
import { CameraProblem, cameraProblemText, startCamera } from './camera';
import { clear, el } from '../ui/dom';

const RESULT_MS = 1500;
const REPEAT_IGNORE_MS = 3000;
const MAX_STEP = 20;

type Session = { pin: string; scanner: string };
