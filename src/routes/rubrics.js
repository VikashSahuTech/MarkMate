import { Router } from 'express';
import { buildRubricEntity } from '../domain/grading.js';
import { asyncHandler } from '../http/utils.js';

export function createRubricsRouter({ store }) {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const rubrics = await store.listRubrics();
      res.json({ rubrics });
    })
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const rubric = buildRubricEntity(req.body);
      await store.createRubric(rubric);
      res.status(201).json({ rubric });
    })
  );

  return router;
}
