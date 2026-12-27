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

const page = (path: string) => new URL(path, env.corsOrigins[0]).toString();
const changedThings = {
  password: ["Your password was changed", "Somebody changed the password of your account. All other devices were signed out."],
  email: ["Your email address was changed", "Somebody changed the email address of your account. This address no longer works for signing in or for a new password."],
  authenticator: ["Your authenticator was replaced", "A System Admin reset the authenticator of your account, because it was reported lost. The old one no longer works."],
} as const;

type RegistrationSummary = { id: string; registrationCode: string; event: { title: string } };
type ComplaintSummary = { id: string; reference: string };
/** A null fee means the organizers have not stated one. */
type FeeSummary = { registrationFee?: string | null };

export const notificationsService = {
  /** So that the owner notices when it was somebody else. */
  accountChanged(to: string, what: keyof typeof changedThings) {
    if (env.EMAIL_NOTIFICATIONS === "off") return;
    const [heading, text] = changedThings[what];
    enqueue({
      to,
      subject: heading,
      heading,
      paragraphs: [text, "If it was you, you need not do anything. If not, tell the System Admin at once."],
      link: page("/my"),
      linkLabel: "Open the site",
    });
  },

  /** True when it was handed to the mail queue; the System Admin passes the link on in any case. */
  passwordLink(to: string, link: string, eventTitle?: string) {
    if (env.EMAIL_NOTIFICATIONS === "off") return false;
    enqueue({
      to,
      subject: eventTitle ? `You work on ${eventTitle}` : "Choose your password",
      heading: eventTitle ? `You are on the team of ${eventTitle}` : "Choose your password",
      paragraphs: [
        "A System Admin made this link for you. Choose a password with it, then sign in with your email address. It works once, for 48 hours.",
        "Event teams also need a setup code for an authenticator app. The System Admin gives you that code personally.",
      ],
      link,
      linkLabel: "Choose my password",
    });
    return true;
  },

  teamAssigned(to: string, eventTitle: string, role: string) {
    if (env.EMAIL_NOTIFICATIONS === "off") return;
    enqueue({
      to,
      subject: `You work on ${eventTitle}`,
      heading: `You are on the team of ${eventTitle}`,
      paragraphs: [`Your role is ${role}. Sign in with this email address to see what waits for you.`],
      link: page("/dashboard/my-events"),
      linkLabel: "Open my events",
    });
  },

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
