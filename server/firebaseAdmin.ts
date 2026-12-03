import { initializeApp, getApps, getApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';

let config: any = {};
try {
  const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  }
} catch (e) {}

const projectId = config.projectId || process.env.FCM_PROJECT_ID || 'calm-coder-vkx2q';

const app = !getApps().length
  ? initializeApp({
      credential: applicationDefault(),
      projectId,
    })
  : getApp();

export const adminAuth = getAuth(app);
export const adminDb = config.firestoreDatabaseId
  ? getFirestore(app, config.firestoreDatabaseId)
  : getFirestore(app);
export const firebaseProjectConfig = config;
