/**
 * One record per batch, shown on /upcoming-batches, the course page and (optionally) the top banner.
 * The records live in the LMS admin (Website › Batches) and are read by getCohorts() in
 * ./batches-source.ts; toCohort() below turns each into a Cohort. To move a batch from planned to open,
 * edit it there: set the start date, times and fee, publish the class schedule, set status
 * "Registration open". Pages update within about a minute; no page, URL or code changes.
 *
 * The functions here are pure: they take the list getCohorts() returned, so client components can use
 * them on a list passed down as a prop.
 *
 * The Cohort fields follow the client's CMS schema (cohort_id, course_id, delivery_format, schedule_type,
 * start_date, timezone, days_of_week, start_time, end_time, number_of_sessions, tuition, capacity,
 * seats_remaining, status, published, registration_url, updated_at). A field the admin leaves empty stays
 * out; never fill it with a guess. `note` is guidance for editors and is never shown on the site.
 *
 * Rules (client brief):
 * - Only `published` cohorts appear. A cohort whose start date has passed leaves the Upcoming list.
 * - The top banner may feature a cohort only when published, status "open" and starting in the future;
 *   otherwise it uses the neutral all-batches message (see bannerCohort / GENERIC_BANNER).
 * - Unconfirmed cohorts collect interest only and never show a made-up date.
 * - Times are always shown in both PT and EST (EST = PT + 2 hours, as Vipin asked).
 */

import { appUrl } from "@/lib/app-links"
import { siteConfig } from "@/lib/site-config"
import { getCourse } from "./courses"

export const batchesConfig = {
  guidanceEmail: "contact@vipingarg.com",
  appUrl: appUrl("signup", { campaign: "upcoming-batches" }),
} as const

export type BatchCourse = {
  code: string
  title: string
  category: string
  /** Concise placeholder pending final copy (client brief). */
  summary: string
  /** Course slug in lib/data/courses.ts: Course Details deep-link and contact form pre-fill. */
  slug: string
}

export type CohortFormat = "Weekday" | "Weekend" | "TBA"
/**
 * Client CMS statuses: draft, tentative, open, full, closed, completed.
 * "interest" (from the prototype config) = no date yet, interest list open; it displays as "Coming Soon".
 */
export type CohortStatus = "draft" | "tentative" | "open" | "full" | "closed" | "completed" | "interest"
export type Cohort = {
  id: string
  /** Course code, matching BatchCourse.code. */
  course: string
  title: string
  /** ISO date (YYYY-MM-DD) or null when not announced. */
  start: string | null
  dayLabel: string
  timing: string
  format: CohortFormat
  status: CohortStatus
  /** Editor guidance only. Not rendered. */
  note: string
  /** Shown in the page hero. Defaults to the first cohort with a date. */
  featured?: boolean

  /* ---- Client CMS schema (optional until real data exists) ---- */
  /** Default true. false hides the cohort everywhere. */
  published?: boolean
  deliveryFormat?: "group" | "private"
  /** IANA zone, e.g. "America/Vancouver" (PT) or "America/Toronto" (EST). Defaults to siteConfig.timezone. */
  timezone?: string
  daysOfWeek?: string[]
  /** 24h "HH:MM" in `timezone`. */
  startTime?: string
  endTime?: string
  numberOfSessions: number
  /** Length of one class. */
  sessionHours: number
  /** CAD. Only when the client confirms it. */
  tuition?: number
  capacity?: number
  /** Only if accurate (real capacity tracking). */
  seatsRemaining?: number
  /** Real registration/checkout URL. Without it, actions go to the enquiry form. */
  registrationUrl?: string
  /**
   * Offers "View Class Schedule": dates worked out from start, daysOfWeek and numberOfSessions
   * (one class per listed day, no skipped weekends) unless sessionDates lists them.
   */
  showSchedule?: boolean
  /** Actual class dates (YYYY-MM-DD, in order), for schedules with breaks. */
  sessionDates?: string[]
  /** Shown above the schedule, e.g. while the dates are not final. */
  scheduleNote?: string
  /** ISO timestamp of the last edit. */
  updatedAt?: string
}

