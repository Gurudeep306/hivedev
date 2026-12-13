// Generated from shadcn/ui (MIT, Base UI "nova") by scripts/ui/import-shadcn.mjs.
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-all focus-visible:border-ui-ring focus-visible:ring-[3px] focus-visible:ring-ui-ring/50 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-ui-destructive aria-invalid:ring-ui-destructive/20 dark:aria-invalid:ring-ui-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-ui-primary text-ui-primary-foreground [a]:hover:bg-ui-primary/80",
        secondary:
          "bg-ui-secondary text-ui-secondary-foreground [a]:hover:bg-ui-secondary/80",
        destructive:
          "bg-ui-destructive/10 text-ui-destructive focus-visible:ring-ui-destructive/20 dark:bg-ui-destructive/20 dark:focus-visible:ring-ui-destructive/40 [a]:hover:bg-ui-destructive/20",
        outline:
          "border-ui-border text-ui-foreground [a]:hover:bg-ui-muted [a]:hover:text-ui-muted-foreground",
        ghost:
          "hover:bg-ui-muted hover:text-ui-muted-foreground dark:hover:bg-ui-muted/50",
        link: "text-ui-primary underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }
