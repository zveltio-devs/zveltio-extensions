// What the engine's job runner runs (ADR 0022): `zveltio extension pack` builds engine/jobs.js from it.
import { libraryJobs } from './library.js';
import { retentionJobs } from './retention.js';

export default { ...retentionJobs, ...libraryJobs };