export const batchCourses: BatchCourse[] = [
  { code: "IFC", title: "Investment Funds in Canada (IFC)", category: "Securities", summary: "Mutual funds, investment products, client suitability, and exam preparation.", slug: "ifc" },
  { code: "CSC 1", title: "Canadian Securities Course — Exam 1", category: "Securities", summary: "Economics, financial markets, and investment products.", slug: "csc-1" },
  { code: "CSC 2", title: "Canadian Securities Course — Exam 2", category: "Securities", summary: "Portfolio management, investment analysis, and client-focused advice.", slug: "csc-2" },
  { code: "CIRE", title: "Canadian Investment Regulatory Exam", category: "CIRO", summary: "Canadian investment regulation, conduct, and professional responsibilities.", slug: "cire" },
  { code: "RSE", title: "Retail Securities Exam", category: "CIRO", summary: "Retail investment products, client suitability, and securities knowledge.", slug: "rse" },
  { code: "LLQP", title: "Life Licence Qualification Program", category: "Insurance", summary: "Life insurance products, client needs, and licensing exam preparation.", slug: "llqp" },
]

/* ------------------------------------------------------------------ */
/* From the LMS                                                        */
/* ------------------------------------------------------------------ */

/** A batch as GET /api/v1/site/batches returns it. Dates YYYY-MM-DD, times HH:MM. */
export type ApiBatch = {
  batchId: string
  courseSlug: string
  title: string
  startDate: string | null
  /** "2027-01" while only the month is planned. */
  plannedMonth: string | null
  scheduleType: "weekday" | "weekend" | "tba"
  daysOfWeek: string[]
  startTime: string | null
  endTime: string | null
  timezone: string
  numberOfSessions: number
  sessionHours: number
  /** CAD; null = "Ask Vipin". */
  coachingFee: number | null
  sessionDates: string[]
  showSchedule: boolean
  status: "interest" | "open" | "closed"
  published: boolean
  featured: boolean
  updatedAt: string
}

const DAY_ABBR: Record<string, string> = {
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
  Sunday: "Sun",
}

/** "Saturdays", "Sat & Sun", "Mon, Wed & Fri". */
function daysText(days: string[]): string {
  if (days.length === 1) return `${days[0]}s`
  const short = days.map((d) => DAY_ABBR[d] ?? d)
  return `${short.slice(0, -1).join(", ")} & ${short[short.length - 1]}`
}

const FORMAT: Record<ApiBatch["scheduleType"], CohortFormat> = { weekday: "Weekday", weekend: "Weekend", tba: "TBA" }

/** The LMS record as a Cohort, with the labels the pages show. null for a course this site does not list. */
export function toCohort(b: ApiBatch): Cohort | null {
  const course = batchCourses.find((c) => c.slug === b.courseSlug)
  if (!course) return null
  const format = FORMAT[b.scheduleType] ?? "TBA"
  const planned = !b.startDate

  // Day label: the confirmed date ("Jan 2, 2027"), else the planned month ("January 2027 (planned)").
  let dayLabel = ""
  if (b.startDate) {
    dayLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${b.startDate}T00:00:00Z`),
    )
  } else if (b.plannedMonth) {
    const month = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${b.plannedMonth}-01T00:00:00Z`),
    )
    dayLabel = `${month} (planned)`
  }

  // Timing: "Sat & Sun · …" (cohortTimingLabel adds the time), "Weekends (planned) · Time to be announced",
  // or "To be announced" when neither days nor times are known.
  let days = b.daysOfWeek.length ? daysText(b.daysOfWeek) : format === "TBA" ? "" : `${format}s`
  if (days && planned) days += " (planned)"
  const timing =
    days || b.startTime ? `${days || "Days to be announced"} · ${b.startTime ? "" : "Time to be announced"}`.trim() : "To be announced"

  return {
    id: b.batchId,
    course: course.code,
    title: b.title,
    start: b.startDate,
    dayLabel,
    timing,
    format,
    status: b.status,
    note: "",
    featured: b.featured,
    published: b.published,
    deliveryFormat: "group",
    timezone: b.timezone || undefined,
    daysOfWeek: b.daysOfWeek.length ? b.daysOfWeek : undefined,
    startTime: b.startTime ?? undefined,
    endTime: b.endTime ?? undefined,
    numberOfSessions: b.numberOfSessions,
    sessionHours: b.sessionHours,
    tuition: b.coachingFee ?? undefined,
    showSchedule: b.showSchedule,
    // Empty = work the dates out from the start date and days.
    sessionDates: b.sessionDates.length ? b.sessionDates : undefined,
    updatedAt: b.updatedAt,
  }
}

