import { AppError } from "../../utils/app-error";

// Direct payment rules apply only to events the System Admin marked as controlled.
export function assertControlledEvent(event: { directPaymentRequired: boolean }): void {
  if (!event.directPaymentRequired) {
    throw new AppError(409, "This event is not under direct vendor payment control.");
  }
}
