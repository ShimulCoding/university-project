import { env } from "../../config/env";
import { mailer, type NotificationEmail } from "../../config/mailer";

// Courtesy mail only: the website always shows the real status, so nothing here
// may delay or fail a request. Messages wait in memory and go out one at a time,
// which keeps a registration rush from flooding the mail provider. A restart
// drops whatever is still waiting.
const maxWaiting = 5_000;
const waiting: NotificationEmail[] = [];
let sending = false;

async function sendWaiting() {
  sending = true;
  try {
    for (let message = waiting.shift(); message; message = waiting.shift()) {
      try {
        await mailer.sendNotificationEmail(message);
      } catch {
        // No address or content in the log.
        console.error(JSON.stringify({ event: "notification.failure" }));
      }
    }
  } finally {
    sending = false;
  }
}

function enqueue(message: NotificationEmail) {
  if (waiting.length >= maxWaiting) {
    console.error(JSON.stringify({ event: "notification.dropped" }));
    return;
  }
  waiting.push(message);
  if (!sending) void sendWaiting();
}

const registrationLink = (registrationId: string) => new URL(`/registrations/${registrationId}`, env.corsOrigins[0]).toString();

type RegistrationSummary = { id: string; registrationCode: string; event: { title: string } };
type ComplaintSummary = { id: string; reference: string };
/** A null fee means the organizers have not stated one. */
type FeeSummary = { registrationFee?: string | null };

export const notificationsService = {
  registrationConfirmed(to: string, registration: RegistrationSummary & { event: FeeSummary }) {
    if (env.EMAIL_NOTIFICATIONS !== "all") return;
    const fee = registration.event.registrationFee ?? null;
    enqueue({
      to,
      subject: `Registered: ${registration.event.title}`,
      heading: "Your registration is confirmed",
      paragraphs: [
        `You are registered for ${registration.event.title}. Your registration code is ${registration.registrationCode}.`,
        fee === null
          ? "If this event has a fee, open your registration to submit your payment proof."
          : Number(fee) === 0
            ? "This event is free, so there is nothing to pay."
            : `The fee is BDT ${fee}. Open your registration to see how to pay and to send your payment proof.`,
      ],
      link: registrationLink(registration.id),
      linkLabel: "Open my registration",
    });
  },

  registrationRemoved(to: string, registration: RegistrationSummary, reason: string) {
    if (env.EMAIL_NOTIFICATIONS === "off") return;
    enqueue({
      to,
      subject: `Registration cancelled: ${registration.event.title}`,
      heading: "Your registration was cancelled by the event team",
      paragraphs: [
        `Your registration ${registration.registrationCode} for ${registration.event.title} was cancelled.`,
        `Reason: ${reason}`,
      ],
      link: new URL("/my", env.corsOrigins[0]).toString(),
      linkLabel: "Open my page",
    });
  },

  /** Says only that there is an answer: the text stays on the site, behind the sign-in. */
  complaintAnswered(to: string, complaint: ComplaintSummary) {
    if (env.EMAIL_NOTIFICATIONS === "off") return;
    enqueue({
      to,
      subject: `An answer to your complaint ${complaint.reference}`,
      heading: "There is an answer to your complaint",
      paragraphs: [`Somebody answered your complaint ${complaint.reference}. Sign in to read the answer and to write back.`],
      link: new URL(`/complaints/${complaint.id}`, env.corsOrigins[0]).toString(),
      linkLabel: "Read the answer",
    });
  },

  /** Tells reviewers that a complaint is new or was passed to them. No details. */
  complaintWaiting(recipients: string[], complaint: ComplaintSummary, eventSlug?: string | undefined) {
    if (env.EMAIL_NOTIFICATIONS === "off") return;
    const page = eventSlug ? `/dashboard/events/${eventSlug}/complaints` : "/dashboard/complaints";
    for (const to of recipients) {
      enqueue({
        to,
        subject: `Complaint ${complaint.reference} is waiting for you`,
        heading: "A complaint is waiting for you",
        paragraphs: [`Complaint ${complaint.reference} needs an answer. Sign in to read it.`],
        link: new URL(`${page}?complaintId=${complaint.id}`, env.corsOrigins[0]).toString(),
        linkLabel: "Open the complaint",
      });
    }
  },

  paymentReviewed(to: string, registration: RegistrationSummary, accepted: boolean, remark?: string | null) {
    if (env.EMAIL_NOTIFICATIONS === "off") return;
    enqueue({
      to,
      subject: `Payment ${accepted ? "accepted" : "not accepted"}: ${registration.event.title}`,
      heading: accepted ? "Your payment was accepted" : "Your payment proof was not accepted",
      paragraphs: [
        accepted
          ? `The finance team accepted your payment for ${registration.event.title} (${registration.registrationCode}).`
          : `The finance team could not accept your payment proof for ${registration.event.title} (${registration.registrationCode}). Open your registration to send a new one.`,
        ...(remark ? [`Note from the finance team: ${remark}`] : []),
      ],
      link: registrationLink(registration.id),
      linkLabel: "Open my registration",
    });
  },
};
