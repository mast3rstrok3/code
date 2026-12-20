import { createAppStackEnvironmentAtoms } from "@t3tools/client-runtime/state/app-stacks";

import { connectionAtomRuntime } from "../connection/runtime.ts";

/** The environment's App Stacks: the controller's status, stacks, bundle plans and pod logs. */
export const appStackEnvironment = createAppStackEnvironmentAtoms(connectionAtomRuntime);
