/**
 * Security Rules Adversarial Verification Spec (Phase 0 / Phase 5)
 * Verifies the "Dirty Dozen" attack payloads against DRAFT_firestore.rules / firestore.rules.
 */

export const DIRTY_DOZEN_CASES = [
  { name: 'Unauthenticated read on /employees/emp-01', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email read on /timesheets/2026-11', expected: 'PERMISSION_DENIED' },
  { name: 'Non-owner reading /users/other-uid', expected: 'PERMISSION_DENIED' },
  { name: 'Self-privilege escalation creating /users/{uid} with role Quản trị viên', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field injection { isVerified: true } on /employees/emp-99', expected: 'PERMISSION_DENIED' },
  { name: 'Oversized string DoS (fullName > 120 chars) on /employees/emp-99', expected: 'PERMISSION_DENIED' },
  { name: 'Path ID poisoning /employees/bad..id!@#', expected: 'PERMISSION_DENIED' },
  { name: 'Forging ownerUid to another UID on create', expected: 'PERMISSION_DENIED' },
  { name: 'Client-spoofed updatedAt timestamp != request.time', expected: 'PERMISSION_DENIED' },
  { name: 'Mutating immutable ownerUid on update', expected: 'PERMISSION_DENIED' },
  { name: 'Modifying terminal Đã duyệt leave request by non-admin', expected: 'PERMISSION_DENIED' },
  { name: 'Updating or deleting immutable /audit_logs/{logId}', expected: 'PERMISSION_DENIED' },
] as const;
