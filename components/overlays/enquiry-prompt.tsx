"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { X } from "lucide-react"

import { appUrl } from "@/components/layout/app-links"
import { LeadForm } from "@/components/forms/lead-form"
import { closeButtonClass } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

import { DAY_MS, readStorage, writeStorage } from "./storage"
import { isAnyOverlayOpen, markOverlayOpen } from "./use-overlay-gate"

export type EnquiryPromptConfig = {
  enabled: boolean
  /** Seconds on the site (this visit, across pages) before the first showing. */
  firstDelaySeconds: number
  /** Minutes to stay away after each close: the first value after the first close, and so on. The last value repeats. */
  cooldownMinutes: number[]
  /** Closes after which the prompt rests for `restDays`, then starts over. */
  maxDismissals: number
  restDays: number
  /** Days to stay away after the visitor sends an enquiry or clicks Log in. */
  doneDays: number
  excludePaths: string[]
}

const STATE_KEY = "vg-enquiry-prompt"
const VISIT_START_KEY = "vg-enquiry-visit-start"
const SESSION_KEY = "vg:overlay-shown"
const RETRY_MS = 5000

type State = { dismissals: number; lastDismissedAt: number; doneAt: number }
const EMPTY: State = { dismissals: 0, lastDismissedAt: 0, doneAt: 0 }

// In-memory mirror for when storage is blocked: the prompt still respects closes within this tab.
let memory: State = EMPTY
let visitStart = 0

const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : 0

function readState(): State {
  try {
    const raw = readStorage("local", STATE_KEY)
    if (!raw) return memory
    const v = JSON.parse(raw) as Partial<State>
    return {
      dismissals: num(v.dismissals),
      lastDismissedAt: num(v.lastDismissedAt),
      doneAt: num(v.doneAt),
    }
  } catch {
    return memory
  }
}

function writeState(s: State) {
  memory = s
  writeStorage("local", STATE_KEY, JSON.stringify(s))
}

/** When this visit began. Kept in sessionStorage so the clock does not restart on every page. */
function readVisitStart(): number {
  const stored = Number(readStorage("session", VISIT_START_KEY))
  if (Number.isFinite(stored) && stored > 0) return stored
  if (!visitStart) visitStart = Date.now()
  writeStorage("session", VISIT_START_KEY, String(visitStart))
  return visitStart
}

/** The earliest time the prompt may show, or null when it should not show at all right now. */
function nextShowAt(config: EnquiryPromptConfig, now: number): number | null {
  const s = readState()
  if (s.doneAt && now - s.doneAt < config.doneDays * DAY_MS) return null

  let { dismissals } = s
  if (dismissals >= config.maxDismissals) {
    if (now - s.lastDismissedAt < config.restDays * DAY_MS) return null
    // Rest is over: start the cycle again.
    dismissals = 0
    writeState({ ...s, dismissals: 0 })
  }

  const firstAt = readVisitStart() + config.firstDelaySeconds * 1000
  if (dismissals === 0) return firstAt
  const steps = config.cooldownMinutes
  const cooldown = steps[Math.min(dismissals, steps.length) - 1] ?? 0
  return Math.max(firstAt, s.lastDismissedAt + cooldown * 60_000)
}

/**
 * Enquiry pop-up: the priority overlay. A short enquiry form that lands in the LMS admin as a "popup" lead.
 * Always closable. Rendered once from OverlayHost.
 */
