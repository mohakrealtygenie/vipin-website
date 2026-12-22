/**
 * Lead-form types, validation and the single submit stub.
 * Front-end only: nothing is stored or sent until a provider is connected.
 *
 * CASL: every payload carries `caslConsent`, an explicit boolean taken from an
 * unchecked-by-default checkbox. `false` is a valid answer for every form
 * except `newsletter`, whose only purpose is email and so needs `true`.
 */

import { isValidPhoneNumber } from "libphonenumber-js";

import { CONSENT_COOKIE, VISITOR_COOKIE, readCookie } from "@/lib/tracking";

export type LeadKind =
  | "masterclass"
  | "diagnostic"
  | "contact"
  | "firms"
  | "newsletter"
  | "interest"
  /** The enquiry pop-up shown across the site. */
  | "popup";

type WithConsent = {
  /** Explicit boolean from the consent checkbox. Never undefined. */
  caslConsent: boolean;
  /** Page the form was submitted from, e.g. "/securities/cire". */
  sourcePath?: string;
  /** Honeypot field. Real users never fill this. */
  website?: string;
};

export type MasterclassLead = WithConsent & {
  name: string;
  email: string;
  /** E.164 phone number, e.g. "+14165550123". */
  phone?: string;
  /** Course slug the person cares about most. */
  courseSlug?: string;
};

export type DiagnosticLead = WithConsent & {
  name: string;
  email: string;
  /** E.164 phone number, e.g. "+14165550123". */
  phone?: string;
  courseSlug: string;
  /** Free text or ISO date. */
  examDate?: string;
};

export type ContactLead = WithConsent & {
  name: string;
  email: string;
  phone?: string;
  courseSlug?: string;
  message?: string;
};

/** Same fields as the contact page; kept apart so the admin can see which leads came from the pop-up. */
export type PopupLead = ContactLead;

export type FirmsLead = WithConsent & {
  companyName: string;
  contactName: string;
  email: string;
  phone?: string;
  teamSize: string;
  courseSlugs: string[];
  message?: string;
};

export type NewsletterLead = WithConsent & {
  email: string;
};

export type InterestLead = WithConsent & {
  name?: string;
  email: string;
  /** E.164 phone number, e.g. "+14165550123". */
  phone?: string;
  /** Course or upcoming-programme slug. */
  programSlug: string;
};

export type LeadPayloadMap = {
  masterclass: MasterclassLead;
  diagnostic: DiagnosticLead;
  contact: ContactLead;
  firms: FirmsLead;
  newsletter: NewsletterLead;
  interest: InterestLead;
  popup: PopupLead;
};

export type SubmitResult = { ok: true };

export type FieldErrors = Record<string, string>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const isBlank = (v: unknown): boolean =>
  typeof v !== "string" || v.trim().length === 0;

/**
 * Client-side validation. Returns an object of `field -> message`; empty means valid.
 * Messages are plain English so they can be shown next to the field.
 */
export function validateLead<K extends LeadKind>(
  kind: K,
  payload: Partial<LeadPayloadMap[K]>,
): FieldErrors {
  const p = payload as Record<string, unknown>;
  const errors: FieldErrors = {};

  const requireText = (field: string, label: string) => {
    if (isBlank(p[field])) errors[field] = `Enter ${label}.`;
  };
  const requireEmail = () => {
    if (isBlank(p.email)) errors.email = "Enter your email address.";
    else if (!EMAIL_RE.test(String(p.email).trim()))
      errors.email = "Enter a valid email address, like name@example.com.";
  };

  if (typeof p.caslConsent !== "boolean") {
    errors.caslConsent = "Consent must be explicitly true or false.";
  }

  switch (kind) {
    case "masterclass":
      requireText("name", "your name");
      requireEmail();
      break;
    case "diagnostic":
      requireText("name", "your name");
      requireEmail();
      requireText("courseSlug", "the exam you are preparing for");
      break;
    case "contact":
    case "popup":
      requireText("name", "your name");
      requireEmail();
      requireText("courseSlug", "the course you are asking about");
      break;
    case "firms":
      requireText("companyName", "your company name");
      requireText("contactName", "a contact name");
      requireEmail();
      requireText("teamSize", "the size of your team");
      if (!Array.isArray(p.courseSlugs) || p.courseSlugs.length === 0)
        errors.courseSlugs = "Choose at least one course.";
      break;
    case "newsletter":
      requireEmail();
      // The only purpose of this form is marketing email, so consent must be given.
      if (p.caslConsent === false) errors.caslConsent = "Please confirm you’d like to receive emails.";
      break;
    case "interest":
      requireText("name", "your name");
      requireEmail();
      requireText("programSlug", "the programme you are interested in");
      break;
  }

  // Phone is required on every form that shows the field (all but newsletter).
  if (kind !== "newsletter") {
    if (isBlank(p.phone)) errors.phone = "Enter your phone number.";
    else if (!isValidPhoneNumber(String(p.phone)))
      errors.phone = "Enter a valid phone number, including the country code.";
  }

  return errors;
}

/**
 * Single submit entry point for every lead form.
 */
export async function submitLead<K extends LeadKind>(
  kind: K,
  payload: LeadPayloadMap[K],
): Promise<SubmitResult> {
  const body: Record<string, unknown> = {
    kind,
    ...payload,
  };
  // Some forms do not pass sourcePath; the admin still needs to know which page a lead came from.
  if (!payload.sourcePath) {
    body.sourcePath = window.location.pathname;
  }

  const consent = readCookie(CONSENT_COOKIE);
  const visitorId = readCookie(VISITOR_COOKIE);
  if (consent === "granted" && visitorId) {
    body.visitorId = visitorId;
  }

  const response = await fetch("/api/leads", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error("Lead submit failed");
  }

  return { ok: true };
}
