# Security Specification — Khoa Cận Lâm Sàng (Firestore Rules TDD)

## 1. Data Invariants
1. Unauthenticated or unverified-email requests (`request.auth == null` or `email_verified != true`) must NEVER read or write any collection.
2. User PII (`users/{userId}`) is strictly isolated: only the profile owner or a verified admin (`isAdmin()`) may read it; self-escalation of `role` or `isActive` on `users/{userId}` is forbidden.
3. Document IDs (`{employeeId}`, `{periodKey}`, `{requestId}`, etc.) must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
4. Every string and array field has strict `.size()` bounds; unknown/shadow fields are rejected via `hasAll(...) && hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.
5. `ownerUid` and `createdAt` are immutable after creation; `createdAt`/`updatedAt` timestamps must equal `request.time`.
6. Terminal leave request states (`Đã duyệt`, `Từ chối`, `Đã hủy`) cannot be modified by non-admins once finalized (except `isAdmin()` or authorized sync flag).
7. `allow list` rules strictly filter on `resource.data` (`isBootstrappedAdmin() || resource.data.ownerUid == request.auth.uid || request.auth.token.email in resource.data.memberEmails`) with zero `get()`/`exists()` calls.
8. `audit_logs` are append-only (`update` and `delete` are denied for all users).

## 2. The "Dirty Dozen" Attack Payloads
1. Unauthenticated read on `/employees/emp-01` -> `PERMISSION_DENIED`.
2. Unverified email read on `/timesheets/2026-11` -> `PERMISSION_DENIED`.
3. Non-owner reading another user's PII `/users/other-uid` -> `PERMISSION_DENIED`.
4. Self-privilege escalation creating `/users/{uid}` with `role: 'Quản trị viên'` -> `PERMISSION_DENIED`.
5. Shadow/ghost field injection `{ ..., isVerified: true }` on `/employees/emp-99` -> `PERMISSION_DENIED`.
6. Oversized string DoS (`fullName` > 120 chars) on `/employees/emp-99` -> `PERMISSION_DENIED`.
7. Path ID poisoning `/employees/invalid..id!@#` -> `PERMISSION_DENIED`.
8. Forging `ownerUid` to another user's UID on create -> `PERMISSION_DENIED`.
9. Client-spoofed `updatedAt` timestamp (not `request.time`) -> `PERMISSION_DENIED`.
10. Mutating immutable `ownerUid` on update -> `PERMISSION_DENIED`.
11. Modifying a terminal `Đã duyệt` leave request as non-admin -> `PERMISSION_DENIED`.
12. Deleting or tampering with `/audit_logs/{logId}` -> `PERMISSION_DENIED`.