export function EnquiryPrompt({
  config,
  courseSlug,
}: {
  config: EnquiryPromptConfig
  /** The course of the page the visitor is on, so the form starts on it. */
  courseSlug?: string
}) {
  const pathname = usePathname()
  const [open, setOpen] = React.useState(false)
  const [sent, setSent] = React.useState(false)
  const excluded = config.excludePaths.some(
    (p) => pathname === p || pathname.startsWith(p + "/")
  )

  // Re-checked on each page so excluded pages stay quiet; the timing itself is per visit, not per page.
  React.useEffect(() => {
    if (!config.enabled || excluded) return
    let timer: number | undefined
    let cancelled = false

    const attempt = () => {
      if (cancelled) return
      const at = nextShowAt(config, Date.now())
      if (at === null) return
      const wait = at - Date.now()
      if (wait > 0) {
        timer = window.setTimeout(attempt, wait)
        return
      }
      // Another overlay (or a hidden tab) is in the way: try again shortly.
      if (isAnyOverlayOpen() || document.visibilityState === "hidden") {
        timer = window.setTimeout(attempt, RETRY_MS)
        return
      }
      // Exit-intent and slide-in share this session key, so they stay quiet once we show.
      writeStorage("session", SESSION_KEY, "enquiry-prompt")
      markOverlayOpen("enquiry-prompt")
      setSent(false)
      setOpen(true)
    }

    attempt()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      // Navigating away closes the prompt without counting it as a close.
      setOpen((o) => {
        if (o) markOverlayOpen(null)
        return false
      })
    }
  }, [config, excluded, pathname])

  const markDone = () => writeState({ ...readState(), doneAt: Date.now() })

  const close = () => {
    if (!sent) {
      const s = readState()
      writeState({
        ...s,
        dismissals: s.dismissals + 1,
        lastDismissedAt: Date.now(),
      })
    }
    markOverlayOpen(null)
    setOpen(false)
  }

  if (!open) return null
  const login = appUrl("login", {
    campaign: "enquiry-prompt",
    content: "modal",
  })

  return (
    <DialogPrimitive.Root
      open
      modal
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-40 scrim transition-opacity duration-200 ease-[cubic-bezier(0.2,0,0,1)] data-[ending-style]:opacity-0 data-[ending-style]:duration-150 data-[starting-style]:opacity-0 motion-reduce:transition-none" />
        <DialogPrimitive.Popup className="vg-enter-up vg-sheet fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-140 -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-panel border border-border bg-surface p-6 text-foreground shadow-modal outline-hidden max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-h-[calc(100dvh-1rem)] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-t-section max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:px-5 max-sm:pt-3 max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-8">
          {/* Grabber: reads as a sheet on phones. */}
          <div
            aria-hidden="true"
            className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-border-strong/60 sm:hidden"
          />
          <DialogPrimitive.Title className="pr-10 font-heading text-2xl leading-tight font-semibold text-heading max-sm:text-[1.375rem] max-sm:tracking-[-0.015em]">
            Questions about your course?
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-2 text-base text-muted-foreground">
            Share a few details and I’ll call, WhatsApp or email you about
            batches, fees or which course fits you.
          </DialogPrimitive.Description>

          <div className="mt-6 max-sm:mt-5">
            <LeadForm
              kind="popup"
              courseSlug={courseSlug}
              defaultLookingFor={courseSlug ? "group" : "general"}
              sourcePath={pathname}
              messageContext="Pop-up enquiry"
              onSuccess={() => {
                setSent(true)
                markDone()
              }}
              className="max-w-none"
            />
          </div>

          {sent ? (
            <div className="mt-4 flex justify-end">
              <DialogPrimitive.Close className="inline-flex min-h-11 items-center px-1 text-[0.9375rem] font-medium text-foreground underline underline-offset-3 hover:decoration-2">
                Close
              </DialogPrimitive.Close>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <DialogPrimitive.Close className="inline-flex min-h-11 items-center px-1 text-[0.9375rem] font-medium text-foreground underline underline-offset-3 hover:decoration-2">
                Not now
              </DialogPrimitive.Close>
              <p className="text-[0.9375rem] text-muted-foreground">
                Already a student?{" "}
                <a
                  href={login}
                  onClick={markDone}
                  className="inline-flex min-h-11 items-center font-semibold text-link underline underline-offset-3 hover:decoration-2"
                >
                  Log in
                </a>
              </p>
            </div>
          )}

          <DialogPrimitive.Close
            aria-label="Close"
            className={cn(
              closeButtonClass,
              "absolute top-2 right-2 max-sm:top-3 max-sm:right-3"
            )}
          >
            <X aria-hidden="true" strokeWidth={1.75} className="size-5" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
