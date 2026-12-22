"use client";

import * as React from "react";

import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { courses, upcomingPrograms } from "@/lib/data/courses";
import {
  submitLead,
  validateLead,
  type FieldErrors,
  type LeadKind,
  type LeadPayloadMap,
} from "@/lib/forms";
import { siteConfig } from "@/lib/site-config";
import { withCampaign } from "@/lib/tracking";
import { cn } from "@/lib/utils";

import {
  CheckboxGroupField,
  ConsentCheckbox,
  PhoneField,
  SelectField,
  TextAreaField,
  TextField,
  type SelectOption,
} from "./fields";
import { ctaButton, primaryButton } from "./styles";

type Status = "idle" | "submitting" | "success" | "error";

export type LeadFormProps<K extends LeadKind> = {
  kind: K;
  /** Pre-selects the course/programme (also used for hidden programSlug on `interest`). */
  courseSlug?: string;
  /** Page path recorded with the lead. */
  sourcePath?: string;
  submitLabel?: string;
  /** Replaces the default success text. */
  successTitle?: string;
  successMessage?: string;
  onSuccess?: () => void;
  className?: string;
  /** `contact` and `popup`: preselected "What are you looking for?" value. */
  defaultLookingFor?: string;
  /** `contact` only: told when the course changes. */
  onCourseChange?: (slug: string) => void;
  /** `contact` only: request context put above the person's message, so whoever reads the lead sees it. */
  messageContext?: string;
};

const courseOptions: SelectOption[] = courses.map((c) => ({
  value: c.slug,
  label: `${c.code}: ${c.name}`,
}));

/** `contact` form: every course, plus a way out for people who have not chosen one. */
const contactCourseOptions: SelectOption[] = [
  ...courses.map((c) => ({ value: c.slug, label: `${c.code} – ${c.name}` })),
  { value: "general", label: "Not sure / General enquiry" },
];

export const lookingForOptions: SelectOption[] = [
  { value: "group", label: "Group coaching" },
  { value: "one-to-one", label: "One-to-one coaching" },
  { value: "general", label: "General enquiry" },
];

const interestOptions: SelectOption[] = [
  ...courseOptions,
  ...upcomingPrograms.map((u) => ({ value: u.slug, label: u.name })),
];

const DEFAULT_LABELS: Record<LeadKind, string> = {
  masterclass: "Reserve my seat",
  diagnostic: "Join the diagnostic waitlist",
  contact: "Send message",
  firms: "Send request",
  newsletter: "Subscribe",
  interest: "Register interest",
  popup: "Send enquiry",
};

const DEFAULT_SUCCESS: Record<LeadKind, { title: string; message: string }> = {
  masterclass: {
    title: "You’re registered",
    message: "We have your details. We will email you the session information.",
  },
  diagnostic: {
    title: "You’re on the waitlist",
    message: "The diagnostic is not ready yet. We will email you when it opens.",
  },
  contact: {
    title: "Message sent",
    message: "Thank you. We will reply to the email address you gave us.",
  },
  firms: {
    title: "Request sent",
    message: "Thank you. We will contact you about group training.",
  },
  newsletter: {
    title: "You’re subscribed",
    message: "Thank you. Watch your inbox for the next update.",
  },
  interest: {
    title: "Interest registered",
    message: "Thank you. We will email you when there is news.",
  },
  popup: {
    title: "Enquiry sent",
    message: "Thank you. I’ll review your details and get back to you by call, WhatsApp or email.",
  },
};

const SUBMITTING_LABELS: Partial<Record<LeadKind, string>> = {
  newsletter: "Subscribing…",
};

const str = (fd: FormData, key: string): string => {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
};
const opt = (fd: FormData, key: string): string | undefined =>
  str(fd, key) || undefined;

/** Reads the DOM form into a typed payload for the given kind. */
function readPayload<K extends LeadKind>(
  kind: K,
  fd: FormData,
  extra: { courseSlug?: string; sourcePath?: string },
): Partial<LeadPayloadMap[K]> {
  const base = {
    // Unchecked checkbox is absent from FormData, so this is always a real boolean.
    caslConsent: fd.get("caslConsent") === "on",
    sourcePath: extra.sourcePath,
    website: str(fd, "website"),
  };
  const course = opt(fd, "courseSlug") ?? extra.courseSlug;

  let payload: unknown;
  switch (kind) {
    case "masterclass":
      payload = {
        ...base,
        name: str(fd, "name"),
        email: str(fd, "email"),
        phone: opt(fd, "phone"),
        courseSlug: course,
      };
      break;
    case "diagnostic":
      payload = {
        ...base,
        name: str(fd, "name"),
        email: str(fd, "email"),
        phone: opt(fd, "phone"),
        courseSlug: course ?? "",
        examDate: opt(fd, "examDate"),
      };
      break;
    case "contact":
    case "popup":
      payload = {
        ...base,
        name: str(fd, "name"),
        email: str(fd, "email"),
        phone: opt(fd, "phone"),
        courseSlug: course,
        message: str(fd, "message"),
      };
      break;
    case "firms":
      payload = {
        ...base,
        companyName: str(fd, "companyName"),
        contactName: str(fd, "contactName"),
        email: str(fd, "email"),
        phone: opt(fd, "phone"),
        teamSize: str(fd, "teamSize"),
        courseSlugs: fd.getAll("courseSlugs").map(String),
        message: opt(fd, "message"),
      };
      break;
    case "newsletter":
      payload = { ...base, email: str(fd, "email") };
      break;
    case "interest":
      payload = {
        ...base,
        name: opt(fd, "name"),
        email: str(fd, "email"),
        phone: opt(fd, "phone"),
        programSlug: opt(fd, "programSlug") ?? extra.courseSlug ?? "",
      };
      break;
  }
  return payload as Partial<LeadPayloadMap[K]>;
}

