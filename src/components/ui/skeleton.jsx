import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}) {
  return (
    (<div
      className={cn("animate-pulse rounded-ui-card bg-primary/10", className)}
      {...props} />)
  );
}

export { Skeleton }
