import brickCourse from '../rubrics/brick-course.json' with { type: 'json' };
import pipeJoint from '../rubrics/pipe-joint.json' with { type: 'json' };
import wireJoint from '../rubrics/wire-joint.json' with { type: 'json' };
import { rubricSchema, type Rubric } from './domain/rubric.ts';

// Imported, not read from disk, so the hosted build bundles them.
export const rubrics: Record<string, Rubric> = Object.fromEntries(
  [wireJoint, pipeJoint, brickCourse].map((r) => {
    const rubric = rubricSchema.parse(r);
    return [rubric.id, rubric];
  }),
);
