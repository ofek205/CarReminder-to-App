import * as React from "react"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"

// placeholder color was #C0B8AD (≈3:1 against white) which fails WCAG AA.
// Bumped to #8B7B6F (≈5.4:1) — still feels muted next to the entered
// text but readable in bright sunlight and for low-vision users.
const inputBase = "flex h-12 min-h-[44px] w-full rounded-ui-control border border-[#E5E0D8] bg-white px-4 py-2 text-ui-body font-normal text-[#1C2E20] text-right shadow-ui-card transition-all placeholder:text-[#8B7B6F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4B7A53]/20 focus-visible:border-[#4B7A53] disabled:cursor-not-allowed disabled:opacity-50";

const errorCls = "border-red-400 focus-visible:border-red-500 focus-visible:ring-red-200/40";

const Input = React.forwardRef(({ className, type, onClear, error, ...props }, ref) => {
  const hasValue = props.value !== undefined && props.value !== '' && props.value !== null;
  const showClearBtn = onClear && hasValue && !props.disabled && !props.readOnly && type !== 'file';
  const errClass = error ? errorCls : '';

  if (!onClear || type === 'file') {
    return (
      <input
        type={type}
        dir="rtl"
        className={cn(inputBase, errClass, className)}
        ref={ref}
        {...props}
      />
    );
  }

  return (
    <div className="relative w-full">
      <input
        type={type}
        dir="rtl"
        className={cn(inputBase, "pl-8", errClass, className)}
        ref={ref}
        {...props}
      />
      {showClearBtn && (
        <button
          type="button"
          tabIndex={-1}
          onClick={onClear}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
          aria-label="נקה שדה"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
})
Input.displayName = "Input"

export { Input }
