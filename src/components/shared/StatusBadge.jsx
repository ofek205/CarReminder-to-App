import React from 'react';
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { C } from '@/lib/designTokens';

export default function StatusBadge({ status, label }) {
  const styles = {
    ok:      { background: C.successBg, color: C.success, borderColor: C.successLighter },
    warn:    { background: C.warnBg,    color: C.warn,    borderColor: C.warnBorder },
    danger:  { background: C.errorBg,   color: C.error,   borderColor: C.errorBorder },
    neutral: { background: C.neutralBg, color: C.neutral, borderColor: C.gray200 },
  };
  const tone = styles[status] || styles.neutral;

  return (
    <Badge
      variant="outline"
      className={cn("text-xs font-semibold px-3 py-1 rounded-full shadow-sm")}
      style={tone}
    >
      {label}
    </Badge>
  );
}
