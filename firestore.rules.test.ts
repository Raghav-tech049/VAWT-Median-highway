/**
 * Security Rules Verification Suite (Phase 0 TDD)
 * Verifies that all Dirty Dozen payloads targeting /turbineRuns/{runId}
 * are rejected when evaluated against firestore.rules.
 */

export interface DirtyDozenCase {
  id: string;
  description: string;
  operation: 'create' | 'get' | 'list' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    description: 'Unauthenticated create on /turbineRuns/run-1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: null, docId: 'run-1' },
  },
  {
    id: 'DD-02',
    description: 'Unverified email create on /turbineRuns/run-2',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'u1', email_verified: false }, docId: 'run-2' },
  },
  {
    id: 'DD-03',
    description: 'Identity spoofing with mismatched ownerId',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { authUid: 'attacker', ownerId: 'victim' },
  },
  {
    id: 'DD-04',
    description: 'Shadow field injection (isAdmin: true)',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { extraField: { isAdmin: true } },
  },
  {
    id: 'DD-05',
    description: 'Path variable ID poisoning',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { docId: 'bad$id..!' },
  },
  {
    id: 'DD-06',
    description: 'Oversized notes string (> 280 chars)',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { notesLength: 2000 },
  },
  {
    id: 'DD-07',
    description: 'Out-of-bounds turbineCount (0 or > 500)',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { turbineCount: 0 },
  },
  {
    id: 'DD-08',
    description: 'Spoofed client timestamp not matching request.time',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '1999-01-01T00:00:00Z' },
  },
  {
    id: 'DD-09',
    description: 'Cross-tenant read/delete by non-owner',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    payload: { authUid: 'userB', existingOwnerId: 'userA' },
  },
  {
    id: 'DD-10',
    description: 'Unscoped blanket list query without ownerId filter',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payload: { query: 'collection(db, "turbineRuns")' },
  },
  {
    id: 'DD-11',
    description: 'Immutable field mutation (ownerId / createdAt) on update',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'otherUser' },
  },
  {
    id: 'DD-12',
    description: 'Value type poisoning on update (string for outputPowerWatts)',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { outputPowerWatts: 'invalid-string' },
  },
];
