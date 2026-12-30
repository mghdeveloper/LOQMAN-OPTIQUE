DO $$ BEGIN
  CREATE TYPE "PrescriptionSource" AS ENUM ('DOCTOR', 'BRANCH_MEASUREMENT', 'OLD_GLASSES');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "CustomerPrescription"
  ADD COLUMN IF NOT EXISTS "source" "PrescriptionSource" NOT NULL DEFAULT 'DOCTOR';
