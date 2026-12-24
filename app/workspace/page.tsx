import type { Metadata } from "next";
import { WorkspaceDashboard } from "@/components/saas/WorkspaceDashboard";

export const metadata: Metadata = { title: "Workspace" };

export default function WorkspacePage() {
  return (
    <div className="side-probe bg-probe-gradient min-h-full">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <WorkspaceDashboard />
      </div>
    </div>
  );
}
