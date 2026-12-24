import type { Metadata } from "next";
import { SpectralCommand } from "@/components/probe/SpectralCommand";

export const metadata: Metadata = {
  title: "Spectral Command · CG-MRSSM",
  description:
    "Hybrid multi-resolution spectral engine with reassignment, synchrosqueezing, multitaper CFAR, and forensic evidence export.",
};

export default function SpectralPage() {
  return (
    <div className="side-probe bg-probe-gradient min-h-full">
      <SpectralCommand />
    </div>
  );
}
