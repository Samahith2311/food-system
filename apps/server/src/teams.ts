import type { Db } from './base';

export type Team = {
  id: number;
  key: string;
  name: string;
  leader_email: string;
  password: string;
};

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'team';
}
