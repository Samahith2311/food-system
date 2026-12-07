import type { Db } from './base';

export type Team = {
  id: number;
  key: string;
  name: string;
  leader_email: string;
  password: string;
};
