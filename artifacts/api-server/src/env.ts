import { loadProjectEnv, readPort } from "@workspace/env-config";

// Side effect: load .env before any other module reads process.env.
loadProjectEnv();

export { readPort };
