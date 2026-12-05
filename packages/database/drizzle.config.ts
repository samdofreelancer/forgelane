import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './packages/database/src/schema/index.ts',
  out: './packages/database/drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url:
      (Reflect.get(process.env, 'DATABASE_URL') as string | undefined) ??
      'postgresql://forgelane:forgelane@localhost:5432/forgelane',
  },
});
