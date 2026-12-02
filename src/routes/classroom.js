import { Router } from 'express';
import { asyncHandler, getBearerToken } from '../http/utils.js';

export function createClassroomRouter({ classroomExporter }) {
  const router = Router();

  router.get(
    '/courses',
    asyncHandler(async (req, res) => {
      const result = await classroomExporter.listClassroomCourses(getBearerToken(req));
      res.json(result);
    })
  );

  router.get(
    '/courses/:courseId/coursework',
    asyncHandler(async (req, res) => {
      const result = await classroomExporter.listClassroomCourseWork(
        req.params.courseId,
        getBearerToken(req)
      );
      res.json(result);
    })
  );

  return router;
}
