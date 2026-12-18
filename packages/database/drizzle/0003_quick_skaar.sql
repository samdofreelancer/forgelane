DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "projects" WHERE "workspace_id" IS NULL) THEN
    RAISE EXCEPTION 'Cannot enforce projects.workspace_id NOT NULL: assign every legacy project to its intended workspace first.';
  END IF;
END $$;

ALTER TABLE "projects" ALTER COLUMN "workspace_id" SET NOT NULL;
