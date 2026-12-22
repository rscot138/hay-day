import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Wind } from "lucide-react";
import { presentingPartnerEnabled } from "@/app/lib/presenting-partner";

type NewHollandPartnerCtaProps = {
  placement: "landing" | "forecast" | "field";
};

export default function NewHollandPartnerCta({
  placement
}: NewHollandPartnerCtaProps) {
  if (!presentingPartnerEnabled) {
    return null;
  }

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
        <Image
          src="/assets/new-holland-logo.png"
          alt="New Holland"
          width={268}
          height={82}
          className="absolute left-4 top-3 h-9 w-auto shrink-0 sm:left-5"
        />
        <span className="relative flex w-full items-center px-4 py-4 sm:px-5">
          <span className="min-w-0 flex-1 pr-14">
            <span className="block whitespace-nowrap text-sm font-semibold leading-snug text-[#19364f] sm:text-base">
              Looking to upgrade your efficiency?
            </span>
          </span>
          <span className="absolute right-4 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ffcf37] text-[#173c2a] transition group-hover:translate-x-0.5 sm:right-5">
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </span>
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
      <Image
        src="/assets/new-holland-logo.png"
        alt="New Holland"
        width={268}
        height={82}
        className="absolute left-4 top-3 h-9 w-auto shrink-0 sm:left-5"
      />
      <span className="relative flex w-full items-center px-4 py-4 sm:px-5">
        <span className="min-w-0 flex-1 pr-12">
          <span className="block max-w-[250px] text-sm font-semibold leading-snug text-[#19364f] sm:text-base">
            Get ahead of the forecast with upgraded equipment
          </span>
        </span>
        <span className="absolute right-4 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ffcf37] text-[#173c2a] transition group-hover:translate-x-0.5 sm:right-5">
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}
