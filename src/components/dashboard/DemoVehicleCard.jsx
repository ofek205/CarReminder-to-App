import React from 'react';
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { ChevronRight, Gauge, Sparkles, Plus } from "lucide-react";
import StatusBadge from "../shared/StatusBadge";
import { getDateStatus } from "../shared/DateStatusUtils";
import { DEMO_VEHICLE, DEMO_TREATMENTS } from "../shared/demoVehicleData";
import { C } from '@/lib/designTokens';

/**
 * DemoVehicleCard - shows the demo vehicle on the guest dashboard.
 * Mirrors the layout of VehicleStatusCard but uses static demo data.
 */
export default function DemoVehicleCard({ onAddVehicleClick }) {
  const vehicle = DEMO_VEHICLE;
  const testStatus = getDateStatus(vehicle.test_due_date);
  const insuranceStatus = getDateStatus(vehicle.insurance_due_date);

  // Next upcoming treatment
  const nextUpcoming = DEMO_TREATMENTS
    .filter(t => t.status === 'upcoming')
    .sort((a, b) => new Date(a.date) - new Date(b.date))[0];
  const maintStatus = nextUpcoming ? getDateStatus(nextUpcoming.date) : null;

  return (
    <div className="space-y-2">
      {/* Demo label strip */}
      <div className="flex items-center gap-2 px-1" dir="rtl">
        <Sparkles className="h-3.5 w-3.5" style={{ color: C.primary }} />
        <p className="text-xs font-medium" style={{ color: C.primary }}>
          רכב לדוגמה - כך נראה מסך הבית שלי עם הרכב שלך
        </p>
      </div>

      {/* Card - navigates to demo detail */}
      <Link to={createPageUrl('DemoVehicleDetail')}>
        <Card className="p-4 sm:p-5 hover:shadow-lg transition-all duration-300 border-dashed group cursor-pointer rounded-2xl"
          style={{ borderColor: C.border, background: C.card }}>
          <div className="flex items-start justify-between">
            <ChevronRight className="h-5 w-5 transition-colors mt-1 shrink-0" style={{ color: C.muted }} />
            <div className="flex items-center gap-3 flex-1 min-w-0 ml-2">
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-right leading-snug" style={{ color: C.text }}>
                  <span className="block truncate">{vehicle.nickname}</span>
                  <span className="font-normal text-sm block truncate" style={{ color: C.muted }}>
                    {vehicle.manufacturer} {vehicle.model} {vehicle.year}
                  </span>
                </h3>
                <p className="text-xs mt-0.5 text-right" style={{ color: C.muted }} dir="ltr">{vehicle.license_plate}</p>
                <div className="flex items-center gap-2 mt-1.5 justify-end">
                  <span className="text-xs flex items-center gap-1" style={{ color: C.muted }}>
                    <Gauge className="h-3 w-3" />
                    {vehicle.current_km.toLocaleString()} ק״מ
                  </span>
                </div>
              </div>
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl flex items-center justify-center text-2xl shrink-0" style={{ background: C.light }}>
                🚗
              </div>
            </div>
          </div>

          <div className="flex gap-2 sm:gap-3 mt-3 flex-wrap justify-end">
            <div className="flex items-center gap-1">
              <span className="text-xs" style={{ color: C.muted }}>טסט:</span>
              <StatusBadge status={testStatus.status} label={testStatus.label} />
            </div>
            <div className="flex items-center gap-1">
              <span className="text-xs" style={{ color: C.muted }}>ביטוח:</span>
              <StatusBadge status={insuranceStatus.status} label={insuranceStatus.label} />
            </div>
            {maintStatus && (
              <div className="flex items-center gap-1">
                <span className="text-xs" style={{ color: C.muted }}>טיפול הבא:</span>
                <StatusBadge status={maintStatus.status} label={maintStatus.label} />
              </div>
            )}
          </div>
        </Card>
      </Link>

      {/* CTA to add real vehicle */}
      <div className="flex justify-center pt-1">
        <Link to={createPageUrl('AddVehicle')}>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 text-xs min-h-[44px]"
            style={{ color: C.primary, borderColor: C.primary }}
          >
            <Plus className="h-3.5 w-3.5" />
            הוסף את כלי התחבורה שלך
          </Button>
        </Link>
      </div>
    </div>
  );
}
