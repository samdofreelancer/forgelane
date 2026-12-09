export interface Project {
  id: string;
  name: string;
  workspaceId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
