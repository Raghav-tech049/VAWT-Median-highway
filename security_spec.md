# Security Specification — HelixMedian VAWT Lab

## 1. Data Invariants
1. Every document in `/turbineRuns/{runId}` MUST belong to an authenticated, email-verified user (`ownerId == request.auth.uid` and `request.auth.token.email_verified == true`).
2. `runId` and `ownerId` MUST satisfy `^[a-zA-Z0-9_\-]+$` with length `1..128`.
3. Numeric bounds MUST be enforced server-side: `turbineCount` in `1..500`, `vehiclesCount` in `1..10000`, `outputPowerWatts` and `theoreticalPowerWatts` in `0..5000000`, `avgVehicleSpeedKmh` in `10..250`, `turbineSpacingMeters` in `2..100`.
4. `createdAt` MUST equal `request.time` on create and remain immutable on update. `updatedAt` MUST equal `request.time` on create and update.
5. No shadow/arbitrary keys may be written (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` + `isValidTurbineRun` on update).
6. List queries MUST be scoped by `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Create**: Create `/turbineRuns/run-1` with `auth = null`. Expected: `PERMISSION_DENIED`.
2. **Unverified Email Create**: Create `/turbineRuns/run-2` with `email_verified: false`. Expected: `PERMISSION_DENIED`.
3. **Identity Spoofing**: Create `/turbineRuns/run-3` with `ownerId: "victim-uid"` while signed in as `"attacker-uid"`. Expected: `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Create `/turbineRuns/run-4` with valid fields plus `isAdmin: true`. Expected: `PERMISSION_DENIED`.
5. **Path ID Poisoning**: Create `/turbineRuns/bad$id..!` with illegal characters. Expected: `PERMISSION_DENIED`.
6. **Oversized String Exhaustion**: Create `/turbineRuns/run-5` with `notes` of 2,000 characters (`> 280`). Expected: `PERMISSION_DENIED`.
7. **Out-of-Bounds Turbine Count**: Create `/turbineRuns/run-6` with `turbineCount: 0` or `9999`. Expected: `PERMISSION_DENIED`.
8. **Fake Client Timestamp**: Create `/turbineRuns/run-7` with `createdAt` set to a past `Timestamp` instead of `request.time`. Expected: `PERMISSION_DENIED`.
9. **Cross-Tenant Get / Delete**: User B attempts `get` or `delete` on `/turbineRuns/userA-run`. Expected: `PERMISSION_DENIED`.
10. **Blanket Unscoped List**: User B runs `getDocs(collection(db, 'turbineRuns'))` without `where('ownerId', '==', userB.uid)`. Expected: `PERMISSION_DENIED`.
11. **Owner Reassignment Update**: User A attempts `update` changing `ownerId` or `createdAt`. Expected: `PERMISSION_DENIED`.
12. **Type Poisoning Update**: User A attempts `update` setting `outputPowerWatts: "lots"` (string instead of number). Expected: `PERMISSION_DENIED`.
