import { realpath, stat } from 'node:fs/promises';

export class WorkspaceNotRegisteredError extends Error {
  constructor(workspaceId: string) {
    super(`Workspace is not registered: ${workspaceId}`);
    this.name = 'WorkspaceNotRegisteredError';
  }
}

export class WorkspaceRegistry {
  private constructor(private readonly directories: ReadonlyMap<string, string>) {}

  static async fromEntries(entries: Record<string, string>): Promise<WorkspaceRegistry> {
    const directories = new Map<string, string>();
    for (const [workspaceId, directory] of Object.entries(entries)) {
      if (!workspaceId.trim()) throw new Error('Workspace ID cannot be empty');
      const canonical = await realpath(directory);
      const details = await stat(canonical);
      if (!details.isDirectory())
        throw new Error(`Workspace path must be a directory: ${workspaceId}`);
      directories.set(workspaceId, canonical);
    }
    return new WorkspaceRegistry(directories);
  }

  async resolve(workspaceId: string): Promise<string> {
    const directory = this.directories.get(workspaceId);
    if (!directory) throw new WorkspaceNotRegisteredError(workspaceId);
    return directory;
  }

  list(): Array<{ workspaceId: string; directory: string }> {
    return Array.from(this.directories, ([workspaceId, directory]) => ({ workspaceId, directory }));
  }
}