/* ------------------------------------------------------------------ */
/* Rules                                                               */
/* ------------------------------------------------------------------ */

/** Today as YYYY-MM-DD in the cohort's time zone. */
function todayIn(timezone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

const tzOf = (c: Cohort) => c.timezone ?? siteConfig.timezone

/** True once the start date is before today (in the cohort's zone). Undated cohorts never expire. */
export function hasStarted(c: Cohort, now: Date = new Date()): boolean {
  return Boolean(c.start) && (c.start as string) < todayIn(tzOf(c), now)
}

const HIDDEN: CohortStatus[] = ["draft", "completed"]

/** Cohorts for the Upcoming list: published, not draft/completed, not started yet. */
export function upcomingCohorts(cohorts: Cohort[], now: Date = new Date()): Cohort[] {
  return cohorts.filter((c) => c.published !== false && !HIDDEN.includes(c.status) && !hasStarted(c, now))
}

/** The one cohort the top banner may name: published, status "open", start date in the future. */
export function bannerCohort(cohorts: Cohort[], now: Date = new Date()): Cohort | undefined {
  return upcomingCohorts(cohorts, now)
    .filter((c) => c.status === "open" && c.start && c.start > todayIn(tzOf(c), now))
    .sort((a, b) => (a.start as string).localeCompare(b.start as string))[0]
}

/** Neutral banner when no cohort qualifies (client brief: never make up a date). */
export const GENERIC_BANNER = {
  badge: "Upcoming Batches",
  message: "Explore Group Classes & Start Dates",
  linkLabel: "View Upcoming Batches",
  href: "/upcoming-batches",
} as const

export function getFeaturedCohort(cohorts: Cohort[], now: Date = new Date()): Cohort | undefined {
  const list = upcomingCohorts(cohorts, now)
  return list.find((c) => c.featured) ?? list.find((c) => c.start) ?? list[0]
}

/* ------------------------------------------------------------------ */
/* Display                                                             */
/* ------------------------------------------------------------------ */

export type StatusDisplay = { label: string; action: string; tone: "success" | "warning" | "neutral" | "muted" }

/** Pill colours per status tone. */
export const statusToneClass: Record<StatusDisplay["tone"], string> = {
  success: "bg-success-bg text-success",
  warning: "bg-warning-bg text-warning",
  neutral: "bg-accent text-accent-foreground",
  muted: "bg-surface-2 text-muted-foreground",
}

/** Register Now only for an open batch with a confirmed start date. */
export function isRegistrationOpen(c: Cohort): boolean {
  return c.status === "open" && Boolean(c.start)
}

/** The registration status in words, for the course page card and the batch lists. */
export function registrationStatus(c: Cohort): string {
  if (isRegistrationOpen(c)) return "Registration open"
  if (c.status === "closed") return "Registration closed"
  if (c.status === "full") return "Batch full"
  return "Interest list open"
}

export function sessionsLabel(c: Cohort): string {
  return `${c.numberOfSessions} live sessions · ${c.numberOfSessions * c.sessionHours} hours`
}

/** Client labels: Date confirmed / Register Now, Date Tentative / Register Your Interest, Schedule coming soon / Join Interest List. */
export function statusDisplay(c: Cohort): StatusDisplay {
  // A batch marked open without a date is still only planned.
  switch (c.status === "open" && !c.start ? "interest" : c.status) {
    case "open":
      return { label: "Date confirmed", action: "Register Now", tone: "success" }
    case "tentative":
      return { label: "Date Tentative", action: "Register Your Interest", tone: "warning" }
    case "full":
      return { label: "Full", action: "Join Waitlist", tone: "muted" }
    case "closed":
      return { label: "Registration Closed", action: "Join Interest List", tone: "muted" }
    default:
      return { label: c.start ? "Date announced" : "Schedule coming soon", action: "Join Interest List", tone: "neutral" }
  }
}

/** "Wednesday, 18 November 2026", or "Date to be announced". Unconfirmed cohorts keep their own label. */
export function cohortDateLabel(c: Cohort): string {
  if (!c.start) return c.dayLabel || "Date to be announced"
  if (c.dayLabel) return c.dayLabel
  const [y, m, d] = c.start.split("-").map(Number)
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
}

/** Parts for a large calendar-style date: { weekday: "Wednesday", day: "18", month: "November", year: "2026" }. */
export function cohortDateParts(c: Cohort): { weekday: string; day: string; month: string; year: string } | null {
  if (!c.start) return null
  const [y, m, d] = c.start.split("-").map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(date)
  return { weekday: part({ weekday: "long" }), day: String(d), month: part({ month: "long" }), year: String(y) }
}

const to12h = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  const suffix = h >= 12 ? "pm" : "am"
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""} ${suffix}`
}

/** "6–8 pm" when both ends share am/pm, "11 am–1 pm" otherwise; "6 pm" without an end. */
function timeRange(start: string, end?: string): string {
  if (!end) return to12h(start)
  const [from, to] = [to12h(start), to12h(end)]
  return from.slice(-2) === to.slice(-2) ? `${from.slice(0, -3)}–${to}` : `${from}–${to}`
}

/** "HH:MM" moved by whole hours, wrapping at midnight. */
const shiftHours = (hhmm: string, hours: number) => {
  const [h, m] = hhmm.split(":").map(Number)
  return `${String((h + hours + 24) % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

/** Hours EST is shown ahead of PT. The client's rule: EST = PT + 2 hours (the LMS admin uses the same). */
const EST_HOURS_AHEAD_OF_PT = 2

/** Hours each zone is ahead of Pacific (Pacific = stored time - this). Unknown zones count as Pacific. */
const HOURS_AHEAD_OF_PACIFIC: Record<string, number> = {
  "America/Vancouver": 0,
  "America/Los_Angeles": 0,
  "America/Edmonton": 1,
  "America/Winnipeg": 2,
  "America/Toronto": EST_HOURS_AHEAD_OF_PT,
  "America/Montreal": EST_HOURS_AHEAD_OF_PT,
  "America/Halifax": 4,
}

/**
 * Class days/time. With a real start time: "Sat & Sun · 9–11 am PT / 11 am–1 pm EST". The stored times are
 * converted to Pacific whatever the stored zone, and EST is always Pacific + 2 hours.
 * Without a start time it is the cohort's own text.
 */
export function cohortTimingLabel(c: Cohort): string {
  if (!c.startTime) return c.timing
  const ahead = HOURS_AHEAD_OF_PACIFIC[tzOf(c)] ?? 0
  const pacificStart = shiftHours(c.startTime, -ahead)
  const pacificEnd = c.endTime ? shiftHours(c.endTime, -ahead) : undefined
  const easternStart = shiftHours(pacificStart, EST_HOURS_AHEAD_OF_PT)
  const easternEnd = pacificEnd ? shiftHours(pacificEnd, EST_HOURS_AHEAD_OF_PT) : undefined
  const days = c.timing.split("·")[0].trim()
  return `${days} · ${timeRange(pacificStart, pacificEnd)} PT / ${timeRange(easternStart, easternEnd)} EST`
}

/** "one-hour", "two-hour", "1.5-hour", "3-hour". */
function hoursWord(hours: number): string {
  if (hours === 1) return "one-hour"
  if (hours === 2) return "two-hour"
  return `${hours}-hour`
}

/** Replaces every "{classes}" in an FAQ answer with e.g. "10 two-hour live classes". */
export function fillClasses(text: string, sessions: number, sessionHours: number): string {
  return text.split("{classes}").join(`${sessions} ${hoursWord(sessionHours)} live classes`)
}

export type ClassSession = { number: number; date: string }

/** Week-by-week class dates, or null when the cohort does not offer a schedule. */
export function classSchedule(c: Cohort): { days: string[]; time: string; weeks: ClassSession[][] } | null {
  const { showSchedule, start, daysOfWeek: days, numberOfSessions: total, sessionDates } = c
  if (!showSchedule || !start || !days?.length) return null
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: "UTC" }).format(d)
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`)
  const dates = sessionDates?.map(day) ?? []
  // Bounded so a misspelt day name cannot loop forever.
  for (let d = day(start), i = 0; !sessionDates && dates.length < total && i < 366; i++, d.setUTCDate(d.getUTCDate() + 1)) {
    if (days.includes(fmt(d, { weekday: "long" }))) dates.push(new Date(d))
  }
  const sessions: ClassSession[] = dates.map((d, i) => ({ number: i + 1, date: fmt(d, { month: "short", day: "numeric" }) }))
  const weeks: ClassSession[][] = []
  for (let i = 0; i < sessions.length; i += days.length) weeks.push(sessions.slice(i, i + days.length))
  return { days, time: cohortTimingLabel(c).split("·").slice(1).join("·").trim(), weeks }
}

export function courseFor(c: Cohort): BatchCourse | undefined {
  return batchCourses.find((b) => b.code === c.course)
}

/** Deep-link to the course's own page on this site, falling back to the batches page. */
export function cohortCourseHref(c: Cohort): string {
  const slug = courseFor(c)?.slug
  return (slug && getCourse(slug)?.route) || "/upcoming-batches"
}

/**
 * Where the main action goes: a real registration URL when one exists and registration is open;
 * otherwise the enquiry form, pre-filled with the course and tagged with the cohort for lead attribution.
 */
export function cohortActionHref(c: Cohort): string {
  if (c.registrationUrl && isRegistrationOpen(c)) return c.registrationUrl
  return cohortContactHref(c)
}

/** Why someone opens the contact form. Decides its heading and button. */
export type EnquiryIntent = "register" | "interest" | "enquiry"

/** Contact page pre-filled with the course, batch and intent; `cohort` records the originating cohort. */
export function contactHref(slug: string | undefined, cohort: Cohort | undefined, intent: EnquiryIntent): string {
  const q = new URLSearchParams()
  if (slug) q.set("course", slug)
  if (cohort) q.set("cohort", cohort.id)
  q.set("intent", intent)
  return `/contact?${q.toString()}`
}

export function cohortContactHref(c: Cohort): string {
  return contactHref(courseFor(c)?.slug, c, isRegistrationOpen(c) ? "register" : "interest")
}

/** The course's next listed batch: the same record /upcoming-batches shows. */
export function courseCohort(cohorts: Cohort[], slug: string, now: Date = new Date()): Cohort | undefined {
  return upcomingCohorts(cohorts, now).find((c) => courseFor(c)?.slug === slug)
}

/** Known cohort id from a query string, or undefined (never trust free text). */
export function findCohort(cohorts: Cohort[], id: string | undefined): Cohort | undefined {
  return id ? cohorts.find((c) => c.id === id) : undefined
}
