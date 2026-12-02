import fs from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_RUBRICS } from '../schemas.js';

/**
 * File-backed JSON repository with serialized write queue to prevent race conditions
 * on concurrent submission updates.
 */
export class LocalJsonStore {
  constructor(dataDir = './data') {
    this.mode = 'local-json';
    this.dbFile = path.resolve(dataDir, 'db.json');
    this.writeQueue = Promise.resolve();
  }

  async #readOrInit() {
    await fs.mkdir(path.dirname(this.dbFile), { recursive: true });
    try {
      const raw = await fs.readFile(this.dbFile, 'utf8');
      return JSON.parse(raw);
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        throw new Error(`MarkMate database file is unreadable or corrupted (${this.dbFile}): ${err.message}`);
      }
      const initial = { rubrics: structuredClone(DEFAULT_RUBRICS), submissions: [] };
      await fs.writeFile(this.dbFile, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
  }

  async #enqueueWrite(mutator) {
    const task = this.writeQueue.then(async () => {
      const db = await this.#readOrInit();
      const result = mutator(db);
      const tmpFile = `${this.dbFile}.tmp`;
      await fs.writeFile(tmpFile, JSON.stringify(db, null, 2), 'utf8');
      await fs.rename(tmpFile, this.dbFile);
      return result;
    });
    this.writeQueue = task.catch(() => {});
    return task;
  }

  async listRubrics() {
    const db = await this.#readOrInit();
    return db.rubrics;
  }

  async getRubric(rubricId) {
    const rubrics = await this.listRubrics();
    return rubrics.find((r) => r.id === rubricId) || null;
  }

  async createRubric(rubric) {
    return this.#enqueueWrite((db) => {
      db.rubrics.push(rubric);
      return rubric;
    });
  }

  async saveSubmission(submission) {
    return this.#enqueueWrite((db) => {
      const idx = db.submissions.findIndex((s) => s.id === submission.id);
      if (idx >= 0) {
        db.submissions[idx] = submission;
      } else {
        db.submissions.unshift(submission);
      }
      return submission;
    });
  }

  async getSubmission(submissionId) {
    const db = await this.#readOrInit();
    return db.submissions.find((s) => s.id === submissionId) || null;
  }

  async listSubmissions() {
    const db = await this.#readOrInit();
    return db.submissions;
  }
}
