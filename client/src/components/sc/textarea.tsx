// Generated from shadcn/ui (MIT, Base UI "nova") by scripts/ui/import-shadcn.mjs.
import * as React from "react"
import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-transparent bg-ui-field px-2.5 py-2 text-base transition-colors outline-none placeholder:text-ui-muted-foreground focus-visible:border-ui-ring focus-visible:ring-3 focus-visible:ring-ui-ring/50 disabled:cursor-not-allowed disabled:bg-ui-input/50 disabled:opacity-50 aria-invalid:border-ui-destructive aria-invalid:ring-3 aria-invalid:ring-ui-destructive/20 md:text-sm  dark:disabled:bg-ui-input/80 dark:aria-invalid:border-ui-destructive/50 dark:aria-invalid:ring-ui-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
