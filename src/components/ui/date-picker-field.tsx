"use client"

import * as React from "react"
import { format } from "date-fns"
import { Calendar as CalendarIcon, ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { datePickerValueForStoredDelivery } from "@/lib/billing-period"

export interface DatePickerFieldProps {
  id?: string
  value?: Date | null
  onChange: (date: Date) => void
  disabled?: boolean
  placeholder?: string
  className?: string
  "aria-invalid"?: boolean
}

/**
 * Single-date picker that works inside a modal Dialog on touch devices.
 *
 * The Popover must be `modal`: a non-modal Popover portaled next to a modal
 * Radix Dialog sits under the Dialog's `pointer-events: none` body lock, and
 * on iOS Safari taps on the calendar days never land (the date never changes).
 * A modal Popover registers its own layer, so taps reach the day buttons.
 *
 * Values are local-midnight Dates whose calendar day is the day the user
 * picked; callers convert to Manila storage (see manilaCalendarDayIso).
 */
export function DatePickerField({
  id,
  value,
  onChange,
  disabled,
  placeholder = "Pick a date",
  className,
  "aria-invalid": ariaInvalid,
}: DatePickerFieldProps) {
  const [open, setOpen] = React.useState(false)
  const selected = value ?? undefined
  const [month, setMonth] = React.useState<Date | undefined>(selected)
  // Today in Manila, as a local-midnight Date (no off-by-one on other timezones).
  const manilaToday = React.useMemo(() => datePickerValueForStoredDelivery(new Date()), [])

  React.useEffect(() => {
    // Open on the month of the selected date, not always the current month.
    if (open) setMonth(selected ?? manilaToday)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-invalid={ariaInvalid}
          aria-haspopup="dialog"
          className={cn(
            "flex min-h-11 w-full items-center gap-3 rounded-md border border-input bg-background px-3 py-2 text-left text-base ring-offset-background transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm",
            ariaInvalid && "border-destructive",
            className
          )}
        >
          <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className={cn("flex-1 truncate", selected ? "font-medium text-foreground" : "text-muted-foreground")}>
            {selected ? format(selected, "EEE, MMM d, yyyy") : placeholder}
          </span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        className="w-auto max-w-[calc(100vw-24px)] p-0"
      >
        <Calendar
          mode="single"
          selected={selected}
          month={month}
          onMonthChange={setMonth}
          today={manilaToday}
          onSelect={(date) => {
            // Re-tapping the selected day returns undefined; keep the date.
            if (date) onChange(date)
            setOpen(false)
          }}
          initialFocus
          className="p-2 sm:p-3"
          classNames={{
            nav_button:
              "inline-flex h-11 w-11 items-center justify-center rounded-md border border-input bg-transparent p-0 opacity-70 hover:opacity-100 sm:h-8 sm:w-8",
            nav_button_previous: "absolute left-0",
            nav_button_next: "absolute right-0",
            caption: "relative flex h-11 items-center justify-center sm:h-8",
            head_cell: "w-11 text-[0.8rem] font-normal text-muted-foreground sm:w-9",
            cell: "relative h-11 w-11 p-0 text-center text-sm focus-within:relative focus-within:z-20 sm:h-9 sm:w-9",
            day: "inline-flex h-11 w-11 items-center justify-center rounded-full p-0 text-sm font-normal transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-selected:opacity-100 sm:h-9 sm:w-9",
            day_selected:
              "bg-primary font-semibold text-primary-foreground hover:bg-primary hover:text-primary-foreground focus:bg-primary focus:text-primary-foreground",
            day_today: "ring-1 ring-inset ring-primary/40 font-semibold",
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
