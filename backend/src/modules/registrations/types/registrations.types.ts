import type { RegistrationPaymentState } from "@prisma/client";

import type { PaginationInput } from "../../../utils/pagination";

export type CreateRegistrationInput = {
  eventId: string;
  studentId: string;
  phone?: string | undefined;
};

export type RegistrationListFilters = PaginationInput & {
  eventId?: string | undefined;
  search?: string | undefined;
  paymentState?: RegistrationPaymentState | undefined;
};

export type RemoveRegistrationInput = {
  reason: string;
};
