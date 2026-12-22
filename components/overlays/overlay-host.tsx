"use client"

import { usePathname } from "next/navigation"

import { coachingPages } from "@/lib/data/coaching"
import { getCourse } from "@/lib/data/courses"
import { isEnabled } from "@/lib/feature-flags"

import { DiagnosticSlideIn } from "./diagnostic-slide-in"
import { EnquiryPrompt, type EnquiryPromptConfig } from "./enquiry-prompt"
import { ExitIntentModal } from "./exit-intent-modal"

/** Routes where no lead overlay may show (PLAN §4): contact, legal, and pages that already are the form. */
const NO_OVERLAY = ["/contact", "/terms", "/privacy", "/refund-policy", "/masterclass", "/free-diagnostic"]

const COURSE_ROUTE = /^\/(securities|financial-planning)\/([^/]+)\/?$|^\/(insurance)\/(llqp)\/?$/

// Enquiry pop-up timing. Gentle on purpose: it never blocks the page and backs off each time it is closed.
// - First shows after 1 min 45 s on the site (counted across pages, this visit).
// - Closed once: away for 5 min. Twice: 30 min. Three times: rests for 7 days, then starts over.
// - It never comes back on the page where it was closed; at the earliest on the next page.
// - Sending an enquiry or clicking Log in stops it for 60 days.
const ENQUIRY_PROMPT: EnquiryPromptConfig = {
  enabled: true,
  firstDelaySeconds: 105,
  cooldownMinutes: [5, 30],
  maxDismissals: 3,
  restDays: 7,
  doneDays: 60,
  // Pages that already are a form, and the legal pages.
  excludePaths: ["/contact", "/masterclass", "/free-diagnostic", "/terms", "/privacy", "/refund-policy"],
}

/**
 * Single mount point (rendered once in app/layout.tsx).
 * - Enquiry pop-up: priority overlay, own exclude list.
 * - Diagnostic slide-in: course pages only (flag diagnosticSlideIn).
 * - Exit-intent modal: every route except NO_OVERLAY (flag exitIntentPopup).
 * Lead overlays share the one-overlay-per-session gate; the enquiry pop-up shuts them out once shown.
 */
export function OverlayHost() {
  const pathname = usePathname()
  const blocked = NO_OVERLAY.some((p) => pathname === p || pathname.startsWith(p + "/"))
  const match = COURSE_ROUTE.exec(pathname)
  const slug = match ? (match[2] ?? match[4]) : undefined
  const course = slug ? getCourse(slug) : undefined

  return (
    <>
      <EnquiryPrompt config={ENQUIRY_PROMPT} courseSlug={course?.slug} />
      {/* Coaching pages (IFC, CIRE, LLQP) do not advertise the diagnostic that is not ready. */}
      {!blocked && course && !coachingPages[course.slug] && isEnabled("diagnosticSlideIn") && (
        <DiagnosticSlideIn key={course.slug} courseCode={course.code} />
      )}
      {!blocked && isEnabled("exitIntentPopup") && <ExitIntentModal />}
    </>
  )
}
