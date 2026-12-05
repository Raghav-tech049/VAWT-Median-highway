import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  sanitizeTurbineRunInput,
  type SavoniusSimulationInput,
  type TurbineRunRecord,
} from '../physics/savoniusModel';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Firestore client is offline. Check Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

const COLLECTION_PATH = 'turbineRuns';

function generateRunId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `run_${Date.now()}_${rand}`;
}

export function subscribeToUserRuns(
  uid: string,
  onData: (runs: TurbineRunRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, COLLECTION_PATH),
    where('ownerId', '==', uid),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: TurbineRunRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdTs = d.createdAt as Timestamp | undefined;
        return {
          id: docSnap.id,
          ownerId: String(d.ownerId ?? uid),
          corridorName: String(d.corridorName ?? ''),
          turbineCount: Number(d.turbineCount ?? 1),
          vehiclesCount: Number(d.vehiclesCount ?? 1),
          countingBasis:
            d.countingBasis === 'hourly' || d.countingBasis === 'interval_15m'
              ? d.countingBasis
              : 'daily_cumulative',
          outputPowerWatts: Number(d.outputPowerWatts ?? 0),
          theoreticalPowerWatts: Number(d.theoreticalPowerWatts ?? 0),
          efficiencyPerVehicleTurbine: Number(d.efficiencyPerVehicleTurbine ?? 0),
          efficiencyRatio: Number(d.efficiencyRatio ?? 0),
          avgVehicleSpeedKmh: Number(d.avgVehicleSpeedKmh ?? 90),
          turbineSpacingMeters: Number(d.turbineSpacingMeters ?? 8),
          notes: String(d.notes ?? ''),
          createdAtMs: createdTs ? createdTs.toMillis() : Date.now(),
          source: 'cloud',
        };
      });
      items.sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, COLLECTION_PATH);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createTurbineRun(
  uid: string,
  input: SavoniusSimulationInput
): Promise<string> {
  const runId = generateRunId();
  const sanitized = sanitizeTurbineRunInput(input);
  const docPath = `${COLLECTION_PATH}/${runId}`;
  try {
    await setDoc(doc(db, COLLECTION_PATH, runId), {
      ownerId: uid,
      corridorName: sanitized.corridorName,
      turbineCount: sanitized.turbineCount,
      vehiclesCount: sanitized.vehiclesCount,
      countingBasis: sanitized.countingBasis,
      outputPowerWatts: sanitized.outputPowerWatts,
      theoreticalPowerWatts: sanitized.theoreticalPowerWatts,
      efficiencyPerVehicleTurbine: sanitized.efficiencyPerVehicleTurbine,
      efficiencyRatio: sanitized.efficiencyRatio,
      avgVehicleSpeedKmh: sanitized.avgVehicleSpeedKmh,
      turbineSpacingMeters: sanitized.turbineSpacingMeters,
      notes: sanitized.notes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return runId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function deleteTurbineRun(runId: string): Promise<void> {
  const docPath = `${COLLECTION_PATH}/${runId}`;
  try {
    await deleteDoc(doc(db, COLLECTION_PATH, runId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
