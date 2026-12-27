-- A lost authenticator is marked as reset. Its owner enrolls a new one with a one-use code.
ALTER TABLE "MfaFactor" ADD COLUMN "resetAt" TIMESTAMP(3);
