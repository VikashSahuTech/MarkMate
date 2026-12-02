import { config } from '../config.js';
import { FirestoreStore } from './firestoreStore.js';
import { LocalJsonStore } from './localJsonStore.js';

/**
 * Factory creating the active persistence repository based on environment configuration.
 */
export function createStore({
  firestoreProjectId = config.firestoreProjectId,
  dataDir = config.dataDir,
} = {}) {
  if (firestoreProjectId) {
    return new FirestoreStore(firestoreProjectId);
  }
  return new LocalJsonStore(dataDir);
}
