import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Wind } from "lucide-react";

type NewHollandPartnerCtaProps = {
  placement: "landing" | "forecast" | "field";
};

export default function NewHollandPartnerCta({
  placement
}: NewHollandPartnerCtaProps) {
  if (placement === "landing") {
    return (
      <Link
        href="/new-holland"
        className="group mt-8 flex w-full max-w-lg items-center gap-3 rounded-2xl border-2 border-[#fff0c1] bg-[#ffdc86] px-4 py-3 text-left text-[#123f68] shadow-[0_8px_24px_rgba(0,0,0,0.2)] transition hover:bg-[#ffcf5e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffd04d] sm:gap-4 sm:px-5"
      >
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#074da5] text-white shadow-sm sm:h-11 sm:w-11"
        >
          <Wind className="h-6 w-6" strokeWidth={2.5} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-black uppercase tracking-wide text-[#074da5]">
            New Holland
          </span>
          <span className="mt-0.5 block text-sm font-bold leading-snug text-[#18354e] sm:text-base">
            Hay Day Forecast, presented by New Holland
          </span>
        </span>
        <ArrowRight className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
    );
  }

  if (placement === "field") {
    return (
      <Link
        href="/new-holland"
        className="group flex w-full items-center justify-between gap-3 rounded-xl border border-[#d6e2e8] bg-[#f7fbfd] px-3.5 py-3 text-left shadow-sm transition hover:border-[#9dbbd0] hover:bg-[#eff6fa] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:px-4"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#074da5] text-white"
          >
            <Wind className="h-5 w-5" strokeWidth={2.5} />
          </span>
          <span className="min-w-0">
            <span className="block text-[10px] font-black uppercase tracking-wide text-[#074da5]">
              Presented by New Holland
            </span>
            <span className="mt-0.5 block text-sm font-semibold leading-snug text-foreground">
              Looking to upgrade your efficiency?
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-sm font-bold text-[#074da5]">
          Click here
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </Link>
    );
  }

  return (
    <Link
      href="/new-holland"
      className="group relative isolate flex min-h-[112px] w-full items-center overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card transition hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <Image
        src="/hero-bg.jpg"
        alt=""
        fill
        sizes="(max-width: 1024px) 100vw, 40vw"
        className="absolute inset-0 -z-20 object-cover object-[64%_78%]"
      />
      <span
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-r from-[#fffdf6] via-[#fffdf6]/95 to-[#fffdf6]/20"
      />
      <span className="relative flex w-full items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#074da5] text-white shadow-sm"
        >
          <Wind className="h-6 w-6" strokeWidth={2.5} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-black uppercase tracking-wide text-[#074da5]">
            New Holland
          </span>
          <span className="mt-0.5 block max-w-[250px] text-sm font-semibold leading-snug text-[#19364f] sm:text-base">
            Explore hay &amp; forage equipment
          </span>
        </span>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ffcf37] text-[#173c2a] transition group-hover:translate-x-0.5">
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}
