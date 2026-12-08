import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { ChatConversation, ChatMessage, WorkspaceProject } from '../types/apiks';

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-c79a2591-da17-4670-9092-e3fc2fc74b75';
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);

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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export const GOOGLE_DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

let cachedDriveAccessToken: string | null = null;
let isSigningIn = false;

export function subscribeAuth(cb: (user: User | null) => void) {
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      cachedDriveAccessToken = null;
    }
    cb(user);
  });
}

export async function signInWithGoogle() {
  isSigningIn = true;
  try {
    const provider = new GoogleAuthProvider();
    for (const scope of GOOGLE_DRIVE_SCOPES) {
      provider.addScope(scope);
    }
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedDriveAccessToken = credential.accessToken;
    }
    return result;
  } finally {
    isSigningIn = false;
  }
}

export async function registerWithEmailPassword(email: string, password: string): Promise<void> {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await sendEmailVerification(credential.user);
  await signOut(auth);
}

export async function signInWithEmailPassword(email: string, password: string) {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  await credential.user.reload();
  if (!credential.user.emailVerified) {
    await sendEmailVerification(credential.user).catch(() => undefined);
    await signOut(auth);
    throw new Error('Please verify your email using the link we sent, then sign in again.');
  }
  await credential.user.getIdToken(true);
  return credential;
}

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export async function connectGoogleDrive(): Promise<string> {
  const result = await signInWithGoogle();
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken || cachedDriveAccessToken;
  if (!token) {
    throw new Error('Google Drive permission was not granted.');
  }
  cachedDriveAccessToken = token;
  return token;
}

export interface DriveUploadResult {
  id: string;
  name: string;
  webViewLink: string;
  webContentLink: string;
}

export async function uploadZipToGoogleDrive(
  endpointUrl: string,
  fileName: string
): Promise<DriveUploadResult> {
  const zipResponse = await fetch(endpointUrl);
  const contentType = zipResponse.headers.get('content-type') || '';
  if (!zipResponse.ok || (!contentType.includes('zip') && !contentType.includes('octet-stream'))) {
    throw new Error('ZIP archive endpoint is only available from the live API server.');
  }
  const zipBlob = await zipResponse.blob();

  let token = cachedDriveAccessToken;
  if (!token) {
    token = await connectGoogleDrive();
  }

  const executeUpload = async (accessToken: string) => {
    const boundary = `apiks_drive_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const metadataPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({
      name: fileName,
      mimeType: 'application/zip',
    })}\r\n`;
    const fileHeaderPart = `--${boundary}\r\nContent-Type: application/zip\r\n\r\n`;
    const closingPart = `\r\n--${boundary}--`;
    const body = new Blob([metadataPart, fileHeaderPart, zipBlob, closingPart], {
      type: `multipart/related; boundary=${boundary}`,
    });

    return fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,webContentLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body,
      }
    );
  };

  let driveRes = await executeUpload(token);
  if (driveRes.status === 401) {
    cachedDriveAccessToken = null;
    token = await connectGoogleDrive();
    driveRes = await executeUpload(token);
  }

  if (!driveRes.ok) {
    const errText = await driveRes.text();
    throw new Error(`Google Drive upload failed (${driveRes.status}): ${errText.slice(0, 180)}`);
  }

  const uploaded = (await driveRes.json()) as {
    id: string;
    name?: string;
    webViewLink?: string;
    webContentLink?: string;
  };

  return {
    id: uploaded.id,
    name: uploaded.name || fileName,
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    webContentLink:
      uploaded.webContentLink || `https://drive.google.com/uc?export=download&id=${uploaded.id}`,
  };
}

export async function signOutUser() {
  cachedDriveAccessToken = null;
  return signOut(auth);
}

