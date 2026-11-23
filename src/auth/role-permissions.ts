import { UserRole } from '@prisma/client';

export const ALL_PERMISSIONS = [
  'students',
  'search',
  'compare',
  'proposals',
  'pipeline',
  'brand',
  'overview',
  'admissions',
  'schools',
  'addschool',
  'partners',
  'assign',
  'access',
] as const;

export type PermissionKey = (typeof ALL_PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  Counsellor: [
    'students',
    'search',
    'compare',
    'proposals',
    'pipeline',
    'brand',
  ],
  Agent: ['students', 'search', 'compare', 'proposals', 'pipeline', 'brand'],
  BD: ['schools', 'addschool', 'partners'],
  Admin: [
    'overview',
    'admissions',
    'schools',
    'addschool',
    'partners',
    'assign',
    'access',
    'students',
    'search',
    'compare',
    'proposals',
    'pipeline',
    'brand',
  ],
};