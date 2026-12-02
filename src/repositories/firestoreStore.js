import { Firestore } from '@google-cloud/firestore';
import { DEFAULT_RUBRICS } from '../schemas.js';

/**
 * Cloud Firestore repository implementing the same contract as LocalJsonStore.
 */
export class FirestoreStore {
  constructor(projectId) {
    this.mode = 'firestore';
    this.client = new Firestore({ projectId });
  }

  async listRubrics() {
    const snap = await this.client.collection('rubrics').get();
    if (snap.empty) {
      for (const rubric of DEFAULT_RUBRICS) {
        await this.client.collection('rubrics').doc(rubric.id).set(rubric);
      }
      return DEFAULT_RUBRICS;
    }
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  async getRubric(rubricId) {
    const doc = await this.client.collection('rubrics').doc(rubricId).get();
    if (doc.exists) {
      return { id: doc.id, ...doc.data() };
    }
    // Seed defaults if collection was empty before single-get
    const rubrics = await this.listRubrics();
    return rubrics.find((r) => r.id === rubricId) || null;
  }

  async createRubric(rubric) {
    await this.client.collection('rubrics').doc(rubric.id).set(rubric);
    return rubric;
  }

  async saveSubmission(submission) {
    await this.client.collection('submissions').doc(submission.id).set(submission);
    return submission;
  }

  async getSubmission(submissionId) {
    const doc = await this.client.collection('submissions').doc(submissionId).get();
    return doc.exists ? { id: doc.id, ...doc.data() } : null;
  }

  async listSubmissions() {
    const snap = await this.client
      .collection('submissions')
      .orderBy('created_at', 'desc')
      .limit(50)
      .get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
}
