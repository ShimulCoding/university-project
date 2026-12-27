import type { UserProfile } from "../../users/users.mappers";

export type RegisterInput = {
  fullName: string;
  email: string;
  password: string;
  studentId: string;
  batch: string;
  department: string;
  section: string;
};

export type LoginInput = {
  studentId: string;
  password: string;
};

export type InternalLoginInput = {
  email: string;
  password: string;
};

export type EventTeamLoginInput = InternalLoginInput & {
  eventLookupKey?: string | undefined;
};

export type ForgotPasswordInput = {
  studentId?: string | undefined;
  email: string;
};

export type ResetPasswordInput = {
  token: string;
  newPassword: string;
};

export type AuthSessionResult = {
  user: UserProfile;
  accessToken: string;
  refreshToken: string;
};

export type MfaChallengeResult = {
  mfaRequired: true;
  mode: "ENROLL" | "VERIFY";
  ticket: string;
  user: UserProfile;
};
export type LoginResult = AuthSessionResult | MfaChallengeResult;

export type ChangePasswordInput = { currentPassword: string; newPassword: string };