export async function ensureUserProfile(user: User, preferredLanguage = 'en', responseLanguage = 'English') {
  if (!user.uid) return;
  const pubRef = doc(db, 'users', user.uid);
  try {
    const pubSnap = await getDoc(pubRef);
    if (!pubSnap.exists()) {
      await setDoc(pubRef, {
        uid: user.uid,
        displayName: (user.displayName || 'APIK User').slice(0, 100),
        preferredLanguage: preferredLanguage.slice(0, 12),
        responseLanguage: responseLanguage.slice(0, 16),
        reducedMotion: false,
        performanceMode: false,
        memoryEnabled: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(pubRef, {
        displayName: (user.displayName || 'APIK User').slice(0, 100),
        preferredLanguage: preferredLanguage.slice(0, 12),
        responseLanguage: responseLanguage.slice(0, 16),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('User profile sync notice:', err instanceof Error ? err.message : err);
  }
  if (user.email) {
    const privRef = doc(db, 'users', user.uid, 'private', 'profile');
    try {
      const privSnap = await getDoc(privRef);
      if (!privSnap.exists()) {
        await setDoc(privRef, {
          uid: user.uid,
          email: user.email.slice(0, 254),
          dailyBudgetUsd: 5,
          monthlyBudgetUsd: 50,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(privRef, {
          email: user.email.slice(0, 254),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn('Private profile sync notice:', err instanceof Error ? err.message : err);
    }
  }
}

export async function loadChatsFromFirestore(uid: string): Promise<ChatConversation[]> {
  const path = 'chats';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(40));
    const snap = await getDocs(q);
    const chats: ChatConversation[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      const msgSnap = await getDocs(
        query(collection(db, 'chats', d.id, 'messages'), orderBy('createdAt', 'asc'), limit(60))
      );
      const messages: ChatMessage[] = msgSnap.docs.map((m) => {
        const md = m.data();
        return {
          id: m.id,
          role: md.role || 'assistant',
          content: md.content || '',
          createdAt: md.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
          councilLog: md.councilLog,
          executionSummary: md.executionSummary,
          branchId: md.branchId,
        };
      });
      chats.push({
        id: d.id,
        title: data.title || 'Untitled Chat',
        folder: data.folder || 'General',
        projectId: data.projectId || undefined,
        mode: data.mode || 'web_work',
        effort: data.effort || 'auto',
        pinned: Boolean(data.pinned),
        archived: Boolean(data.archived),
        updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
        messages,
      });
    }
    return chats.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveChatToFirestore(uid: string, chat: ChatConversation): Promise<void> {
  const chatPath = `chats/${chat.id}`;
  const chatRef = doc(db, 'chats', chat.id);
  try {
    const chatSnap = await getDoc(chatRef);
    if (!chatSnap.exists()) {
      await setDoc(chatRef, {
        id: chat.id,
        ownerId: uid,
        projectId: (chat.projectId || '').slice(0, 128),
        folder: (chat.folder || 'General').slice(0, 64),
        title: chat.title.slice(0, 160),
        mode: chat.mode,
        effort: chat.effort,
        pinned: chat.pinned,
        archived: chat.archived,
        messageCount: Math.min(10000, chat.messages.length),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(chatRef, {
        projectId: (chat.projectId || '').slice(0, 128),
        folder: (chat.folder || 'General').slice(0, 64),
        title: chat.title.slice(0, 160),
        mode: chat.mode,
        effort: chat.effort,
        pinned: chat.pinned,
        archived: chat.archived,
        messageCount: Math.min(10000, chat.messages.length),
        updatedAt: serverTimestamp(),
      });
    }

    for (const msg of chat.messages.slice(-20)) {
      const msgRef = doc(db, 'chats', chat.id, 'messages', msg.id);
      const msgSnap = await getDoc(msgRef);
      if (!msgSnap.exists()) {
        await setDoc(msgRef, {
          id: msg.id,
          chatId: chat.id,
          ownerId: uid,
          role: msg.role,
          content: msg.content.slice(0, 50000),
          ...(msg.councilLog ? { councilLog: msg.councilLog.slice(0, 80) } : {}),
          ...(msg.executionSummary ? { executionSummary: msg.executionSummary } : {}),
          ...(msg.branchId ? { branchId: msg.branchId.slice(0, 64) } : {}),
          createdAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, chatPath);
  }
}

export async function deleteChatFromFirestore(chatId: string): Promise<void> {
  const path = `chats/${chatId}`;
  try {
    await deleteDoc(doc(db, 'chats', chatId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveProjectToFirestore(uid: string, project: WorkspaceProject): Promise<void> {
  const path = `projects/${project.id}`;
  const projRef = doc(db, 'projects', project.id);
  try {
    const snap = await getDoc(projRef);
    if (!snap.exists()) {
      await setDoc(projRef, {
        id: project.id,
        ownerId: uid,
        name: project.name.slice(0, 120),
        description: project.description.slice(0, 500),
        mode: project.mode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(projRef, {
        name: project.name.slice(0, 120),
        description: project.description.slice(0, 500),
        mode: project.mode,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadProjectsFromFirestore(uid: string): Promise<WorkspaceProject[]> {
  const path = 'projects';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: data.name || 'Project',
        description: data.description || '',
        mode: data.mode || 'web_work',
        createdAt: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
        updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