export function LeadForm<K extends LeadKind>({
  kind,
  courseSlug,
  sourcePath,
  submitLabel,
  successTitle,
  successMessage,
  onSuccess,
  className,
  defaultLookingFor,
  onCourseChange,
  messageContext,
}: LeadFormProps<K>) {
  const [status, setStatus] = React.useState<Status>("idle");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const formRef = React.useRef<HTMLFormElement>(null);
  const successRef = React.useRef<HTMLDivElement>(null);

  // Move focus to the confirmation so keyboard and screen-reader users land on it.
  React.useEffect(() => {
    if (status === "success") successRef.current?.focus();
  }, [status]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status === "submitting") return;
    const form = e.currentTarget;
    const fd = new FormData(form);
    const payload = readPayload(kind, fd, { courseSlug, sourcePath });
    if (kind === "contact" || kind === "popup") {
      const contact = payload as Partial<LeadPayloadMap["contact"]>;
      const looking = lookingForOptions.find((o) => o.value === str(fd, "lookingFor"))?.label;
      const context = [messageContext, looking].filter(Boolean).join(" · ");
      contact.message = [context && `[${context}]`, contact.message].filter(Boolean).join("\n");
      contact.sourcePath = withCampaign(sourcePath ?? (kind === "popup" ? window.location.pathname : "/contact"));
    }
    const found = validateLead(kind, payload);
    setErrors(found);

    if (Object.keys(found).length > 0) {
      setStatus("idle");
      // Focus first invalid control after React paints aria-invalid.
      requestAnimationFrame(() => {
        const firstName = Object.keys(found)[0];
        const el =
          form.querySelector<HTMLElement>(`[name="${firstName}"]`) ??
          form.querySelector<HTMLElement>("[aria-invalid='true']");
        el?.focus();
      });
      return;
    }

    setStatus("submitting");
    try {
      await submitLead(kind, payload as LeadPayloadMap[K]);
      setStatus("success");
      onSuccess?.();
    } catch {
      setStatus("error");
    }
  }

  if (status === "success") {
    const fallback = DEFAULT_SUCCESS[kind];
    return (
      <div
        ref={successRef}
        tabIndex={-1}
        role="status"
        aria-live="polite"
        className={cn(
          "flex max-w-120 items-start gap-3 rounded-panel border border-success/30 bg-success-bg p-5 text-foreground outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          className,
        )}
      >
        <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
        <div>
          <p className="text-base font-semibold text-heading">{successTitle ?? fallback.title}</p>
          <p className="mt-1 text-sm text-foreground">{successMessage ?? fallback.message}</p>
        </div>
      </div>
    );
  }

  const errorList = Object.values(errors);
  const submitting = status === "submitting";
  const showCourseHidden = courseSlug && kind === "interest";

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      className={cn("flex flex-col", kind === "popup" ? "gap-5" : "gap-6", kind === "firms" ? "max-w-2xl" : "max-w-120", className)}
    >
      {kind === "masterclass" && (
        <>
          <TextField name="name" label="Name" required autoComplete="name" error={errors.name} />
          <TextField name="email" label="Email" type="email" required autoComplete="email" error={errors.email} />
          <PhoneField
            name="phone"
            label="Phone"
            required
            hint="We'll use this for a call or WhatsApp update."
            error={errors.phone}
          />
          <SelectField
            name="courseSlug"
            label="Which exam are you preparing for?"
            options={courseOptions}
            defaultValue={courseSlug}
            error={errors.courseSlug}
          />
        </>
      )}

      {kind === "diagnostic" && (
        <>
          <TextField name="name" label="Name" required autoComplete="name" error={errors.name} />
          <TextField name="email" label="Email" type="email" required autoComplete="email" error={errors.email} />
          <PhoneField
            name="phone"
            label="Phone"
            required
            hint="We'll use this for a call or WhatsApp update."
            error={errors.phone}
          />
          <SelectField
            name="courseSlug"
            label="Which exam are you preparing for?"
            required
            options={courseOptions}
            defaultValue={courseSlug}
            error={errors.courseSlug}
          />
          <TextField
            name="examDate"
            label="Exam date"
            hint="Roughly is fine."
            error={errors.examDate}
          />
        </>
      )}

      {kind === "contact" && (
        <>
          <div className="grid gap-6 sm:grid-cols-2 sm:gap-4">
            <TextField name="name" label="Full name" required autoComplete="name" error={errors.name} />
            <TextField name="email" label="Email" type="email" required autoComplete="email" error={errors.email} />
          </div>
          <PhoneField
            name="phone"
            label="Phone"
            required
            hint="We'll use this for a call or WhatsApp update."
            error={errors.phone}
          />
          <SelectField
            name="courseSlug"
            label="Course"
            required
            options={contactCourseOptions}
            defaultValue={courseSlug}
            onValueChange={onCourseChange}
            error={errors.courseSlug}
          />
          <SelectField
            name="lookingFor"
            label="What are you looking for?"
            options={lookingForOptions}
            defaultValue={defaultLookingFor}
          />
          <TextAreaField name="message" label="Message" rows={4} error={errors.message} />
        </>
      )}

      {kind === "popup" && (
        <>
          <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
            <TextField name="name" label="Full name" required autoComplete="name" error={errors.name} />
            <TextField name="email" label="Email" type="email" required autoComplete="email" error={errors.email} />
          </div>
          <PhoneField name="phone" label="Phone" required error={errors.phone} />
          <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
            <SelectField
              name="courseSlug"
              label="Course"
              required
              options={contactCourseOptions}
              defaultValue={courseSlug}
              error={errors.courseSlug}
            />
            <SelectField
              name="lookingFor"
              label="Looking for"
              options={lookingForOptions}
              defaultValue={defaultLookingFor ?? "general"}
            />
          </div>
          <TextAreaField name="message" label="Your question" rows={2} error={errors.message} />
        </>
      )}

      {kind === "firms" && (
        <>
          <TextField name="companyName" label="Company" required autoComplete="organization" error={errors.companyName} />
          <TextField name="contactName" label="Your name" required autoComplete="name" error={errors.contactName} />
          <TextField name="email" label="Work email" type="email" required autoComplete="email" error={errors.email} />
          <PhoneField
            name="phone"
            label="Phone"
            required
            hint="We'll use this for a call or WhatsApp update."
            error={errors.phone}
          />
          <TextField
            name="teamSize"
            label="Number of people to train"
            required
            inputMode="numeric"
            error={errors.teamSize}
          />
          <CheckboxGroupField
            name="courseSlugs"
            legend="Which courses?"
            options={courseOptions}
            error={errors.courseSlugs}
          />
          <TextAreaField name="message" label="Anything else we should know?" rows={4} error={errors.message} />
        </>
      )}

      {kind === "newsletter" && (
        <TextField name="email" label="Email" type="email" required autoComplete="email" error={errors.email} />
      )}

      {kind === "interest" && (
        <>
          <TextField name="name" label="Name" required autoComplete="name" error={errors.name} />
          <TextField name="email" label="Email" type="email" required autoComplete="email" error={errors.email} />
          <PhoneField
            name="phone"
            label="Phone"
            required
            hint="We'll use this for a call or WhatsApp update."
            error={errors.phone}
          />
          {showCourseHidden ? (
            <input type="hidden" name="programSlug" value={courseSlug} />
          ) : (
            <SelectField
              name="programSlug"
              label="What are you interested in?"
              required
              options={interestOptions}
              error={errors.programSlug}
            />
          )}
        </>
      )}

      <ConsentCheckbox required={kind === "newsletter"} error={errors.caslConsent}>
        {kind === "contact" || kind === "popup" ? "Email me exam tips and batch updates. Optional; unsubscribe at any time." : undefined}
      </ConsentCheckbox>

      <div aria-hidden="true" className="sr-only">
        <label>
          Website
          <input name="website" type="text" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div
        role="alert"
        className={errorList.length > 0 || status === "error" ? "" : "sr-only"}
      >
        {errorList.length > 1 ? (
          <div className="rounded-xl border border-destructive/40 bg-destructive-bg p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
              <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
              Fix {errorList.length} things to continue:
            </p>
            <ul className="mt-2 list-disc space-y-0.5 pl-9 text-sm text-foreground">
              {errorList.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {status === "error" ? (
          <p className="flex items-start gap-1.5 text-sm font-medium text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            We could not send this. Check your connection and try again, or email{" "}
            {siteConfig.contact.email}.
          </p>
        ) : null}
      </div>

      <Button
        type="submit"
        disabled={submitting}
        aria-disabled={submitting}
        aria-busy={submitting}
        className={cn(
          kind === "newsletter" ? primaryButton : ctaButton,
          "w-full gap-2",
          kind !== "contact" && kind !== "popup" && "sm:w-auto sm:min-w-48",
        )}
      >
        {submitting ? (
          <>
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
            {SUBMITTING_LABELS[kind] ?? "Sending…"}
          </>
        ) : (
          (submitLabel ?? DEFAULT_LABELS[kind])
        )}
      </Button>
    </form>
  );
}
