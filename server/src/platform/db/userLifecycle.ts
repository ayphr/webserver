export type UserCleanupHook = (userUuid: string) => Promise<void>;

const cleanupHooks = new Map<string, UserCleanupHook>();

/**
 * Register a module's per-user cleanup hook so account deletion does not
 * require importing every domain repository into authAccountService.
 */
export function registerUserCleanup(name: string, hook: UserCleanupHook): void {
  cleanupHooks.set(name, hook);
}

export async function runUserCleanup(userUuid: string): Promise<void> {
  await Promise.all(Array.from(cleanupHooks.values()).map((hook) => hook(userUuid)));
}

export function listRegisteredUserCleanups(): readonly string[] {
  return Array.from(cleanupHooks.keys());
}
